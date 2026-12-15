use image::image_dimensions;
use regex::Regex;
use serde::Serialize;
use std::{
    collections::{hash_map::DefaultHasher, HashSet},
    fs,
    hash::{Hash, Hasher},
    io::{Read, Write},
    net::TcpListener,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};
use tauri::{AppHandle, Emitter, Manager};
use url::Url;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MarkdownImportProgress {
    current: usize,
    total: usize,
    label: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeMarkdownAsset {
    source: String,
    kind: String,
    id: String,
    name: String,
    path: String,
    mime_type: String,
    size: u64,
    width: Option<u32>,
    height: Option<u32>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeMarkdownBundle {
    name: String,
    source_path: String,
    markdown: String,
    assets: Vec<NativeMarkdownAsset>,
    missing_sources: Vec<String>,
}

#[derive(Clone)]
struct AssetReference {
    source: String,
    kind: &'static str,
}

fn is_local_source(source: &str) -> bool {
    let value = source.trim();
    if value.is_empty() || value.starts_with('#') || value.starts_with("//") {
        return false;
    }
    if value.to_ascii_lowercase().starts_with("file:") {
        return true;
    }
    !Regex::new(r"(?i)^[a-z][a-z\d+.-]*:")
        .expect("valid URL scheme regex")
        .is_match(value)
}

fn collect_references(markdown: &str) -> Vec<AssetReference> {
    let patterns = [
        (
            Regex::new(r#"!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s\)]+))(?:\s+[\"'][^\"']*[\"'])?\s*\)"#)
                .expect("valid Markdown image regex"),
            "markdown-image",
        ),
        (
            Regex::new(r#"!\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]"#)
                .expect("valid wiki embed regex"),
            "wiki-embed",
        ),
        (
            Regex::new(r#"(?i)<(?:img|source|video|audio)\b[^>]*?\b(?:src|poster)=[\"']([^\"']+)[\"'][^>]*>"#)
                .expect("valid HTML media regex"),
            "html-media",
        ),
    ];
    let mut seen = HashSet::new();
    let mut references = Vec::new();

    for (pattern, kind) in patterns {
        for captures in pattern.captures_iter(markdown) {
            let source = captures
                .get(1)
                .or_else(|| captures.get(2))
                .map(|value| value.as_str().trim())
                .unwrap_or_default();
            if is_local_source(source) && seen.insert(source.to_string()) {
                references.push(AssetReference {
                    source: source.to_string(),
                    kind,
                });
            }
        }
    }
    // The editor and native importer share the same component asset fields.
    let component = Regex::new(r"^ {0,3}:::(compare|audio-compare|video-compare|media-clip)\s*$").unwrap();
    let field = Regex::new(r#"^\s*(?:-\s+)?(?:before|after|src|poster|gif|montage):\s*["']?([^"']+?)["']?\s*$"#).unwrap();
    let mut inside = false;
    let mut fence = None;
    for line in markdown.lines() {
        let trimmed = line.trim();
        if let Some(mark) = fence {
            if trimmed.starts_with(mark) { fence = None; }
        } else if !inside {
            if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
                fence = Some(&trimmed[..3]);
            } else {
                inside = component.is_match(line);
            }
        } else if trimmed == ":::" {
            inside = false;
        } else if let Some(captures) = field.captures(line) {
            let source = captures[1].trim();
            if is_local_source(source) && seen.insert(source.to_string()) {
                references.push(AssetReference {
                    source: source.to_string(),
                    kind: "html-media",
                });
            }
        }
    }
    references
}

fn source_path(source: &str, base_dir: &Path) -> Option<PathBuf> {
    let without_suffix = source.split(['?', '#']).next().unwrap_or(source).trim();
    if without_suffix.to_ascii_lowercase().starts_with("file:") {
        return Url::parse(without_suffix).ok()?.to_file_path().ok();
    }

    let decoded = percent_decode(without_suffix);
    let normalized = decoded.replace('\\', "/");
    let path = PathBuf::from(normalized);
    Some(if path.is_absolute() {
        path
    } else {
        base_dir.join(path)
    })
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let (Some(high), Some(low)) =
                (hex_value(bytes[index + 1]), hex_value(bytes[index + 2]))
            {
                decoded.push(high * 16 + low);
                index += 3;
                continue;
            }
        }
        decoded.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&decoded).into_owned()
}

fn hex_value(value: u8) -> Option<u8> {
    match value {
        b'0'..=b'9' => Some(value - b'0'),
        b'a'..=b'f' => Some(value - b'a' + 10),
        b'A'..=b'F' => Some(value - b'A' + 10),
        _ => None,
    }
}

fn mime_type(path: &Path) -> String {
    match path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
        .as_str()
    {
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "gif" => "image/gif",
        "heic" | "heif" => "image/heic",
        "ico" => "image/x-icon",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "webp" => "image/webp",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "ogg" | "oga" => "audio/ogg",
        "wav" => "audio/wav",
        "aac" => "audio/aac",
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "ogv" => "video/ogg",
        _ => "application/octet-stream",
    }
    .to_string()
}

fn is_supported_media(path: &Path) -> bool {
    mime_type(path) != "application/octet-stream"
}

fn stable_asset_id(path: &Path, metadata: &fs::Metadata) -> String {
    let modified = metadata
        .modified()
        .ok()
        .and_then(|value| value.duration_since(UNIX_EPOCH).ok())
        .map(|value| value.as_nanos())
        .unwrap_or_default();
    let mut hasher = DefaultHasher::new();
    path.hash(&mut hasher);
    metadata.len().hash(&mut hasher);
    modified.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

fn import_asset(
    source: &Path,
    asset_root: &Path,
) -> Result<(String, PathBuf, fs::Metadata), String> {
    let canonical = source
        .canonicalize()
        .map_err(|error| format!("无法读取素材 {}: {error}", source.display()))?;
    let metadata = canonical
        .metadata()
        .map_err(|error| format!("无法读取素材信息 {}: {error}", canonical.display()))?;
    if !metadata.is_file() {
        return Err(format!("素材不是文件: {}", canonical.display()));
    }
    if !is_supported_media(&canonical) {
        return Err(format!("不支持的素材类型: {}", canonical.display()));
    }

    let id = stable_asset_id(&canonical, &metadata);
    let file_name = canonical
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("asset");
    let target_dir = asset_root.join(&id);
    let target = target_dir.join(file_name);
    fs::create_dir_all(&target_dir)
        .map_err(|error| format!("无法创建素材目录 {}: {error}", target_dir.display()))?;
    if target.metadata().map(|value| value.len()).ok() != Some(metadata.len()) {
        fs::copy(&canonical, &target)
            .map_err(|error| format!("无法导入素材 {}: {error}", canonical.display()))?;
    }
    Ok((id, target, metadata))
}

fn image_size(path: &Path, content_type: &str) -> (Option<u32>, Option<u32>) {
    if !content_type.starts_with("image/") {
        return (None, None);
    }
    image_dimensions(path)
        .map(|(width, height)| (Some(width), Some(height)))
        .unwrap_or((None, None))
}

fn import_markdown_content(
    app: &AppHandle,
    markdown_path: &Path,
    markdown: String,
) -> Result<NativeMarkdownBundle, String> {
    let canonical_markdown = markdown_path
        .canonicalize()
        .map_err(|error| format!("无法打开文档 {}: {error}", markdown_path.display()))?;
    let base_dir = canonical_markdown.parent().unwrap_or(Path::new("."));
    let asset_root = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位应用素材目录: {error}"))?
        .join("lovpen-assets");
    let references = collect_references(&markdown);
    let total = references.len();
    let mut assets = Vec::new();
    let mut missing_sources = Vec::new();

    for (index, reference) in references.into_iter().enumerate() {
        let _ = app.emit(
            "markdown-import-progress",
            MarkdownImportProgress {
                current: index,
                total,
                label: reference.source.clone(),
            },
        );
        let Some(source) = source_path(&reference.source, base_dir) else {
            missing_sources.push(reference.source);
            continue;
        };
        if !source.is_file() {
            missing_sources.push(reference.source);
            continue;
        }

        match import_asset(&source, &asset_root) {
            Ok((id, target, metadata)) => {
                let content_type = mime_type(&target);
                let (width, height) = image_size(&target, &content_type);
                assets.push(NativeMarkdownAsset {
                    source: reference.source,
                    kind: reference.kind.to_string(),
                    id,
                    name: target
                        .file_name()
                        .and_then(|value| value.to_str())
                        .unwrap_or("asset")
                        .to_string(),
                    path: target.to_string_lossy().into_owned(),
                    mime_type: content_type,
                    size: metadata.len(),
                    width,
                    height,
                });
            }
            Err(_) => missing_sources.push(reference.source),
        }
        let _ = app.emit(
            "markdown-import-progress",
            MarkdownImportProgress {
                current: index + 1,
                total,
                label: source
                    .file_name()
                    .and_then(|value| value.to_str())
                    .unwrap_or("素材")
                    .to_string(),
            },
        );
    }

    Ok(NativeMarkdownBundle {
        name: canonical_markdown
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("document.md")
            .to_string(),
        source_path: canonical_markdown.to_string_lossy().into_owned(),
        markdown,
        assets,
        missing_sources,
    })
}

fn import_markdown(app: &AppHandle, markdown_path: &Path) -> Result<NativeMarkdownBundle, String> {
    let extension = markdown_path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    if !matches!(extension.to_ascii_lowercase().as_str(), "md" | "markdown") {
        return Err("请选择 Markdown 文档".to_string());
    }
    let markdown = fs::read_to_string(markdown_path)
        .map_err(|error| format!("无法读取 Markdown {}: {error}", markdown_path.display()))?;
    import_markdown_content(app, markdown_path, markdown)
}

#[tauri::command]
async fn import_markdown_document(
    app: AppHandle,
    path: String,
) -> Result<NativeMarkdownBundle, String> {
    let worker_app = app.clone();
    tauri::async_runtime::spawn_blocking(move || import_markdown(&worker_app, Path::new(&path)))
        .await
        .map_err(|error| format!("Markdown 导入任务失败: {error}"))?
}

#[tauri::command]
async fn import_markdown_dependencies(
    app: AppHandle,
    source_path: String,
    markdown: String,
) -> Result<NativeMarkdownBundle, String> {
    let worker_app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        import_markdown_content(&worker_app, Path::new(&source_path), markdown)
    })
    .await
    .map_err(|error| format!("Markdown 素材分析任务失败: {error}"))?
}

#[tauri::command]
async fn read_binary_file(path: String) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !path.to_ascii_lowercase().ends_with(".pdf") {
            return Err("只支持读取 PDF 文档".to_string());
        }
        let data = fs::read(&path).map_err(|error| format!("无法读取文件 {path}: {error}"))?;
        if !data.starts_with(b"%PDF-") {
            return Err("所选文件不是有效的 PDF 文档".to_string());
        }
        Ok(data)
    })
    .await
    .map_err(|error| format!("文件读取任务失败: {error}"))?
}

fn handle_auth_callback(app: AppHandle, listener: TcpListener, port: u16) -> Result<(), String> {
    let (mut stream, _) = listener
        .accept()
        .map_err(|error| format!("无法接收登录回调: {error}"))?;
    let mut request = [0_u8; 8192];
    let size = stream
        .read(&mut request)
        .map_err(|error| format!("无法读取登录回调: {error}"))?;
    let request = String::from_utf8_lossy(&request[..size]);
    let target = request
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .filter(|target| target.starts_with("/auth/callback"))
        .ok_or_else(|| "收到无效的登录回调".to_string())?;
    let callback_url = format!("http://localhost:{port}{target}");

    let body = "<!doctype html><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Lovpen 登录完成</title><style>body{margin:0;display:grid;min-height:100vh;place-items:center;background:#f9f9f7;color:#181818;font:15px system-ui}.card{padding:28px 32px;border:1px solid #d8d2c4;border-radius:12px;background:white;text-align:center}p{margin:8px 0 0;color:#6e675d}</style><div class=\"card\"><strong>已返回 Lovpen</strong><p>可以关闭此页面</p></div>";
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        body.len(),
        body
    );
    stream
        .write_all(response.as_bytes())
        .map_err(|error| format!("无法返回登录完成页面: {error}"))?;
    app.emit("desktop-auth-callback", callback_url)
        .map_err(|error| format!("无法通知登录完成: {error}"))?;
    Ok(())
}

#[tauri::command]
async fn start_auth_callback(app: AppHandle) -> Result<String, String> {
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .map_err(|error| format!("无法启动登录回调: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("无法获取登录回调地址: {error}"))?
        .port();
    tauri::async_runtime::spawn_blocking(move || {
        if let Err(error) = handle_auth_callback(app, listener, port) {
            eprintln!("Lovpen auth callback failed: {error}");
        }
    });
    Ok(format!("http://localhost:{port}/auth/callback"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }));
    }

    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            import_markdown_document,
            import_markdown_dependencies,
            read_binary_file,
            start_auth_callback
        ])
        .run(tauri::generate_context!())
        .expect("error while running Lovpen desktop");
}

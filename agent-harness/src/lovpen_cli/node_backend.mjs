import {prepareBlocks} from './content_assets.mjs';
import fs from 'node:fs/promises';
import {constants as fsConstants} from 'node:fs';
import {spawn} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const readInput = async () => {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
};

const readJson = async (filePath) => JSON.parse(await fs.readFile(filePath, 'utf8'));

const listStems = async (directory, extension) => {
  const entries = await fs.readdir(directory, {withFileTypes: true});
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
    .map((entry) => entry.name.slice(0, -extension.length))
    .sort((left, right) => left.localeCompare(right));
};

const assetPaths = (root) => {
  const assets = path.join(root, 'packages', 'assets');
  return {
    themesJson: path.join(assets, 'themes.json'),
    highlightsJson: path.join(assets, 'highlights.json'),
    templateKitsJson: path.join(assets, 'template-kits.json'),
    themesDirectory: path.join(assets, 'themes'),
    highlightsDirectory: path.join(assets, 'highlights'),
    templatesDirectory: path.join(assets, 'templates'),
  };
};

const loadResources = async (root) => {
  const paths = assetPaths(root);
  const [themesCatalog, highlightsCatalog, templateKitsCatalog, themeStems, highlightStems, templates] = await Promise.all([
    readJson(paths.themesJson),
    readJson(paths.highlightsJson),
    readJson(paths.templateKitsJson),
    listStems(paths.themesDirectory, '.css'),
    listStems(paths.highlightsDirectory, '.css'),
    listStems(paths.templatesDirectory, '.html'),
  ]);
  const themeFiles = new Set(themeStems);
  const highlightFiles = new Set(highlightStems);
  const themes = themesCatalog
    .filter((theme) => theme && typeof theme.name === 'string' && typeof theme.className === 'string' && themeFiles.has(theme.className))
    .map((theme) => ({name: theme.name, class_name: theme.className}));
  const highlights = highlightsCatalog
    .filter((highlight) => highlight && typeof highlight.name === 'string' && highlightFiles.has(highlight.name))
    .map((highlight) => highlight.name);
  const templateKits = Array.isArray(templateKitsCatalog.templates)
    ? templateKitsCatalog.templates.map((kit) => ({
      id: kit.id,
      name: kit.name,
      version: kit.version,
      theme: kit.theme || null,
      highlight: kit.codeHighlight || null,
      template: kit.htmlLayout ? kit.htmlLayout.replace(/\.html$/, '') : null,
      theme_color: kit.customThemeColor || null,
    }))
    : [];
  return {themes, highlights, templates, template_kits: templateKits};
};

const selectTheme = (resources, value) => {
  const selected = resources.themes.find((theme) => theme.class_name === value || theme.name === value);
  if (!selected) {
    const error = new Error(`Unknown Lovpen theme: ${value}`);
    error.code = 'theme_not_found';
    error.hint = 'Run lovpen-cli resources and pass a listed theme name or class_name.';
    error.exitCode = 2;
    throw error;
  }
  return selected.class_name;
};

const selectHighlight = (resources, value) => {
  if (!resources.highlights.includes(value)) {
    const error = new Error(`Unknown Lovpen highlight: ${value}`);
    error.code = 'highlight_not_found';
    error.hint = 'Run lovpen-cli resources and pass a listed highlight.';
    error.exitCode = 2;
    throw error;
  }
  return value;
};

const selectTemplate = (resources, value) => {
  if (!value) return '';
  const clean = value.endsWith('.html') ? value.slice(0, -5) : value;
  if (!resources.templates.includes(clean)) {
    const error = new Error(`Unknown Lovpen template: ${value}`);
    error.code = 'template_not_found';
    error.hint = 'Run lovpen-cli resources and pass a listed template.';
    error.exitCode = 2;
    throw error;
  }
  return clean;
};

const selectTemplateKit = (resources, value) => {
  if (!value) return null;
  const normalized = value.trim().toLocaleLowerCase();
  const selected = resources.template_kits.find(
    (kit) => kit.id.toLocaleLowerCase() === normalized || kit.name.toLocaleLowerCase() === normalized,
  );
  if (!selected) {
    const error = new Error(`Unknown Lovpen template kit: ${value}`);
    error.code = 'template_kit_not_found';
    error.hint = 'Run lovpen-cli resources and pass a listed template-kit id or name.';
    error.exitCode = 2;
    throw error;
  }
  return selected;
};

const loadRenderer = async (root) => {
  const frontendRoot = path.join(root, 'packages', 'frontend');
  const requireFromFrontend = createRequire(path.join(frontendRoot, 'package.json'));
  let vite;
  try {
    vite = requireFromFrontend('vite');
  } catch (cause) {
    const error = new Error('Vite is not installed in packages/frontend.');
    error.code = 'backend_missing';
    error.hint = 'Run pnpm install in the Lovpen project root.';
    error.exitCode = 3;
    error.cause = cause;
    throw error;
  }
  const server = await vite.createServer({
    root: frontendRoot,
    configFile: path.join(frontendRoot, 'vite.config.ts'),
    server: {middlewareMode: true},
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const [renderer, store] = await Promise.all([
      server.ssrLoadModule('/src/services/standaloneRenderer.ts'),
      server.ssrLoadModule('/src/store/atoms.ts'),
    ]);
    return {renderer, store, vite, close: () => server.close()};
  } catch (error) {
    await server.close();
    throw error;
  }
};

const disabledPreviewPlugins = [
  'code-block-scale',
  'cover',
  'image-manager',
  'hide-first-heading',
  'heading-numbering',
  'toc',
  'link-footnotes',
].map((id, order) => ({id, enabled: false, order}));

const executableExists = async (candidate) => {
  try {
    await fs.access(candidate, fsConstants.X_OK);
    return candidate;
  } catch {
    return null;
  }
};

const resolveBrowser = async () => {
  const explicit = process.env.LOVPEN_CHROMIUM?.trim();
  const platformCandidates = process.platform === 'darwin'
    ? [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ]
    : process.platform === 'win32'
      ? [
        path.join(process.env.PROGRAMFILES || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(process.env['PROGRAMFILES(X86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      ]
      : [];
  const commandNames = process.platform === 'win32'
    ? ['chrome.exe', 'msedge.exe']
    : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];
  const pathCandidates = commandNames.flatMap((name) =>
    (process.env.PATH || '').split(path.delimiter).filter(Boolean).map((directory) => path.join(directory, name)),
  );
  const candidates = [explicit, ...platformCandidates, ...pathCandidates].filter(Boolean);

  for (const candidate of [...new Set(candidates)]) {
    const resolved = await executableExists(candidate);
    if (resolved) return resolved;
  }

  const error = new Error('Chrome or Chromium was not found for WeChat copy rendering.');
  error.code = 'browser_missing';
  error.hint = 'Install Chrome/Chromium or set LOVPEN_CHROMIUM to its executable path.';
  error.exitCode = 3;
  throw error;
};

const runBrowser = (executable, argv, timeoutMs = 60000) => new Promise((resolve, reject) => {
  const child = spawn(executable, argv, {stdio: ['ignore', 'pipe', 'pipe']});
  const stdout = [];
  const stderr = [];
  let stdoutBytes = 0;
  let stdoutTail = '';
  let domComplete = false;
  let terminalError = null;
  const maxOutputBytes = 64 * 1024 * 1024;
  const timer = setTimeout(() => {
    child.kill('SIGKILL');
    const detail = Buffer.concat(stderr).toString('utf8').trim().split('\n').slice(-3).join(' | ');
    const error = new Error(`Chromium timed out while rendering WeChat clipboard HTML${detail ? `: ${detail}` : ''}`);
    error.code = 'browser_timeout';
    error.hint = 'Inspect the input document and the configured Chromium executable.';
    error.exitCode = 4;
    terminalError = error;
  }, timeoutMs);

  child.stdout.on('data', (chunk) => {
    stdoutBytes += chunk.length;
    if (stdoutBytes > maxOutputBytes) {
      child.kill('SIGKILL');
      const error = new Error('Chromium output exceeded the 64 MiB safety limit.');
      error.code = 'browser_output_too_large';
      error.hint = 'Render a smaller Markdown document.';
      error.exitCode = 4;
      terminalError = error;
      return;
    }
    stdout.push(chunk);
    stdoutTail = `${stdoutTail}${chunk.toString('utf8')}`.slice(-64);
    if (!domComplete && stdoutTail.includes('</html>')) {
      domComplete = true;
      child.kill('SIGTERM');
    }
  });
  child.stderr.on('data', (chunk) => stderr.push(chunk));
  child.on('error', (cause) => {
    clearTimeout(timer);
    const error = new Error(`Could not start Chromium: ${cause.message}`);
    error.code = 'browser_start_failed';
    error.hint = 'Run doctor and verify the reported browser executable.';
    error.exitCode = 3;
    terminalError = error;
    reject(error);
  });
  child.on('close', (code) => {
    clearTimeout(timer);
    if (terminalError) {
      reject(terminalError);
      return;
    }
    if (!domComplete || (code !== 0 && code !== null)) {
      const detail = Buffer.concat(stderr).toString('utf8').trim().split('\n').slice(-3).join(' | ');
      const error = new Error(`Chromium exited with code ${code}${detail ? `: ${detail}` : ''}`);
      error.code = 'browser_failed';
      error.hint = 'Run doctor and inspect the selected theme and input document.';
      error.exitCode = 4;
      reject(error);
      return;
    }
    resolve(Buffer.concat(stdout).toString('utf8'));
  });
});

const compileBrowserSource = async (vite, sourcePath, exportName, globalName) => {
  const source = await fs.readFile(sourcePath, 'utf8');
  const browserSource = `${source.replace(/^export\s+/gm, '')}\nglobalThis[${JSON.stringify(globalName)}] = ${exportName};`;
  const transformed = await vite.transformWithEsbuild(browserSource, sourcePath, {
    loader: 'ts',
    target: 'es2020',
    format: 'iife',
    sourcemap: false,
  });
  return transformed.code;
};

const renderWechatClipboard = async ({root, vite, fragment, css, settings}) => {
  const sharedRoot = path.join(root, 'packages', 'shared', 'src');
  const [articleTransforms, clipboardTransform, browser] = await Promise.all([
    compileBrowserSource(
      vite,
      path.join(sharedRoot, 'article-transforms.ts'),
      'applyPreviewRenderPlugins',
      '__lovpenApplyPreviewRenderPlugins',
    ),
    compileBrowserSource(
      vite,
      path.join(sharedRoot, 'wechat-clipboard.ts'),
      'extractWechatClipboardHTML',
      '__lovpenExtractWechatClipboardHTML',
    ),
    resolveBrowser(),
  ]);
  const fragmentBase64 = Buffer.from(fragment, 'utf8').toString('base64');
  const cssBase64 = Buffer.from(css, 'utf8').toString('base64');
  const settingsBase64 = Buffer.from(JSON.stringify(settings), 'utf8').toString('base64');
  const script = `
${articleTransforms}
${clipboardTransform}
(() => {
  const decode = (value) => new TextDecoder().decode(Uint8Array.from(atob(value), (char) => char.charCodeAt(0)));
  const encode = (value) => {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  };
  try {
    const fragment = decode(${JSON.stringify(fragmentBase64)});
    const css = decode(${JSON.stringify(cssBase64)});
    const settings = JSON.parse(decode(${JSON.stringify(settingsBase64)}));
    const copyRoot = document.createElement('div');
    copyRoot.dataset.lovpenWechatCopyRoot = 'true';
    const surface = document.createElement('div');
    surface.className = 'lovpen-renderer';
    Object.assign(surface.style, {
      WebkitUserSelect: 'text',
      userSelect: 'text',
      flex: '1 1 0%',
      minHeight: '0',
      width: '100%',
      overflow: 'auto',
      scrollbarGutter: 'stable',
      position: 'relative',
      display: 'flex',
      flexDirection: 'column',
    });
    const content = document.createElement('div');
    content.className = 'lovpen-content-container';
    Object.assign(content.style, {position: 'relative', minHeight: '100%'});
    const style = document.createElement('style');
    style.title = 'lovpen-style';
    style.textContent = css;
    const article = document.createElement('div');
    article.style.background = 'transparent';
    article.innerHTML = globalThis.__lovpenApplyPreviewRenderPlugins(fragment, settings);
    article.querySelectorAll('pre').forEach((pre) => {
      pre.classList.add('lovpen-code-action-wrapper');
      pre.style.position = 'relative';
    });
    article.querySelectorAll('table').forEach((table) => {
      if (table.parentElement?.classList.contains('lovpen-table-wrapper')) return;
      const wrapper = document.createElement('div');
      wrapper.className = 'lovpen-table-wrapper';
      Object.assign(wrapper.style, {position: 'relative', display: 'inline-block', width: '100%'});
      table.parentNode?.insertBefore(wrapper, table);
      wrapper.appendChild(table);
    });
    content.append(style, article);
    surface.appendChild(content);
    copyRoot.appendChild(surface);
    document.body.replaceChildren(copyRoot);
    const result = globalThis.__lovpenExtractWechatClipboardHTML(surface, surface.outerHTML, {
      styleSourceElement: surface,
      backgroundSourceElement: copyRoot,
    });
    document.documentElement.dataset.lovpenResult = encode(result);
    document.documentElement.dataset.lovpenReady = 'true';
    document.body.replaceChildren();
  } catch (error) {
    document.documentElement.dataset.lovpenError = encode(error instanceof Error ? error.message : String(error));
    document.body.replaceChildren();
  }
})();`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><script>${script.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
  const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'lovpen-cli-wechat-'));
  const inputPath = path.join(temporaryDirectory, 'render.html');
  try {
    await fs.writeFile(inputPath, html, 'utf8');
    const dumped = await runBrowser(browser, [
      '--headless=new',
      '--disable-gpu',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-default-apps',
      '--disable-extensions',
      '--disable-sync',
      '--incognito',
      '--metrics-recording-only',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${path.join(temporaryDirectory, 'profile')}`,
      '--dump-dom',
      pathToFileURL(inputPath).href,
    ]);
    const resultMatch = dumped.match(/data-lovpen-result="([A-Za-z0-9+/=]+)"/);
    if (resultMatch) {
      return {html: Buffer.from(resultMatch[1], 'base64').toString('utf8'), browser};
    }
    const errorMatch = dumped.match(/data-lovpen-error="([A-Za-z0-9+/=]+)"/);
    const detail = errorMatch
      ? Buffer.from(errorMatch[1], 'base64').toString('utf8')
      : 'Chromium did not return the Lovpen completion marker.';
    const error = new Error(`WeChat clipboard rendering failed: ${detail}`);
    error.code = 'wechat_render_failed';
    error.hint = 'Inspect packages/shared/src/wechat-clipboard.ts and the selected render settings.';
    error.exitCode = 4;
    throw error;
  } finally {
    await fs.rm(temporaryDirectory, {recursive: true, force: true});
  }
};

const render = async (request, resources) => {
  const runtime = await loadRenderer(request.project_root);
  try {
    const templateKit = selectTemplateKit(resources, request.template_kit || '');
    if (templateKit && (request.theme || request.highlight || request.template)) {
      const error = new Error('Use --template-kit by itself; do not combine it with --theme, --highlight, or --template.');
      error.code = 'resource_conflict';
      error.hint = 'Remove the individual resource flags or omit --template-kit.';
      error.exitCode = 2;
      throw error;
    }
    const theme = selectTheme(resources, templateKit?.theme || request.theme || 'wabi-sabi');
    const highlight = selectHighlight(resources, templateKit?.highlight || request.highlight || 'default');
    const template = selectTemplate(resources, templateKit?.template || request.template || '');
    const personalInfo = {...runtime.store.defaultPersonalInfo};
    const settings = {
      ...runtime.store.defaultSettings,
      defaultStyle: theme,
      defaultHighlight: highlight,
      defaultTemplate: template,
      useTemplate: Boolean(template),
      lastSelectedTemplate: template,
      enableThemeColor: Boolean(templateKit?.theme_color),
      themeColor: templateKit?.theme_color || runtime.store.defaultSettings.themeColor,
      personalInfo,
    };
    const headlessSettings = {...settings, previewRenderPlugins: disabledPreviewPlugins};
    const articleInfo = {
      ...runtime.store.defaultArticleInfo,
      author: request.author || '',
      articleTitle: request.title || '',
    };
    const blocks = request.markdown.includes(':::') ? runtime.renderer.listContentBlocks(request.markdown) : [];
    const media = request.prepare_media && blocks.length ? await prepareBlocks(blocks, request) : null;
    // The offline reader has no browser encoder. Keep both originals visible in its static layout.
    if (!request.prepare_media) {
      for (const block of blocks) if (block.kind === 'compare') block.staticPreview = true;
    }
    let fragment = runtime.renderer.renderStandaloneArticle(
      request.markdown,
      headlessSettings,
      articleInfo,
      personalInfo,
      blocks.length ? blocks : undefined,
    );
    let css = runtime.renderer.composeStandaloneCSS(settings);
    if (blocks.length && request.format !== 'wechat') {
      const code = await compileBrowserSource(runtime.vite,
        path.join(request.project_root,'packages/shared/src/content-runtime.ts'),
        'mountContentBlocks', '__lovpenMount');
      css += runtime.renderer.contentBlockCSS + `
        html{background:#f4f2ed}
        body{max-width:760px;margin:0 auto;padding:0 0 48px;line-height:1.75}
        body>.lovpen-renderer{padding:clamp(16px,5vw,52px);border:1px solid #ebe7de;background:#fffefa}
        body>.lovpen-renderer h1:first-child{margin-top:0}
        body>.lovpen-renderer .lp-platform button{font-family:system-ui}
        body>.lovpen-renderer p{line-height:1.85}
        @page{margin:17mm}
        .lp-platform{position:sticky;top:6px;z-index:9;margin:12px auto 20px;box-shadow:0 1px 6px #47382016}
        .lovpen img{max-width:100%;height:auto}
        @media print {body,html,body>.lovpen-renderer{max-width:none;padding:0;background:white;border:none;font-size:10.8pt;line-height:1.5}
        body>.lovpen-renderer h2{margin:1.4em 0 .6em}body>.lovpen-renderer p{line-height:1.6;margin:0 0 1em}}`;
      fragment = runtime.renderer.blockToolbar + `<main class="lovpen-renderer">${fragment}</main><script>${code}\nglobalThis.__lovpenMount(document.body);</script>`;
    }
    const outputFormat = request.format === 'wechat' ? 'wechat' : 'standalone';
    const wechat = outputFormat === 'wechat'
      ? await renderWechatClipboard({root: request.project_root, vite: runtime.vite, fragment, css, settings})
      : null;
    return {
      fragment: wechat?.html || fragment,
      ...(blocks.length && {content_blocks: blocks.map(b=>b.kind), media}),
      css,
      theme,
      highlight,
      template: template || null,
      template_kit: templateKit ? {id: templateKit.id, name: templateKit.name, version: templateKit.version} : null,
      format: outputFormat,
      renderer_source: 'packages/frontend/src/services/standaloneRenderer.ts',
      renderer_mode: outputFormat === 'wechat' ? 'wechat-browser-copy' : 'standalone-headless-core',
      clipboard_source: outputFormat === 'wechat' ? 'packages/shared/src/wechat-clipboard.ts#extractWechatClipboardHTML' : null,
      settings_source: 'packages/frontend/src/store/atoms.ts#defaultSettings',
      browser: wechat?.browser || null,
      disabled_preview_plugins: outputFormat === 'wechat' ? [] : disabledPreviewPlugins.map((plugin) => plugin.id),
      fragment_bytes: Buffer.byteLength(wechat?.html || fragment),
      css_bytes: Buffer.byteLength(css),
    };
  } finally {
    await runtime.close();
  }
};

const dispatch = async (request) => {
  if (!request || typeof request !== 'object' || typeof request.project_root !== 'string') {
    const error = new Error('The backend request is invalid.');
    error.code = 'backend_protocol_error';
    error.hint = 'Reinstall lovpen-cli from agent-harness.';
    throw error;
  }
  const resources = await loadResources(request.project_root);
  if (request.command === 'resources') return resources;
  if (request.command === 'render') {
    if (typeof request.markdown !== 'string') {
      const error = new Error('The render request is missing Markdown text.');
      error.code = 'backend_protocol_error';
      error.hint = 'Pass an existing UTF-8 Markdown file.';
      error.exitCode = 2;
      throw error;
    }
    return render(request, resources);
  }
  const error = new Error(`Unsupported backend command: ${request.command}`);
  error.code = 'invalid_command';
  error.hint = 'Run lovpen-cli capabilities.';
  error.exitCode = 2;
  throw error;
};

let response;
let exitCode = 0;
try {
  const request = await readInput();
  response = {ok: true, data: await dispatch(request)};
} catch (error) {
  exitCode = Number.isInteger(error?.exitCode) ? error.exitCode : 4;
  response = {
    ok: false,
    error: {
      code: typeof error?.code === 'string' ? error.code : 'backend_failed',
      message: error instanceof Error ? error.message : 'The Lovpen renderer failed.',
      hint: typeof error?.hint === 'string' ? error.hint : 'Run doctor and inspect the Lovpen renderer.',
      exit_code: exitCode,
    },
  };
}

process.stdout.write(`${JSON.stringify(response)}\n`, () => process.exit(exitCode));

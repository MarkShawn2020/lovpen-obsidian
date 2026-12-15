"""Real Lovpen backend adapter used by the generated CLI."""

from __future__ import annotations

import hashlib
import html
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, Optional


class BackendError(RuntimeError):
    def __init__(self, code: str, message: str, exit_code: int, hint: str = "") -> None:
        super().__init__(message)
        self.code = code
        self.exit_code = exit_code
        self.hint = hint


def load_spec() -> Dict[str, Any]:
    path = Path(__file__).with_name("cli_spec.json")
    return json.loads(path.read_text(encoding="utf-8"))


def harness_root() -> Path:
    return Path(__file__).resolve().parents[2]


def project_root(spec: Dict[str, Any], explicit: Optional[str] = None) -> Path:
    configured = explicit or os.environ.get("LOV_CLI_PROJECT_ROOT")
    if configured:
        return Path(configured).expanduser().resolve()
    relative = spec["project"]["root_relative"]
    return (harness_root() / relative).resolve()


def backend_executable(spec: Dict[str, Any], root: Path) -> Optional[str]:
    executable = spec.get("backend", {}).get("executable")
    if not executable:
        return None
    if executable == "$PYTHON":
        return sys.executable
    if "/" in executable or "\\" in executable:
        candidate = Path(executable)
        if not candidate.is_absolute():
            candidate = root / candidate
        return str(candidate) if candidate.exists() else None
    return shutil.which(executable)


def _node_version(executable: Optional[str]) -> Dict[str, Any]:
    if not executable:
        return {"ok": False, "resolved": None, "version": None}
    try:
        completed = subprocess.run(
            [executable, "--version"],
            capture_output=True,
            text=True,
            shell=False,
            timeout=5,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return {"ok": False, "resolved": executable, "version": None}
    version = completed.stdout.strip()
    major_text = version.removeprefix("v").split(".", 1)[0]
    try:
        supported = completed.returncode == 0 and int(major_text) >= 20
    except ValueError:
        supported = False
    return {"ok": supported, "resolved": executable, "version": version or None}


def _browser_executable() -> Optional[str]:
    explicit = os.environ.get("LOVPEN_CHROMIUM", "").strip()
    candidates = [explicit] if explicit else []
    if sys.platform == "darwin":
        candidates.extend(
            [
                "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                "/Applications/Chromium.app/Contents/MacOS/Chromium",
                "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            ]
        )
    elif sys.platform == "win32":
        candidates.extend(
            [
                str(
                    Path(os.environ.get("PROGRAMFILES", ""))
                    / "Google/Chrome/Application/chrome.exe"
                ),
                str(
                    Path(os.environ.get("PROGRAMFILES(X86)", ""))
                    / "Microsoft/Edge/Application/msedge.exe"
                ),
            ]
        )
    for candidate in candidates:
        if candidate and Path(candidate).is_file() and os.access(candidate, os.X_OK):
            return str(Path(candidate).resolve())
    for command in (
        "google-chrome",
        "google-chrome-stable",
        "chromium",
        "chromium-browser",
        "microsoft-edge",
    ):
        resolved = shutil.which(command)
        if resolved:
            return resolved
    return None


def _browser_version(executable: Optional[str]) -> Dict[str, Any]:
    if not executable:
        return {"ok": False, "resolved": None, "version": None}
    try:
        completed = subprocess.run(
            [executable, "--version"],
            capture_output=True,
            text=True,
            shell=False,
            timeout=10,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return {"ok": False, "resolved": executable, "version": None}
    version = (completed.stdout or completed.stderr).strip()
    digits = "".join(char if char.isdigit() else " " for char in version).split()
    major = int(digits[0]) if digits else 0
    return {
        "ok": completed.returncode == 0 and major >= 109,
        "resolved": executable,
        "version": version or None,
    }


def doctor(spec: Dict[str, Any], explicit_root: Optional[str] = None) -> Dict[str, Any]:
    root = project_root(spec, explicit_root)
    executable = backend_executable(spec, root)
    frontend = root / "packages" / "frontend"
    expected_files = {
        "renderer": frontend / "src" / "services" / "standaloneRenderer.ts",
        "clipboard_renderer": root / "packages" / "shared" / "src" / "wechat-clipboard.ts",
        "article_transforms": root / "packages" / "shared" / "src" / "article-transforms.ts",
        "vite": frontend / "node_modules" / "vite",
        "themes": root / "packages" / "assets" / "themes.json",
        "highlights": root / "packages" / "assets" / "highlights.json",
        "templates": root / "packages" / "assets" / "templates",
    }
    checks: Dict[str, Dict[str, Any]] = {
        "project_root": {"ok": root.is_dir(), "path": str(root)},
        "backend": {
            **_node_version(executable),
            "name": spec.get("backend", {}).get("name", "project backend"),
        },
        "browser": _browser_version(_browser_executable()),
    }
    checks.update(
        {
            name: {"ok": path.exists(), "path": str(path)}
            for name, path in expected_files.items()
        }
    )
    return {"ready": all(item["ok"] for item in checks.values()), "checks": checks}


def _node_bridge_path() -> Path:
    return Path(__file__).with_name("node_backend.mjs")


def _run_node_backend(
    spec: Dict[str, Any], root: Path, request: Dict[str, Any]
) -> Dict[str, Any]:
    executable = backend_executable(spec, root)
    if not executable:
        raise BackendError(
            "backend_missing",
            "Node.js was not found.",
            3,
            spec.get("backend", {}).get("install", "Install the required backend."),
        )
    bridge = _node_bridge_path()
    if not bridge.is_file():
        raise BackendError(
            "backend_missing",
            "The installed Lovpen Node bridge is missing.",
            3,
            "Reinstall lovpen-cli from agent-harness.",
        )
    timeout = int(spec.get("backend", {}).get("timeout_seconds", 120))
    payload = {**request, "project_root": str(root)}
    started = time.monotonic()
    try:
        completed = subprocess.run(
            [executable, "--no-warnings", str(bridge)],
            cwd=str(root),
            input=json.dumps(payload, ensure_ascii=False),
            capture_output=True,
            text=True,
            shell=False,
            timeout=timeout,
            check=False,
        )
    except FileNotFoundError as exc:
        raise BackendError(
            "backend_missing",
            "Node.js was not found.",
            3,
            spec.get("backend", {}).get("install", "Install the required backend."),
        ) from exc
    except subprocess.TimeoutExpired as exc:
        raise BackendError(
            "backend_timeout",
            f"The Lovpen renderer exceeded the {timeout}s timeout.",
            4,
            "Inspect the project runtime and the input document.",
        ) from exc

    duration_ms = round((time.monotonic() - started) * 1000)
    try:
        response = json.loads(completed.stdout)
    except json.JSONDecodeError as exc:
        raise BackendError(
            "backend_protocol_error",
            "The Lovpen renderer did not return a valid JSON response.",
            4,
            "Run doctor and inspect the project renderer dependencies.",
        ) from exc

    if completed.returncode != 0 or not response.get("ok"):
        error = response.get("error") if isinstance(response, dict) else None
        code = error.get("code", "backend_failed") if isinstance(error, dict) else "backend_failed"
        message = (
            error.get("message", "The Lovpen renderer failed.")
            if isinstance(error, dict)
            else "The Lovpen renderer failed."
        )
        hint = (
            error.get("hint", "Run doctor and inspect the project renderer.")
            if isinstance(error, dict)
            else "Run doctor and inspect the project renderer."
        )
        exit_code = int(error.get("exit_code", 4)) if isinstance(error, dict) else 4
        raise BackendError(code, message, exit_code, hint)

    data = response.get("data")
    if not isinstance(data, dict):
        raise BackendError(
            "backend_protocol_error",
            "The Lovpen renderer returned an invalid data object.",
            4,
            "Inspect the installed Node bridge.",
        )
    data["duration_ms"] = duration_ms
    return data


def _validate_resources(data: Dict[str, Any]) -> None:
    for key in ("themes", "highlights", "templates", "template_kits"):
        values = data.get(key)
        if not isinstance(values, list) or not values:
            raise BackendError(
                "postcondition_failed",
                f"Lovpen resource catalog '{key}' is empty or invalid.",
                4,
                "Inspect packages/assets and rerun doctor.",
            )


def _resolve_user_path(value: str) -> Path:
    return Path(value).expanduser().resolve()


def _compose_document(fragment: str, css: str, title: str) -> str:
    safe_title = html.escape(title, quote=False)
    return (
        "<!doctype html>\n"
        '<html lang="zh-CN">\n'
        "<head>\n"
        '  <meta charset="utf-8">\n'
        '  <meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f"  <title>{safe_title}</title>\n"
        "  <style>\n"
        f"{css}\n"
        "  </style>\n"
        "</head>\n"
        "<body>\n"
        f"{fragment}\n"
        "</body>\n"
        "</html>\n"
    )


def _write_verified_output(
    output: Path, content: str, output_format: str
) -> Dict[str, Any]:
    if not output.parent.is_dir():
        raise BackendError(
            "output_parent_missing",
            "The output directory does not exist.",
            2,
            f"Create the directory first: {output.parent}",
        )
    replaced = output.exists()
    payload = content.encode("utf-8")
    temp_path: Optional[Path] = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb", prefix=f".{output.name}.", suffix=".tmp", dir=output.parent, delete=False
        ) as handle:
            temp_path = Path(handle.name)
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_path, output)
        temp_path = None
    except OSError as exc:
        raise BackendError(
            "output_write_failed",
            f"Could not write the HTML output: {output}",
            4,
            "Check the output path and directory permissions.",
        ) from exc
    finally:
        if temp_path and temp_path.exists():
            temp_path.unlink()

    actual = output.read_bytes()
    common_valid = actual == payload and b'id="article-section"' in actual
    format_valid = (
        b"<style>" in actual
        if output_format == "standalone"
        else b"<style" not in actual
        and b'<section class="lovpen-renderer"' in actual
        and b"style=" in actual
    )
    if not common_valid or not format_valid:
        raise BackendError(
            "postcondition_failed",
            "The generated HTML failed output verification.",
            4,
            "Inspect the output file and the Lovpen renderer response.",
        )
    return {
        "output": str(output),
        "bytes": len(actual),
        "sha256": hashlib.sha256(actual).hexdigest(),
        "replaced": replaced,
    }


def _render(
    spec: Dict[str, Any], root: Path, values: Dict[str, Any], command: Dict[str, Any]
) -> Dict[str, Any]:
    input_path = _resolve_user_path(str(values.get("input", "")))
    output_path = _resolve_user_path(str(values.get("output", "")))
    if input_path == output_path:
        raise BackendError(
            "unsafe_output",
            "Input and output paths must be different.",
            5,
            "Choose a separate .html output path.",
        )
    if not input_path.is_file():
        raise BackendError(
            "input_not_found",
            f"Markdown input does not exist: {input_path}",
            2,
            "Pass an existing UTF-8 Markdown file.",
        )
    if output_path.exists() and not output_path.is_file():
        raise BackendError(
            "unsafe_output",
            f"The output path is not a regular file: {output_path}",
            5,
            "Choose a writable .html file path.",
        )
    try:
        markdown = input_path.read_text(encoding="utf-8")
    except (OSError, UnicodeError) as exc:
        raise BackendError(
            "input_invalid",
            "The Markdown input could not be read as UTF-8.",
            2,
            "Convert the document to UTF-8 and try again.",
        ) from exc

    title = str(values.get("title") or input_path.stem)
    output_format = str(values.get("format") or "standalone")
    backend_data = _run_node_backend(
        spec,
        root,
        {
            "command": "render",
            "input": str(input_path),
            "output": str(output_path),
            "prepare_media": bool(values.get("prepare_media") and not values.get("dry_run")),
            "markdown": markdown,
            "format": output_format,
            "template_kit": str(values.get("template_kit") or ""),
            "theme": str(values.get("theme") or ""),
            "highlight": str(values.get("highlight") or ""),
            "template": str(values.get("template") or ""),
            "title": str(values.get("title") or ""),
            "author": str(values.get("author") or ""),
        },
    )
    fragment = backend_data.pop("fragment", None)
    css = backend_data.pop("css", None)
    if not isinstance(fragment, str) or not fragment.strip() or not isinstance(css, str) or not css.strip():
        raise BackendError(
            "postcondition_failed",
            "The Lovpen renderer returned empty HTML or CSS.",
            4,
            "Inspect the selected theme, highlight, and template.",
        )
    document = fragment if output_format == "wechat" else _compose_document(fragment, css, title)
    encoded = document.encode("utf-8")
    common = {
        **backend_data,
        "input": str(input_path),
        "output": str(output_path),
        "format": output_format,
        "bytes": len(encoded),
        "sha256": hashlib.sha256(encoded).hexdigest(),
        "postconditions": command.get("postconditions", []),
    }
    if values.get("dry_run"):
        return {**common, "dry_run": True, "written": False, "replaced": output_path.exists()}

    verified = _write_verified_output(output_path, document, output_format)
    return {**common, **verified, "dry_run": False, "written": True}


def run_command(
    spec: Dict[str, Any],
    command: Dict[str, Any],
    values: Dict[str, Any],
    explicit_root: Optional[str] = None,
) -> Dict[str, Any]:
    root = project_root(spec, explicit_root)
    if not root.is_dir():
        raise BackendError(
            "project_not_found",
            "The configured Lovpen project root does not exist.",
            3,
            "Set LOV_CLI_PROJECT_ROOT or pass --project-root.",
        )
    name = command["name"]
    if name == "resources":
        data = _run_node_backend(spec, root, {"command": "resources"})
        _validate_resources(data)
        return {**data, "postconditions": command.get("postconditions", [])}
    if name == "render":
        return _render(spec, root, values, command)
    raise BackendError(
        "invalid_command",
        f"No custom backend handler is registered for '{name}'.",
        2,
        "Run capabilities to list supported commands.",
    )

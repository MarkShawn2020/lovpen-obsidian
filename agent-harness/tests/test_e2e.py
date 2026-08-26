from __future__ import annotations

import json
import hashlib
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path


HARNESS_ROOT = Path(__file__).resolve().parents[1]


def installed_cli() -> str:
    resolved = shutil.which("lovpen-cli")
    if not resolved:
        raise RuntimeError(
            "lovpen-cli is not installed. Run: python3 -m pip install -e ."
        )
    return resolved


class InstalledCommandE2ETests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.cli = installed_cli()

    def run_cli(self, *args: str) -> subprocess.CompletedProcess[str]:
        with tempfile.TemporaryDirectory(prefix="lov-cli-e2e-") as neutral:
            return subprocess.run(
                [self.cli, *args],
                cwd=neutral,
                capture_output=True,
                text=True,
                check=False,
            )

    def test_installed_doctor(self) -> None:
        result = self.run_cli("--json", "doctor")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        payload = json.loads(result.stdout)
        self.assertTrue(payload["data"]["ready"])
        self.assertTrue(payload["data"]["checks"]["renderer"]["ok"])

    def test_real_resource_catalogs(self) -> None:
        result = self.run_cli("--json", "resources")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        payload = json.loads(result.stdout)
        self.assertTrue(payload["ok"])
        for key in ("themes", "highlights", "templates", "template_kits"):
            self.assertGreater(len(payload["data"][key]), 0, key)
        self.assertIn("default", payload["data"]["highlights"])
        self.assertTrue(
            any(theme["class_name"] == "wabi-sabi" for theme in payload["data"]["themes"])
        )
        typora = next(
            kit for kit in payload["data"]["template_kits"] if kit["id"] == "typora-newsprint"
        )
        self.assertEqual(typora["theme"], "typora-newsprint")
        self.assertEqual(typora["highlight"], "github")

    def test_real_render_and_verified_artifact(self) -> None:
        with tempfile.TemporaryDirectory(prefix="lovpen-cli-render-") as neutral:
            root = Path(neutral)
            markdown = root / "article.md"
            output = root / "article.html"
            markdown.write_text(
                """---
title: CLI Front Matter
author: Lovpen
---

# Real Renderer

Hello **Lovpen CLI**.

```ts
const ready: boolean = true;
```
""",
                encoding="utf-8",
            )
            result = subprocess.run(
                [
                    self.cli,
                    "--json",
                    "render",
                    str(markdown),
                    "--output",
                    str(output),
                    "--format",
                    "standalone",
                    "--theme",
                    "wabi-sabi",
                    "--highlight",
                    "default",
                ],
                cwd=neutral,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            payload = json.loads(result.stdout)
            data = payload["data"]
            artifact = output.read_bytes()
            self.assertTrue(data["written"])
            self.assertEqual(data["renderer_source"], "packages/frontend/src/services/standaloneRenderer.ts")
            self.assertEqual(data["renderer_mode"], "standalone-headless-core")
            self.assertEqual(data["format"], "standalone")
            self.assertEqual(data["bytes"], len(artifact))
            self.assertEqual(data["sha256"], hashlib.sha256(artifact).hexdigest())
            self.assertIn(b'id="article-section"', artifact)
            self.assertIn(b"Real Renderer", artifact)
            self.assertIn(b"Lovpen CLI", artifact)
            self.assertIn(b'class="hljs language-ts"', artifact)
            self.assertIn(b"<style>", artifact)
            self.assertIn(b".lovpen", artifact)

    def test_wechat_template_kit_uses_shared_browser_copy_contract(self) -> None:
        with tempfile.TemporaryDirectory(prefix="lovpen-cli-wechat-") as neutral:
            root = Path(neutral)
            markdown = root / "article.md"
            output = root / "article.wechat.html"
            markdown.write_text(
                """# WeChat Contract

Read the [Lovpen site](https://example.com/lovpen).

![Caption text](https://example.com/image.png)

| Mode | Ready |
| --- | --- |
| WeChat | yes |

```ts
const ready: boolean = true;
```
""",
                encoding="utf-8",
            )
            result = subprocess.run(
                [
                    self.cli,
                    "--json",
                    "render",
                    str(markdown),
                    "--output",
                    str(output),
                    "--format",
                    "wechat",
                    "--template-kit",
                    "typora-newsprint",
                ],
                cwd=neutral,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            data = json.loads(result.stdout)["data"]
            artifact = output.read_bytes()
            self.assertEqual(data["format"], "wechat")
            self.assertEqual(data["theme"], "typora-newsprint")
            self.assertEqual(data["highlight"], "github")
            self.assertEqual(data["template_kit"]["id"], "typora-newsprint")
            self.assertEqual(data["renderer_mode"], "wechat-browser-copy")
            self.assertEqual(
                data["clipboard_source"],
                "packages/shared/src/wechat-clipboard.ts#extractWechatClipboardHTML",
            )
            self.assertEqual(data["disabled_preview_plugins"], [])
            self.assertTrue(data["browser"])
            self.assertEqual(data["bytes"], len(artifact))
            self.assertEqual(data["sha256"], hashlib.sha256(artifact).hexdigest())
            self.assertTrue(artifact.startswith(b'<section class="lovpen-renderer" style="'))
            self.assertNotIn(b"<style", artifact)
            self.assertIn(b'id="article-section"', artifact)
            self.assertIn(b"Noto Serif SC", artifact)
            self.assertIn(b"lovpen-image-caption", artifact)
            self.assertIn(b"lovpen-table-wrapper", artifact)
            self.assertIn(b"https://example.com/lovpen", artifact)

    def test_template_kit_rejects_individual_resource_flags(self) -> None:
        with tempfile.TemporaryDirectory(prefix="lovpen-cli-conflict-") as neutral:
            root = Path(neutral)
            markdown = root / "article.md"
            markdown.write_text("# Conflict\n", encoding="utf-8")
            result = subprocess.run(
                [
                    self.cli,
                    "--json",
                    "render",
                    str(markdown),
                    "--output",
                    str(root / "article.html"),
                    "--format",
                    "wechat",
                    "--template-kit",
                    "typora-newsprint",
                    "--theme",
                    "wabi-sabi",
                ],
                cwd=neutral,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
            payload = json.loads(result.stdout)
            self.assertEqual(payload["error"]["code"], "resource_conflict")

    def test_render_dry_run_does_not_write(self) -> None:
        with tempfile.TemporaryDirectory(prefix="lovpen-cli-dry-run-") as neutral:
            root = Path(neutral)
            markdown = root / "article.md"
            output = root / "article.html"
            markdown.write_text("# Dry run\n", encoding="utf-8")
            result = subprocess.run(
                [self.cli, "--json", "render", str(markdown), "--output", str(output), "--dry-run"],
                cwd=neutral,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            data = json.loads(result.stdout)["data"]
            self.assertTrue(data["dry_run"])
            self.assertFalse(data["written"])
            self.assertFalse(output.exists())

    def test_render_missing_input_is_parseable_failure(self) -> None:
        result = self.run_cli(
            "--json",
            "render",
            "missing.md",
            "--output",
            "missing.html",
        )
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        payload = json.loads(result.stdout)
        self.assertFalse(payload["ok"])
        self.assertEqual(payload["error"]["code"], "input_not_found")


if __name__ == "__main__":
    unittest.main()

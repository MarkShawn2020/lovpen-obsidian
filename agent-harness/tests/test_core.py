from __future__ import annotations

import json
import os
import subprocess
import sys
import unittest
from pathlib import Path


HARNESS_ROOT = Path(__file__).resolve().parents[1]
ENV = os.environ.copy()
ENV["PYTHONPATH"] = str(HARNESS_ROOT / "src")
MODULE = [sys.executable, "-m", "lovpen_cli"]
sys.path.insert(0, str(HARNESS_ROOT / "src"))

from lovpen_cli.backend import BackendError, _compose_document, _validate_resources


class CoreContractTests(unittest.TestCase):
    def run_cli(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [*MODULE, *args],
            cwd=Path(__file__).resolve().parent,
            env=ENV,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_help(self) -> None:
        result = self.run_cli("--help")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("doctor", result.stdout)
        self.assertIn("capabilities", result.stdout)

    def test_capabilities_json(self) -> None:
        result = self.run_cli("--json", "capabilities")
        self.assertEqual(result.returncode, 0, result.stderr)
        payload = json.loads(result.stdout)
        self.assertTrue(payload["ok"])
        self.assertGreaterEqual(len(payload["data"]["commands"]), 1)
        self.assertIn("duration_ms", payload["meta"])

    def test_doctor_json(self) -> None:
        result = self.run_cli("--json", "doctor")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        payload = json.loads(result.stdout)
        self.assertTrue(payload["data"]["ready"])
        self.assertTrue(payload["data"]["checks"]["renderer"]["ok"])
        self.assertTrue(payload["data"]["checks"]["vite"]["ok"])
        self.assertTrue(payload["data"]["checks"]["browser"]["ok"])
        self.assertTrue(payload["data"]["checks"]["clipboard_renderer"]["ok"])

    def test_missing_project_root_json(self) -> None:
        result = self.run_cli(
            "--json",
            "--project-root",
            str(HARNESS_ROOT / "does-not-exist"),
            "doctor",
        )
        self.assertEqual(result.returncode, 3, result.stdout + result.stderr)
        payload = json.loads(result.stdout)
        self.assertFalse(payload["ok"])
        self.assertEqual(payload["error"]["code"], "dependency_check_failed")

    def test_missing_markdown_input_json(self) -> None:
        result = self.run_cli(
            "--json",
            "render",
            str(HARNESS_ROOT / "missing.md"),
            "--output",
            str(HARNESS_ROOT / "missing.html"),
        )
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        payload = json.loads(result.stdout)
        self.assertFalse(payload["ok"])
        self.assertEqual(payload["error"]["code"], "input_not_found")
        self.assertTrue(payload["error"]["context_id"].startswith("cli-"))

    def test_compose_document_escapes_title_and_preserves_renderer_output(self) -> None:
        document = _compose_document(
            '<section class="lovpen" id="article-section"><p>Body</p></section>',
            ".lovpen { color: red; }",
            "A < B",
        )
        self.assertIn("<title>A &lt; B</title>", document)
        self.assertIn('id="article-section"', document)
        self.assertIn(".lovpen { color: red; }", document)

    def test_resource_postcondition_rejects_empty_catalog(self) -> None:
        with self.assertRaises(BackendError) as raised:
            _validate_resources(
                {"themes": [], "highlights": ["default"], "templates": ["default"], "template_kits": ["raw"]}
            )
        self.assertEqual(raised.exception.code, "postcondition_failed")


if __name__ == "__main__":
    unittest.main()

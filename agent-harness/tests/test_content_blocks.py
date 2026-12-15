import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


class ContentBlocks(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.md = self.root / "input.md"
        self.out = self.root / "reader.html"

    def render(self, text, *flags, ok=True):
        self.md.write_text(text, encoding="utf-8")
        proc = subprocess.run(
            ["lovpen-cli", "--json", "render", str(self.md), "-o", str(self.out), *flags],
            cwd=self.root, capture_output=True, text=True, check=False,
        )
        self.assertEqual(proc.returncode == 0, ok, proc.stderr + proc.stdout[:400])
        return json.loads(proc.stdout)

    def test_directives_and_literal_examples(self):
        data = self.render("""# Examples

```md
:::compare
before: example.png
:::
```

:::compare
before: first.jpg
after: second.jpg
mode: opacity
:::

:::audio-compare
- title: A & B
  src: one.mp3
- title: C
  src: two.mp3
:::

:::video-compare
- src: one.mp4
- src: two.mp4
:::

:::media-clip
src: c.mp4
start: 1.25
end: 3
:::

:::prompt
【城市】 <b>literal</b> 【城市】
:::
""")["data"]
        self.assertEqual(data["content_blocks"], ["compare", "audio-compare", "video-compare", "media-clip", "prompt"])
        html = self.out.read_text(encoding="utf-8")
        self.assertIn('data-mode="opacity"', html)
        self.assertIn('data-start="1.25"', html)
        self.assertIn('&lt;b&gt;literal&lt;/b&gt;', html)
        self.assertEqual(html.count('data-key="【城市】"'), 1)
        self.assertIn('globalThis.__lovpenMount(document.body)', html)

    def test_wechat_copy_only_keeps_article_content(self):
        self.render(""":::compare
before: a.png
after: b.png
gif: proof.gif
:::

:::media-clip
src: movie.mp4
title: 片段甲
:::

:::prompt
你好【城市】
:::
""", "--format", "wechat")
        html = self.out.read_text(encoding="utf-8")
        for value in ["proof.gif", "片段甲", "你好【城市】", 'data-lp-media="video"']:
            self.assertIn(value, html)
        for tag in ["<button", "<script", "<video", "<input", "data-lp-view", "movie.mp4"]:
            self.assertNotIn(tag, html)

    def test_invalid_inputs_do_not_replace_a_draft(self):
        self.out.write_text("keep", encoding="utf-8")
        for invalid in ["src: javascript:alert(1)", "src: test.mp4\nstart: 2\nend: 1", "src: a\nsrc: b"]:
            self.render(":::media-clip\n" + invalid + "\n:::", ok=False)
            self.assertEqual(self.out.read_text(), "keep")

    def test_media_paths_and_dry_run(self):
        text = ":::media-clip\nsrc: ../elsewhere.mp4\n:::"
        self.render(text, "--prepare-media", "--dry-run")
        self.assertFalse(self.out.exists())
        self.render(text, "--prepare-media", ok=False)
        self.assertEqual(list(self.root.glob("lovpen-media-*")), [])

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "requires local FFmpeg")
    def test_prepared_clip_is_real_and_hashed(self):
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=duration=2", str(self.root / "in.wav")], check=True)
        data = self.render(":::media-clip\nsrc: in.wav\nstart: 0.5\nend: 1.2\n:::", "--prepare-media")["data"]
        asset = data["media"]["assets"][0]
        clip = self.root / asset["file"]
        self.assertEqual(hashlib.sha256(clip.read_bytes()).hexdigest(), asset["sha256"])
        duration = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(clip)])
        self.assertAlmostEqual(float(duration), 0.7, delta=0.08)

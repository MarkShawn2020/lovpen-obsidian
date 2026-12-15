# lovpen-cli

Render Lovpen Markdown as standalone HTML or as the same inline HTML produced by
Lovpen's WeChat copy action, and inspect its built-in publishing resources.

This harness was generated for **Lovpen** and calls its real backend.

## Install locally

```bash
python3 -m pip install -e .
lovpen-cli --help
```

If a Python 3.9 venv still bundles pip older than 21.3, use the local editable
fallback after installing the declared backend requirements:

```bash
python3 -m pip install -r requirements.txt
python3 setup.py develop
```

The target project defaults to the relative path recorded in `lov-cli.json`.
Set `LOV_CLI_PROJECT_ROOT` or pass global `--project-root` when the project has
moved.

WeChat format requires Chrome or Chromium 109 or newer. Set `LOVPEN_CHROMIUM`
only when the executable is outside the standard application or `PATH` locations.

## Content blocks

Use [content blocks](../docs/content-blocks.md) with `lovpen-cli --json render article.md -o index.html --prepare-media`. Each comparison yields one asset per target in `media.json`. The interactive view keeps the original controls. Local preparation requires FFmpeg with libx264, libmp3lame and drawtext, plus ffprobe. Keep the output HTML together with its generated media directory. Insert one native WeChat player per audio or video comparison.

## Agent usage

```bash
lovpen-cli --json doctor
lovpen-cli --json capabilities
```

Put global `--json` before the subcommand. Success emits one JSON object with
`ok: true`; failure exits nonzero and emits a stable diagnostic envelope.

## Project commands

```bash
lovpen-cli resources
lovpen-cli render article.md --output article.wechat.html --format wechat --template-kit typora-newsprint
lovpen-cli render article.md --output article.html --format standalone --theme wabi-sabi --highlight default
lovpen-cli render article.md --output article.html --format standalone --template "Anthropic Style" --title "Article title" --author "Author"
lovpen-cli --json render article.md --output article.wechat.html --format wechat --template-kit typora-newsprint --dry-run
```

`render` always calls the same `renderStandaloneArticle` and
`composeStandaloneCSS` services used by Lovpen's standalone web editor. A
template kit is atomic: for example, `typora-newsprint` selects the same Typora
theme and GitHub code highlight as the UI. Do not combine `--template-kit` with
`--theme`, `--highlight`, or `--template`.

`--format wechat` additionally runs Lovpen's shared preview transforms and
`extractWechatClipboardHTML` inside Chromium. Its output is the inline-styled
`<section>` written by the 微信公众号 copy action, without a `<style>` tag.
`--format standalone` preserves the previous self-contained document with an
embedded stylesheet and explicitly reports browser-only preview plugins as
disabled. Both formats are read back and report byte count and SHA-256.

## Test

```bash
python3 -m unittest discover -s tests -v
```

Complete the real workflow and results sections in `TEST.md` before setting
`status` in `lov-cli.json` to `ready`.

---
name: lovpen
description: Render Markdown with Lovpen themes or produce the same inline HTML used by Lovpen's WeChat copy action. Use when an agent needs verified standalone or WeChat-ready article HTML, or needs to inspect Lovpen's built-in themes, highlights, templates, and template kits.
metadata:
  version: "0.27.0"
---

# Lovpen

Use the bundled Lovpen CLI so generated HTML follows the product's real renderer and shared WeChat clipboard pipeline.

## Runtime

Resolve `SKILL_DIR` to this Skill's directory and `PROJECT_ROOT` to `$SKILL_DIR/project` in the release artifact. In a source checkout, use the repository root instead.

Before rendering, ensure the project dependencies exist:

```bash
pnpm --dir "$PROJECT_ROOT" install --frozen-lockfile
```

Invoke the bundled CLI without a global installation:

```bash
PYTHONPATH="$PROJECT_ROOT/agent-harness/src" \
LOV_CLI_PROJECT_ROOT="$PROJECT_ROOT" \
python3 -m lovpen_cli --json doctor
```

Stop and report the returned `context_id` when `doctor` is not ready. Do not replace missing renderer, browser, or catalog dependencies with approximate output.

## Workflow

1. Run `resources` when the requested theme, highlight, template, or template kit is not already exact.
2. Render with `--format standalone` for a self-contained HTML document, or `--format wechat` for the inline-styled section produced by Lovpen's browser clipboard path.
3. Prefer an atomic `--template-kit` when the user names one. Do not combine it with `--theme`, `--highlight`, or `--template`.
4. Read the JSON result and verify `written`, `bytes`, and `sha256` against the output file before reporting completion.

Example:

```bash
PYTHONPATH="$PROJECT_ROOT/agent-harness/src" \
LOV_CLI_PROJECT_ROOT="$PROJECT_ROOT" \
python3 -m lovpen_cli --json render article.md \
  --output article.wechat.html \
  --format wechat \
  --template-kit typora-newsprint
```

WeChat rendering requires Chrome or Chromium 109+. Set `LOVPEN_CHROMIUM` only when the executable is outside the standard application or `PATH` locations.

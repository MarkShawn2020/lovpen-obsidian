# CLI Contract — lovpen-cli

## Project

- Name: Lovpen
- Backend: Lovpen standalone renderer plus shared Chromium WeChat-copy renderer
- Console command: `lovpen-cli`
- Package: `lovpen_cli`

## Built-in commands

- `doctor` checks the project root and backend runtime.
- `info` reports project and harness identity.
- `capabilities` returns the complete machine-readable command inventory.

## Project-specific commands

| Command | Mutates | Description |
|---|---:|---|
| `resources` | no | List the themes, code highlights, templates, and template kits available to the Lovpen renderer. |
| `render` | yes | Render Markdown as standalone HTML or the inline HTML produced by Lovpen's WeChat copy action. |

## JSON and exit behavior

Use global `--json` before the command. Exit code 0 means success; 2 is usage or
contract failure; 3 is a missing runtime/project dependency; 4 is backend or
postcondition failure; 5 is an unsafe/conflicting state.

## Backend boundary

`render` loads `packages/frontend/src/services/standaloneRenderer.ts` through
the project's installed Vite runtime and calls `renderStandaloneArticle` plus
`composeStandaloneCSS`. `--template-kit` resolves the same atomic theme,
highlight, HTML layout, and theme-color selection as the Lovpen UI.

For `--format wechat`, the Node bridge compiles and runs
`applyPreviewRenderPlugins` and `extractWechatClipboardHTML` from the shared
Lovpen source inside Chrome/Chromium. The Python adapter writes that inline
clipboard `<section>` atomically and verifies that it contains the article root
and no stylesheet tag. `--format standalone` writes the prior complete document
with embedded CSS. Both formats verify bytes and SHA-256 after readback.

The Node bridge receives JSON on stdin and is invoked with an argument array and
`shell=False`. It does not echo document contents or reconstruct a shell command.

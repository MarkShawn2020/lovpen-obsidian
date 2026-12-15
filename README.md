<p align="center">
  <img src="docs/images/cover.png" alt="Lovpen Cover" width="100%">
</p>

<h1 align="center">
  <img src="assets/logo.svg" width="32" height="32" alt="Logo" align="top">
  Lovpen
</h1>

<p align="center">
  <strong>Format once, publish everywhere</strong><br>
  <sub>WeChat · Zhihu · XiaoHongShu · Twitter · arXiv</sub>
</p>

<p align="center">
  <a href="https://github.com/markshawn2020/lovpen-obsidian/releases"><img src="https://img.shields.io/github/v/release/markshawn2020/lovpen-obsidian" alt="GitHub release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/markshawn2020/lovpen-obsidian" alt="License"></a>
  <a href="https://github.com/markshawn2020/lovpen-obsidian/releases"><img src="https://img.shields.io/github/downloads/markshawn2020/lovpen-obsidian/total" alt="Downloads"></a>
</p>

---

Lovpen transforms Markdown into professionally formatted content across Web, Desktop, Obsidian, and agent workflows.

## Products

| Product | Entry |
| --- | --- |
| Web | [pen.lovstudio.ai](https://pen.lovstudio.ai) |
| Mable | [mable.lovstudio.ai](https://mable.lovstudio.ai) for adaptive Markdown table layouts and PNG export |
| Desktop | Download the signed macOS package from the [latest GitHub Release](https://github.com/markshawn2020/lovpen-obsidian/releases/latest) |
| Obsidian | Install through BRAT or download `obsidian-lovpen.zip` from the latest Release |
| Agent Skill | Download `lovpen-agent-skill.zip` from the latest Release and install the extracted `lovpen` folder |

![Lovpen Preview](packages/assets/images/screenshot.jpg)

## Features

### Content blocks
Open the [component library](https://pen.lovstudio.ai/components) to try six examples, preview each for Web, WeChat, Xiaohongshu and print, and insert the selected block into your document. Compare images, audition audio, synchronize videos, trim clips and fill prompt variables. See [Markdown syntax and local media export](docs/content-blocks.md).

### Real-Time Rendering
- **Zero-Delay Sync**: Instant editor-to-preview updates
- **Single Rendering Path**: No double-rendering or visual jumps
- **Smart Caching**: Intelligent plugin result caching

### Content Formatting
- **35+ Themes**: Minimalist, academic, and creative styles
- **Code Highlighting**: 20+ syntax themes with line numbers
- **Smart Layout**: Auto-numbering H2 headings, intelligent spacing
- **Mable Table Layout**: Height-and-density weighted Markdown table layouts with browser-auto comparison, reusable profiles, Caption/Logo branding, and PNG export
- **Adaptive Links**: Platform-specific conversion (footnotes for WeChat)

### Multi-Platform
- **One-Click Publishing**: Simultaneous distribution
- **Live Preview**: Real-time formatting updates
- **Draft Management**: Save and manage drafts

### Customization
- **Handlebars Templates**: Full template system
- **CSS Variables**: Dynamic theme customization
- **Plugin Architecture**: Extensible processing pipeline

## Installation

### Web

Open [pen.lovstudio.ai](https://pen.lovstudio.ai) without installing anything.

### Desktop

Download the signed macOS DMG from the [latest Release](https://github.com/markshawn2020/lovpen-obsidian/releases/latest).

### Obsidian via BRAT
Add this repository in BRAT:

```text
markshawn2020/lovpen-obsidian
```

### Obsidian manually
```bash
curl -L https://github.com/markshawn2020/lovpen-obsidian/releases/latest/download/obsidian-lovpen.zip -o obsidian-lovpen.zip
unzip obsidian-lovpen.zip -d /path/to/vault/.obsidian/plugins/
```

### Agent Skill

Download and extract `lovpen-agent-skill.zip`, then install the included `lovpen` directory with your Agent Skills-compatible client. The Skill uses Lovpen's real renderer and reports the generated artifact size and SHA-256.

### Development
```bash
git clone https://github.com/markshawn2020/lovpen-obsidian
cd lovpen-obsidian
pnpm install
pnpm build
```

## Usage

1. **Open Preview**: `Cmd/Ctrl+P` → "Lovpen: Preview"
2. **Customize**: Select theme, adjust settings
3. **Distribute**: Copy or auto-publish to platforms

### Platform Setup

<details>
<summary><b>WeChat Official Account</b></summary>

1. Get credentials from [WeChat MP Platform](https://mp.weixin.qq.com)
2. Configure AppID, AppSecret, Verification Token in settings
</details>

<details>
<summary><b>Zhihu</b></summary>

1. Login to Zhihu in browser
2. Copy cookie from DevTools → Settings
</details>

<details>
<summary><b>XiaoHongShu</b></summary>

1. Login to XiaoHongShu web
2. Extract cookie with `web_session` token
</details>

<details>
<summary><b>Twitter/X</b></summary>

1. Create app at [Twitter Developer Portal](https://developer.twitter.com)
2. Generate all tokens and add to settings
</details>

<details>
<summary><b>arXiv</b></summary>

Export a single PDF from the copy menu, then submit it through arXiv.
</details>

## Configuration

| Setting | Description | Default |
|---------|-------------|---------|
| Code Line Numbers | Show in code blocks | ✅ |
| H2 Auto-Numbering | Add "01.", "02." prefixes | ✅ |
| Link Conversion | Convert to footnotes | Non-WeChat |
| CSS Inline | Inline styles for compatibility | ✅ |

### Custom Themes

Add to `.obsidian/plugins/lovpen/themes/`:

```css
/* my-theme.css - must scope under .lovpen-renderer */
.lovpen-renderer {
  --primary-color: #2c3e50;
  --font-body: 'Inter', sans-serif;
}
```

## Architecture

```
lovpen-obsidian/
├── agent-harness/     # Agent Skill CLI and verification harness
├── packages/
│   ├── api/           # Shared Supabase client and generated types
│   ├── cli/           # Workspace command router
│   ├── desktop/       # Tauri desktop application
│   ├── obsidian/      # Core plugin (TypeScript, Obsidian API)
│   ├── frontend/      # UI (React 19, TailwindCSS 4, Jotai)
│   ├── web/           # Standalone Vite web application
│   └── shared/        # Common utilities
└── assets/
    ├── themes/        # 35+ built-in themes
    └── highlights/    # 20+ code styles
```

### Tech Stack
- **Core**: TypeScript, Obsidian Plugin API
- **UI**: React 19, Jotai, Radix UI, TailwindCSS 4
- **Processing**: Marked, Highlight.js, Handlebars
- **Build**: Turbo, ESBuild, Vite

## Development

```bash
pnpm install              # Install dependencies
pnpm download-highlights  # Fetch theme assets
pnpm dev                  # Start dev mode
pnpm check                # Type checking
```

## Roadmap

- [x] Real-time editor-renderer sync
- [ ] Official Obsidian Community Plugin listing
- [ ] Medium, Dev.to integration
- [ ] AI-powered content optimization
- [ ] Scheduled publishing

## Support

- [GitHub Issues](https://github.com/markshawn2020/lovpen-obsidian/issues)
- [GitHub Discussions](https://github.com/markshawn2020/lovpen-obsidian/discussions)

## License

MIT © [Mark Shawn](https://github.com/markshawn2020)

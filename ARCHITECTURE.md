# Lovpen 架构文档

## 架构理念：Frontend (React) + Platform (Obsidian/Web) 分离

类似于 **Tauri + React** 的架构模式：
- `packages/frontend/` = **纯 UI 层**（类似 Tauri 的 Web 前端）
- `packages/obsidian/` = **Obsidian 平台适配层**（类似 Tauri 的 Rust 后端）
- `packages/shared/` = **共享工具库**

```
┌─────────────────────────────────────────────────────────┐
│                    packages/frontend                     │
│                       (纯 UI 层)                         │
│  ┌─────────────────────────────────────────────────┐   │
│  │  React Components (平台无关)                    │   │
│  │  - LovpenReact.tsx                              │   │
│  │  - Toolbar, ArticleRenderer, etc.               │   │
│  └─────────────────────────────────────────────────┘   │
│  ┌─────────────────────────────────────────────────┐   │
│  │  Design System (统一设计系统)                   │   │
│  │  - index.css (CSS 变量 + TailwindCSS)          │   │
│  │  - 支持 Obsidian 和 Web 两种环境               │   │
│  └─────────────────────────────────────────────────┘   │
│  ┌─────────────────────────────────────────────────┐   │
│  │  Platform Adapters (平台适配器接口)             │   │
│  │  - web-adapter.ts                               │   │
│  └─────────────────────────────────────────────────┘   │
│  ┌─────────────────────────────────────────────────┐   │
│  │  Build Output (IIFE 构建产物)                   │   │
│  │  - dist/lovpen-react.iife.js                    │   │
│  │  - dist/style.css                               │   │
│  └─────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
                          ↓ (通过 IIFE 加载)
┌─────────────────────────────────────────────────────────┐
│               packages/obsidian                          │
│              (Obsidian 平台适配层)                       │
│  ┌─────────────────────────────────────────────────┐   │
│  │  Platform Integration                            │   │
│  │  - note-preview-external.tsx                     │   │
│  │  - 加载 frontend IIFE 包                         │   │
│  │  - 添加 .lovpen-obsidian-env 类                 │   │
│  │  - 提供 Obsidian API 绑定                       │   │
│  └─────────────────────────────────────────────────┘   │
│  ┌─────────────────────────────────────────────────┐   │
│  │  Obsidian Specific Logic                        │   │
│  │  - Markdown 处理                                 │   │
│  │  - 插件系统                                      │   │
│  │  - 模板引擎                                      │   │
│  └─────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
```

## 核心设计：统一的 CSS 变量系统

### 问题
- Frontend 使用 TailwindCSS 变量 (`--background`, `--foreground`, etc.)
- Obsidian 使用原生变量 (`--background-primary`, `--text-normal`, etc.)
- 两套变量系统导致 UI 呈现不一致

### 解决方案：CSS 变量映射层

#### 1. 默认主题（Web 环境）
```css
/* packages/frontend/src/index.css */
:root {
  --background: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  --border: oklch(0.922 0 0);
  /* ... 其他 TailwindCSS 变量 */
}
```

#### 2. Obsidian 环境适配
```css
/* packages/frontend/src/index.css */
.lovpen-obsidian-env {
  /* 将 Obsidian 变量映射到我们的设计系统 */
  --background: var(--background-primary, oklch(1 0 0));
  --foreground: var(--text-normal, oklch(0.145 0 0));
  --border: var(--background-modifier-border, oklch(0.922 0 0));
  --primary: var(--interactive-accent, oklch(0.205 0 0));
  /* ... 完整映射 */
}
```

#### 3. Obsidian 平台适配层
```typescript
// packages/obsidian/note-preview-external.tsx
async buildUI() {
  this.reactContainer = document.createElement('div');

  // 🔑 关键：添加 Obsidian 环境类，启用 CSS 变量映射
  this.reactContainer.classList.add('lovpen-obsidian-env');

  this.container.appendChild(this.reactContainer);
  await this.updateExternalReactComponent();
}
```

## 样式统一原则

### ✅ 正确做法
1. **所有基础样式定义在 `packages/frontend/src/index.css`**
2. **组件内不硬编码样式**（移除了 `dangerouslySetInnerHTML` 的内联样式）
3. **使用 CSS 变量而非硬编码颜色值**
4. **通过 CSS 类控制环境差异**（`.lovpen-obsidian-env`）

### ❌ 避免的做法
1. ~~在组件内硬编码 `<style dangerouslySetInnerHTML />`~~
2. ~~直接使用 Obsidian 的 CSS 变量~~
3. ~~在不同环境重复定义相同样式~~

## 构建流程

### Frontend 构建（Vite）
```bash
cd packages/frontend
pnpm build
# 输出:
# - dist/lovpen-react.iife.js  (IIFE 格式的 React 组件)
# - dist/style.css             (包含所有样式，含环境适配)
```

### Obsidian 构建（esbuild）
```bash
cd packages/obsidian
pnpm build
# 自动执行:
# 1. 构建 TypeScript 代码
# 2. 复制 frontend/dist/** 到 dist/frontend/
# 3. 复制到 Obsidian 插件目录（如果配置了 OBSIDIAN_PLUGIN_PATH）
```

## CSS 变量映射表

| 设计令牌 | Web 默认值 | Obsidian 映射 |
|---------|-----------|--------------|
| `--background` | `oklch(1 0 0)` | `var(--background-primary)` |
| `--foreground` | `oklch(0.145 0 0)` | `var(--text-normal)` |
| `--border` | `oklch(0.922 0 0)` | `var(--background-modifier-border)` |
| `--primary` | `oklch(0.205 0 0)` | `var(--interactive-accent)` |
| `--muted-foreground` | `oklch(0.556 0 0)` | `var(--text-muted)` |
| `--destructive` | `oklch(0.577 0.245 27.325)` | `var(--text-error)` |

完整映射见 `packages/frontend/src/index.css` 中的 `.lovpen-obsidian-env` 类。

## 开发工作流

### Web 开发（独立模式）
```bash
pnpm dev:web
# 访问 http://localhost:1101
# 使用 Web 适配器 (web-adapter.ts)
# 样式使用 :root 的默认值
```

### Obsidian 开发（HMR 模式）
```bash
# 终端 1: 启动 Frontend HMR
cd packages/frontend && pnpm dev

# 终端 2: 启动 Obsidian 监听
cd packages/obsidian && pnpm dev

# Obsidian 插件会自动从 http://localhost:5173 加载 HMR 版本
# 样式通过 .lovpen-obsidian-env 适配 Obsidian 环境
```

## 未来扩展

### 新增平台支持
如需支持新平台（如 VSCode 插件），只需：
1. 创建新的 CSS 变量映射类（如 `.lovpen-vscode-env`）
2. 在平台适配层添加该类
3. 无需修改 Frontend 组件代码

### 示例：VSCode 适配
```css
/* packages/frontend/src/index.css */
.lovpen-vscode-env {
  --background: var(--vscode-editor-background);
  --foreground: var(--vscode-editor-foreground);
  --border: var(--vscode-panel-border);
  /* ... */
}
```

```typescript
// packages/vscode/extension.ts
const webview = vscode.window.createWebviewPanel(...);
webview.webview.html = `
  <div class="lovpen-vscode-env" id="root"></div>
  <script src="${reactLibUri}"></script>
`;
```

## 关键优势

1. **🎨 样式一致性**：所有环境共享同一套设计系统
2. **🔧 易于维护**：样式定义在一个地方（`index.css`）
3. **🚀 平台扩展**：新增平台只需添加 CSS 映射
4. **⚡ 开发体验**：Frontend HMR + Obsidian 实时同步
5. **📦 构建优化**：Frontend 构建为单一 IIFE 包

## 技术栈

- **Frontend**: React 19 + TailwindCSS 4.x + Vite
- **Platform**: Obsidian API + esbuild
- **Design System**: CSS Variables + oklch 颜色空间
- **State Management**: Jotai
- **Build**: Turbo (Monorepo) + pnpm

---

**最后更新**: 2025-11-01
**架构版本**: v2.0 (Frontend-Platform Separation)

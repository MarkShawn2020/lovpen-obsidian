# LovPen 内容组件

直接打开[组件库](https://pen.lovstudio.ai/components)，或点编辑器工具栏上的「组件库」。搜索图片对比、叠图对比、音频对比、视频对比、媒体片段或提示词。选择组件后，可在「交互、公众号、小红书、PDF」之间切换，先试用再插入。公众号里的音视频仍需要单独插入原生播放器。

「查看代码」可复制 Markdown。「插入文档」会把同一段代码放到光标处，有选区时放在选区之后。只想看效果可直接关闭。也可以在 Obsidian 里直接写下面的 Markdown。

在组件库或编辑器中切换到目标平台，浏览器会在本地合成素材。预览下方可下载同一份文件。每组对比只需在目标平台插入一次。PDF 使用静态排版。

| 对比组件 | 公众号 | 小红书 |
| --- | --- | --- |
| 图片对比 | 滑动切换的 GIF | 带说明的竖版 PNG |
| 叠图对比 | 透明度渐变 GIF | 带说明的竖版 PNG |
| 音频对比 | 按顺序串联的 MP3 | 带声音的波形 MP4 |
| 视频对比 | 上下分屏的静音 MP4 | 同一条 MP4 |

内置示例使用 LovPen 托管的公开图片、短视频和试听音。文档中有匹配的本地素材时，可在组件底部逐项选用，插入后保留文档中的原始路径。CLI 从仓库读取内置示例，不下载远程文件。网页合成需浏览器支持相应的解码与编码格式，远程素材需允许跨域读取。

素材放在 Markdown 同目录或子目录中。网页导入稿件后，通过「素材」选择对应文件或文件夹。编辑器中的相对路径以文章为基准。以三个冒号开头的指令和结尾各占一行。每个字段独占一行，可用一对引号包裹文件名。指令采用简化字段语法，不解析通用 YAML。代码围栏里的写法只作为示例显示。

## 图片对比

```markdown
:::compare
before: images/first.jpg
after: images/second.jpg
beforeLabel: 山水
afterLabel: 书页
mode: opacity
:::
```

`opacity` 改变第二张图的透明度。默认的 `slider` 移动分界线。两图宜使用相同画幅。公众号可填写 `gif: images/compare.gif` 指定已制作好的动图。小红书将图片上下拼成 1080 × 1440 PNG。

## 音频对比

```markdown
:::audio-compare
- title: 试剪
  src: media/trial.mp3
  poster: images/trial.jpg
- title: 定稿
  src: media/final.mp3
  poster: images/final.jpg
:::
```

至少两段。交互视图可以分别播放或顺序试听。合成时按文稿顺序衔接各段，公众号只保留一个音频位置。

## 视频对比

```markdown
:::video-compare
- title: 初版
  src: media/first.mp4
  start: 3
  end: 10.5
- title: 定稿
  src: media/final.mp4
  start: 5
  end: 12.5
:::
```

两段静音同步播放和定位，播放到较短的一段结束。备料时按上下顺序合成分屏视频。音频对比和视频对比也可在列表前写 `montage: media/comparison.mp4`，指定已经剪好的对比视频。

## 媒体片段

```markdown
:::media-clip
type: video
title: 结尾的水声
src: media/film.mp4
start: 42.5
end: 49
poster: images/water.jpg
:::
```

`start` 和 `end` 以秒计，允许小数。省略时使用文件起点和终点。普通交互预览使用原文件的时间轴，备料后使用独立切出的文件。音频可以显式填写 `type: audio`。

三类音视频均可在顶层增加 `url`，填写可公开访问的原作链接。PDF 视图将其转为二维码。缺少链接时只展示已有的标题和画面。

## 提示词

```markdown
:::prompt
用一句话描述【城市名】。再写出最能代表【城市名】的声音。
:::
```

同名变量共用一个输入框。也支持 `{{city}}`。交互视图里可复制填好的提示词。导出静态版会保留原始变量供读者替换。

## 本地导出

在 [lovpen-cli](../agent-harness/README.md) 环境中安装带有 ffprobe、libx264、libmp3lame 和 drawtext 的 FFmpeg。中文标签需要系统中文字体。以下命令只读取本地文件，不上传素材。除内置示例外，`--prepare-media` 限定素材位于主稿所在目录及其子目录。

```sh
lovpen-cli --json render article.md -o index.html --format standalone --prepare-media
lovpen-cli --json render article.md -o wechat.html --format wechat --prepare-media
```

每次备料都会在输出文件旁创建独立的 `lovpen-media-*` 目录。分享时将 HTML 和该次生成的目录一起保留。文章中普通 Markdown 图片仍按原相对路径引用。

- **交互**。打开 `index.html`，在同一页切换平台。小红书视图可下载对比卡片和已合成的视频。选择打印并存为 PDF 时使用静态排版。
- **公众号**。`wechat.html` 是内联排版的复制稿，导出会清除网页脚本、按钮和试听工具。视频、音频保留可定位的标题。`media.json` 提供组件顺序、目标渠道、标题、文件路径与 SHA-256。路径相对于输出 HTML。按清单筛选 `target=wechat`，上传已获授权的素材，在对应标题下插入微信原生播放器，再回读草稿核对。平台素材 ID 需由微信生成。
- **仅检查**。`--dry-run` 不生成 HTML 或媒体，不执行转码。CLI 省略 `--prepare-media` 时，离线交互视图直接读取原始文件，平台视图可预览静态双图排版，不生成合成文件。

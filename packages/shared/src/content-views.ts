import qrCode from 'qrcode-generator';
import type {Clip, ContentBlock} from './content-blocks';

const esc = (s: string) => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const image = (src: string, alt: string) => `<img src="${esc(src)}" alt="${esc(alt)}" style="display:block;width:100%;height:auto;margin:0">`;
const caption = (s: string) => `<span style="display:block;font-size:13px;line-height:1.6;margin:6px 0 12px">${esc(s)}</span>`;
const view = (platform: string, body: string) =>
	`<section data-lp-view="${platform}" style="display:${platform === 'web' ? 'block' : 'none'}">${body}</section>`;

function paperLink(link?: string) {
	if (!link) return '';
	const qr = qrCode(0,'M');
	qr.addData(link);
	qr.make();
	return `<a href="${esc(link)}" style="display:inline-flex;align-items:center;gap:10px"><img width="92" height="92" alt="原作二维码" src="${qr.createDataURL(4,16)}">打开原作</a>`;
}

const timing = (c: Clip) => c.start !== undefined || c.end !== undefined
	? ` · ${c.start || 0} – ${c.end ?? '片尾'} 秒` : '';
const wave = (c: Clip) => c.wave
	? `<div class="lp-wave">${image(c.wave,'')}<input type="range" min="0" max="1000" value="0" aria-label="${esc(c.title)} 波形进度"></div>` : '';
const media = (c: Clip, audio: boolean, sync = false) => {
	const tag = audio ? 'audio' : 'video';
	const poster = !audio && c.poster ? ` poster="${esc(c.poster)}"` : '';
	return `<${tag} ${sync ? 'muted' : 'controls'} playsinline preload="metadata" src="${esc(c.src)}"${poster} aria-label="${esc(c.title)}" data-start="${c.start ?? 0}" data-end="${c.end ?? ''}"></${tag}>`;
};

// Prepared exports point at the final file. The editor fills the same slot from local sources.
function composite(format: 'gif'|'png'|'mp3'|'mp4'|'wave', title: string, file?: string) {
	const ext = format === 'wave' ? 'mp4' : format;
	const label = {gif:'对比动图', png:'对比图', mp3:'合并音频', mp4:'分屏视频', wave:'波形视频'}[format];
	const tag = ext === 'mp4' ? 'video' : ext === 'mp3' ? 'audio' : 'img';
	const src = file ? `src="${esc(file)}"` : 'hidden';
	const player = tag === 'img'
		? `<img ${src} alt="${esc(title)}" style="width:100%;height:auto">`
		: `<${tag} ${src} controls playsinline preload="metadata" aria-label="${esc(title)}"></${tag}>`;
	const status = file ? '' : '<span role="status">请用 --prepare-media 合成素材</span>';
	const link = file ? `href="${esc(file)}"` : 'hidden';
	return `<div class="lp-output"${file ? '' : ` data-lp-compose="${format}"`}>${player}` +
		`<div data-lp-review>${status}<a ${link} download="${label}.${ext}">下载${label}</a></div></div>`;
}

export function renderContentBlock(block: ContentBlock): string {
	let web: string, wechat: string, cards: string, paper: string;
	if (block.kind === 'compare') {
		const first = image(block.before,block.beforeLabel);
		const last = image(block.after,block.afterLabel);
		web = `<div class="lp-pair" data-mode="${block.mode}">${first}<div class="lp-top">${last}</div>
			<input type="range" min="0" max="100" value="50" aria-label="对比两张图片"></div>
			<div class="lp-legend"><span>${esc(block.beforeLabel)}</span><span>${esc(block.afterLabel)}</span></div>`;
		const title = block.beforeLabel+' / '+block.afterLabel;
		paper = `<div class="lp-columns"><div>${first}${caption(block.beforeLabel)}</div><div>${last}${caption(block.afterLabel)}</div></div>`;
		wechat = block.staticPreview && !block.gif ? paper : composite('gif',title,block.gif);
		cards = block.staticPreview ? paper : composite('png',title,block.card);
	} else if (block.kind === 'prompt') {
		const text = esc(block.text);
		const keys = Array.from(new Set(block.text.match(/【[^【】\n]{1,40}】|\{\{[^{}\n]{1,40}\}\}/g) || []));
		web = `<div class="lp-actions"><b>Prompt</b><button type="button" data-copy>复制提示词</button></div>` +
			keys.map(k => `<label class="lp-field">${esc(k)}<input data-key="${esc(k)}" placeholder="填写变量"></label>`).join('') +
			`<div data-prompt style="white-space:pre-wrap">${text}</div>`;
		wechat = cards = paper = `<blockquote style="white-space:normal">${text.replace(/\n/g,'<br>')}</blockquote>`;
	} else {
		const sync = block.kind === 'video-compare';
		const playlist = block.kind === 'audio-compare';
		const {items, audio} = block;
		web = items.map(c => `<div class="lp-track">${caption(c.title + timing(c))}${wave(c)}${media(c,audio,sync)}</div>`).join('');
		if (sync) web += `<div class="lp-actions"><button type="button" data-sync>同步播放</button><input type="range" min="0" max="1000" value="0" aria-label="同步进度"><output>0.0 s</output></div>`;
		if (playlist) web += '<button type="button" data-chain>顺序试听</button>';
		web += '<span role="status" class="lp-status"></span>';
		const stills = items.map(c => '<div>' + (c.poster ? image(c.poster,c.title) : '') + caption(c.title + timing(c)) + '</div>').join('');
		paper = `<div class="lp-stills">${stills}</div>` + paperLink(block.url);
		if (sync || playlist) {
			const title = items.map(c => c.title + timing(c)).join(' / ');
			const combined = sync ? composite('mp4',title,block.montage) : composite('mp3',title,block.combinedAudio);
			wechat = `<section data-lp-media="${audio?'audio':'video'}"><p>${esc(title)}</p>` +
				`<div data-lp-review>${combined}<small>导出后在微信插入一个原生${audio?'音频':'视频'}播放器</small></div></section>`;
			cards = (sync ? combined : composite('wave',title,block.montage)) + caption(title);
		} else {
			const clip = items[0];
			const movie = block.montage || (!audio ? clip.src : '');
			cards = block.montage ? media({title:clip.title, src:block.montage}, false) : media(clip,audio);
			cards += caption(clip.title + timing(clip));
			if (movie && !clip.start && !clip.end) cards += `<a href="${esc(movie)}" download>下载视频</a>`;
			wechat = `<section data-lp-media="${audio?'audio':'video'}"><p>${esc(clip.title + timing(clip))}</p>` +
				`<div data-lp-review>${media(clip,audio)}<small>导出后在微信插入原生${audio?'音频':'视频'}</small></div></section>`;
		}
	}
	return `<section data-lp-block="${block.kind}" style="margin:1.5em 0">${view('web',web)}${view('wechat',wechat)}${view('xiaohongshu',cards)}${view('pdf',paper)}</section>\n`;
}

export const blockToolbar = `<nav class="lp-platform" aria-label="组件预览">
	<button type="button" data-platform="web" aria-pressed="true">交互</button>
	<button type="button" data-platform="wechat" aria-pressed="false">公众号</button>
	<button type="button" data-platform="xiaohongshu" aria-pressed="false">小红书</button>
	<button type="button" data-platform="pdf" aria-pressed="false">PDF</button>
</nav>`;

export const contentBlockCSS = `
.lp-platform{display:flex;align-items:center;gap:3px;justify-content:center;padding:6px;margin:0 auto;max-width:100%;background:#f3f2ee;border-radius:12px;width:max-content;color:#403d36;box-sizing:border-box}
.lp-platform button,[data-lp-block] button{appearance:none;cursor:pointer;font:500 14px/1.5 system-ui;color:inherit;padding:6px 13px;border:none;border-radius:7px;background:transparent}
.lp-platform button[aria-pressed=true]{background:white;box-shadow:0 1px 4px #0002}
[data-lp-block]{--ink:#8b412e;color:inherit;break-inside:avoid;overflow-wrap:anywhere}
[data-lp-block] img{border-radius:0!important;max-width:100%!important;box-shadow:none!important;mix-blend-mode:normal!important;padding:0!important}
[data-lp-block] video,[data-lp-block] audio{display:block;width:100%;max-width:100%;margin:0;border-radius:6px}
[data-lp-block] video{background:#161616}
[data-lp-block] button{background:var(--ink);color:white;white-space:nowrap}
[data-lp-block] .lp-track{margin:.8em 0}
[data-lp-block] .lp-actions,[data-lp-block] .lp-legend,[data-lp-block] .lp-field{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:12px 0;font-size:14px}
[data-lp-block] input{min-width:0;flex:1;accent-color:var(--ink)}
[data-lp-block] output{font-size:13px;white-space:nowrap;font-variant-numeric:tabular-nums}
.lp-field input{border:1px solid #c7c3bd;border-radius:6px;padding:6px 10px;font:inherit;color:inherit;background:transparent;width:0}
.lp-output > [hidden],.lp-output a[hidden]{display:none!important}
.lp-output > [data-lp-review]{font:13px/1.5 system-ui;margin-top:8px}
.lp-output [role=status]{display:block;color:#72695d}
.lp-output [role=status]:empty{display:none}
.lp-output a{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
.lp-output img{display:block;width:100%;height:auto;margin:auto}
[data-lp-block] .lp-output video{width:auto;margin-inline:auto;max-height:65vh;object-fit:contain}
.lp-status{display:block;color:#a33822;font-size:14px}
[data-lp-block=prompt] [data-lp-view=web]{background:#9575430b;padding:4px 18px 18px;border-left:3px solid #b39a73}
[data-lp-block] .lp-pair{position:relative;isolation:isolate;--amt:50%}
.lp-pair .lp-top{position:absolute;inset:0;opacity:var(--amt)}
[data-lp-block] .lp-top img{height:100%!important;object-fit:contain}
.lp-pair[data-mode=slider] .lp-top{opacity:1;clip-path:inset(0 0 0 var(--amt))}
.lp-pair[data-mode=slider]:after{content:"";position:absolute;top:0;bottom:0;left:var(--amt);border-left:2px solid white;box-shadow:0 0 6px #0005;pointer-events:none}
[data-lp-block] .lp-pair input{display:block;position:absolute;bottom:0;width:100%;margin:0;transform:translateY(calc(100% + 6px));cursor:ew-resize}
[data-lp-block] .lp-legend{margin-top:30px}
.lp-columns{display:grid;grid-template-columns:1fr 1fr;gap:10px}
[data-lp-view=xiaohongshu]{background:#fbf7ef;color:#332619;padding:1em;border-radius:8px}
[data-lp-block] .lp-wave{position:relative;margin:8px 0 2px;background:#b7a38410;border-radius:6px;overflow:hidden}
[data-lp-block] .lp-wave input{position:absolute;width:100%;height:100%;margin:0;inset:0;opacity:0;cursor:ew-resize}
[data-lp-block] .lp-wave:focus-within{outline:2px solid var(--ink)}
[data-lp-block] .lp-wave:after{content:"";position:absolute;inset:0 auto 0 0;width:var(--played,0%);border-right:2px solid var(--ink);background:#a6622e25;pointer-events:none}
[data-lp-block] .lp-track{break-inside:avoid}
[data-lp-block=video-compare] .lp-track video{max-height:38vh}
[data-lp-block] small{font:13px/2 system-ui;color:#72695d}
[data-lp-view=pdf] .lp-stills{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr));gap:12px}
[data-lp-view=pdf] .lp-stills>div{break-inside:avoid}
[data-lp-view=pdf] .lp-stills img{max-height:280px;object-fit:contain}
@media print{h1,h2,h3{break-after:avoid}p{orphans:3;widows:3}
[data-lp-block]{margin:12px 0!important}
[data-lp-view=pdf] .lp-stills img{max-height:200px}
[data-lp-view=pdf] .lp-stills{grid-template-columns:repeat(auto-fit,minmax(175px,1fr))}
[data-lp-view=pdf] a img{width:65px;height:65px}
.lp-platform,[data-lp-view]{display:none!important}[data-lp-view=pdf]{display:block!important}}
`;

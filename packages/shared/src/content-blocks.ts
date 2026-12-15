import type {MarkedExtension} from 'marked';
import {renderContentBlock} from './content-views';

export type Clip = {
	title: string;
	src: string;
	poster?: string;
	wave?: string;
	start?: number;
	end?: number;
};
export type ContentBlock =
	| {kind: 'prompt'; text: string}
	| {kind: 'compare'; mode: 'opacity' | 'slider'; before: string; after: string; beforeLabel: string; afterLabel: string; gif?: string; card?: string; staticPreview?: boolean}
	| {kind: 'audio-compare' | 'video-compare' | 'media-clip'; items: Clip[]; url?: string; montage?: string; combinedAudio?: string; audio: boolean};

const directive = /^ {0,3}:::(compare|audio-compare|video-compare|media-clip|prompt)[ \t]*\n([\s\S]*?)^ {0,3}:::[ \t]*(?:\n|$)/m;
const assetKeys = ['before', 'after', 'gif', 'src', 'poster', 'montage'];

function source(value: string, field: string) {
	if (!value || /[\u0000-\u001f\\]/.test(value) || /^\/\//.test(value) ||
		(/^[a-z][a-z\d+.-]*:/i.test(value) && !/^(https?:\/\/|blob:|app:|asset:|data:(image\/(png|gif|jpeg|webp)|audio\/[\w-]+|video\/[\w-]+);base64,)/i.test(value))) {
		throw new Error(`请检查 ${field} 的文件路径或网址`);
	}
	return value;
}

function timestamp(s?: string) {
	if (s === undefined) return;
	if (!/^\d+(\.\d+)?$/.test(s) || !Number.isFinite(Number(s))) throw new Error('时间请填写非负秒数');
	return Number(s);
}

// A deliberately small line grammar. Prompt bodies are literal, including Markdown syntax.
export function parseBlock(kind: ContentBlock['kind'], body: string, resolve = (path: string) => path): ContentBlock {
	if (kind === 'prompt') {
		if (!body.trim()) throw new Error('请填写提示词');
		return {kind, text: body.replace(/\n$/, '')};
	}
	const fields: Record<string, string> = Object.create(null);
	const rows: Record<string, string>[] = [];
	const list = kind === 'audio-compare' || kind === 'video-compare';
	const trackKeys = ['title', 'src', 'poster', 'start', 'end'];
	const rootKeys = kind === 'compare' ? ['mode', 'before', 'after', 'beforeLabel', 'afterLabel', 'gif']
		: list ? ['url', 'montage', 'items'] : ['url', 'type', ...trackKeys];
	for (const line of body.split('\n')) {
		if (!line.trim()) continue;
		const match = line.match(/^\s*(-\s+)?([a-zA-Z]+):[ \t]*(.*?)\s*$/);
		if (!match || (match[1] && !list)) throw new Error('请按「字段: 内容」逐行填写');
		const [, bullet, key, raw] = match;
		if (bullet) rows.push(Object.create(null));
		const row = rows[rows.length - 1] || fields;
		if (!(row === fields ? rootKeys : trackKeys).includes(key)) throw new Error(`不支持字段 ${key}`);
		if (key in row) throw new Error(`重复字段 ${key}`);
		const value = raw.replace(/^(['"])(.*)\1$/, '$2');
		if (key === 'items' && value) throw new Error('items 下的素材请逐行列出');
		row[key] = assetKeys.includes(key) ? source(resolve(source(value, key)), key) : value;
	}
	if (kind === 'compare') {
		const mode = fields.mode || 'slider';
		if (mode !== 'slider' && mode !== 'opacity') throw new Error('mode 请选择 slider 或 opacity');
		return {kind, mode, before: source(fields.before, 'before'), after: source(fields.after, 'after'),
			beforeLabel: fields.beforeLabel || '之前', afterLabel: fields.afterLabel || '之后', gif: fields.gif};
	}
	if (list && (rows.length < 2 || (kind === 'video-compare' && rows.length !== 2))) {
		throw new Error(kind === 'video-compare' ? '请填写两段视频' : '请填写至少两段音频');
	}
	if (fields.type && !['audio', 'video'].includes(fields.type)) throw new Error('type 请选择 audio 或 video');
	if (fields.url) {
		let link: URL;
		try { link = new URL(fields.url); } catch { throw new Error('url 请填写公开的 HTTP(S) 链接'); }
		if (!['https:', 'http:'].includes(link.protocol) || link.username || link.password || link.href.length > 1200) {
			throw new Error('url 需要有效、不含凭据的公开 HTTP(S) 链接');
		}
		fields.url = link.href;
	}
	const items = (list ? rows : [fields]).map((item, i) => {
		const start = timestamp(item.start);
		const end = timestamp(item.end);
		if (end !== undefined && end <= (start ?? 0)) throw new Error('结束时间应晚于开始时间');
		return {src: source(item.src, 'src'), title: item.title || `片段 ${i+1}`, start, end, poster: item.poster};
	});
	const audio = kind === 'audio-compare' || (kind === 'media-clip' &&
		(fields.type ? fields.type === 'audio' : /\.(mp3|wav|m4a|aac|ogg)([?#]|$)/i.test(fields.src)));
	return {kind, items, url: fields.url, montage: fields.montage, audio};
}

export const contentBlockExtension = (resolve?: (path: string) => string): MarkedExtension => ({
	extensions: [{
		name: 'lovpenBlock',
		level: 'block',
		start(src) { return src.match(/\n {0,3}:::(?:compare|audio-compare|video-compare|media-clip|prompt)[ \t]*\n/)?.index; },
		tokenizer(src) {
			if (!/^ {0,3}:::/.test(src)) return;
			const match = directive.exec(src);
			if (!match || match.index !== 0) return;
			const [raw, kind, body] = match;
			try {
				return {type: 'lovpenBlock', raw, block: parseBlock(kind as ContentBlock['kind'], body, resolve)};
			} catch (error) {
				return {type: 'lovpenBlock', raw, issue: (error as Error).message};
			}
		},
		renderer(token) {
			if (token.issue) return `<p role="alert" data-lp-error="true">LovPen · ${String(token.issue).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`;
			return renderContentBlock(token.block);
		}
	}]
});

// Only rewrite path fields inside directives, never in code fences or literal prompt text.
export function mapBlockPaths(markdown: string, convert: (path: string) => string): string {
	let fence = '';
	let scope = '';
	return markdown.replace(/^[^\r\n]+/gm, line => {
		const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
		if (fence) {
			if (marker?.[0] === fence[0] && marker.length >= fence.length) fence = '';
		} else if (scope) {
			if (/^ {0,3}:::\s*$/.test(line)) scope = '';
			else if (scope !== 'prompt') return line.replace(/^(\s*(?:-\s+)?([a-zA-Z]+):\s*)(['"]?)(.+?)\3(\s*)$/,
				(full, prefix, key, quote, path, space) => assetKeys.includes(key) ? prefix + quote + convert(path) + quote + space : full);
		} else if (marker) fence = marker;
		else scope = line.match(/^ {0,3}:::(compare|audio-compare|video-compare|media-clip|prompt)\s*$/)?.[1] || '';
		return line;
	});
}

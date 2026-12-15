import {parseBlock, type ContentBlock} from '@lovpen/shared';
import {AudioLines, Film, GalleryHorizontalEnd, Layers2, PanelsLeftRight, TextCursorInput, type LucideIcon} from 'lucide-react';

type BlockSample = {
	name: string;
	icon: LucideIcon;
	group: '图片' | '音视频' | '文本';
	description: string;
	kind: ContentBlock['kind'];
	body: (sources: string[]) => string;
};

const sampleRoot = '/component-samples/';
const audioPath = /\.(?:mp3|wav|m4a|ogg|aac)$/i;
const sample = (file: string) => 'https://pen.lovstudio.ai' + sampleRoot + file;
const label = (src: string, title: string) => src?.split('/').pop()?.replace(/\.[^.]+$/, '') || title;

const pictures = ([first, second]: string[]) =>
	`before: ${first || sample('dawn.webp')}
after: ${second || sample('dusk.webp')}
beforeLabel: ${label(first, '清晨')}
afterLabel: ${label(second, '黄昏')}`;

const film = (src: string, stem: 'dawn' | 'dusk', indent = '') =>
	src ? `src: ${src}` : `src: ${sample(stem+'.mp4')}\n${indent}poster: ${sample(stem+'.webp')}`;

export const blockCatalog: BlockSample[] = [
	{
		name: '图片对比', icon: PanelsLeftRight, group: '图片', kind: 'compare',
		description: '拖动分界线对比。公众号用滑动动图，小红书用竖版拼图。',
		body: sources => 'mode: slider\n' + pictures(sources)
	},
	{
		name: '叠图对比', icon: Layers2, group: '图片', kind: 'compare',
		description: '调节透明度对比。公众号用渐变动图，小红书用竖版拼图。',
		body: sources => 'mode: opacity\n' + pictures(sources)
	},
	{
		name: '音频对比', icon: AudioLines, group: '音视频', kind: 'audio-compare',
		description: '分段试听。公众号合成一段音频，小红书合成一条波形视频。',
		body: ([first, second]) => `- title: ${label(first, '纯音')}
  src: ${first || sample('pure.mp3')}
- title: ${label(second, '加入泛音')}
  src: ${second || sample('harmonics.mp3')}`
	},
	{
		name: '视频对比', icon: GalleryHorizontalEnd, group: '音视频', kind: 'video-compare',
		description: '两段画面静音同步播放。公众号和小红书共用一条上下分屏视频。',
		body: ([first, second]) => `- title: ${label(first, '清晨')}
  ${film(first, 'dawn', '  ')}
- title: ${label(second, '黄昏')}
  ${film(second, 'dusk', '  ')}`
	},
	{
		name: '媒体片段', icon: Film, group: '音视频', kind: 'media-clip',
		description: '只播放指定时间段。在 Markdown 中修改起止秒数。',
		body: ([src]) => `type: ${src && audioPath.test(src) ? 'audio' : 'video'}
title: ${label(src, '小船经过湖心')}
${film(src, 'dusk')}
start: ${src ? 0 : 1}
end: 4`
	},
	{
		name: '提示词', icon: TextCursorInput, group: '文本', kind: 'prompt',
		description: '填写变量后即可复制。静态排版会保留原始变量。',
		body: () => '请为【城市】写一段清晨的开场白。用一句话描写【城市】最有辨识度的声音。'
	}
];

const mediaPattern = {
	compare: /\.(?:png|jpe?g|gif|webp|avif)$/i,
	'audio-compare': audioPath,
	'video-compare': /\.(?:mp4|webm|mov|m4v)$/i,
	'media-clip': /\.(?:mp3|wav|m4a|ogg|aac|mp4|webm|mov|m4v)$/i
};

export function availableSources(kind: ContentBlock['kind'], sources: string[]) {
	if (kind === 'prompt') return [];
	return sources.filter(s => s === s.trim() && !/[\x00-\x1f'"\\]/.test(s)
		&& !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(s) && mediaPattern[kind].test(s));
}

export function makeSample(item: BlockSample, chosen: string[], urls: Map<string, string>) {
	const body = item.body(chosen);
	// Markdown keeps portable sample links or the document's paths, never a tab's blob URLs.
	const snippet = `:::${item.kind}\n${body}\n:::`;
	const block = parseBlock(item.kind, body, src =>
		src.startsWith(sample('')) ? new URL(src).pathname : urls.get(src) || src);
	return {snippet, block};
}

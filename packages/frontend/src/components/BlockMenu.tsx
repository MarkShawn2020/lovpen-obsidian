import React from 'react';

const snippets = {
	'图片对比': ':::compare\nmode: slider\nbefore: before.jpg\nafter: after.jpg\nbeforeLabel: 调整前\nafterLabel: 调整后\n:::',
	'叠图对比': ':::compare\nmode: opacity\nbefore: first.jpg\nafter: second.jpg\n:::',
	'音频对比': ':::audio-compare\n- title: 第一段\n  src: first.mp3\n- title: 第二段\n  src: second.mp3\n:::',
	'视频对比': ':::video-compare\n- title: 第一版\n  src: first.mp4\n- title: 第二版\n  src: second.mp4\n:::',
	'媒体片段': ':::media-clip\ntitle: 精选片段\nsrc: movie.mp4\nstart: 0\nend: 5\n:::',
	'提示词': ':::prompt\n请做一段介绍【城市名】的横版短片。\n:::'
};

export function BlockMenu({onInsert}: {onInsert: (snippet: string) => void}) {
	return (
		<select aria-label="插入内容组件" className="h-8 rounded-md border border-[#D8D2C4] bg-white px-2 text-xs text-[#5F594F]"
			value="" onChange={event => onInsert(event.target.value)}>
			<option value="" disabled>插入组件</option>
			{Object.entries(snippets).map(([title, body]) => <option key={title} value={body}>{title}</option>)}
		</select>
	);
}

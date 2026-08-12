const MARKDOWN_IMAGE_ATTRIBUTES = /(!\[[^\]\r\n]*\]\((?:\\.|[^\\)\r\n])*\))[ \t]*\{[^{}\r\n]*\}/g;
const FENCE_START = /^\s{0,3}(`{3,}|~{3,})/;

const isLineBreak = (segment: string): boolean => segment === '\n' || segment === '\r\n';

/**
 * 移除标准 Markdown 图片后附带的尺寸属性，避免属性文本进入最终正文。
 * 代码围栏中的示例保持原样。
 */
export const stripMarkdownImageAttributes = (markdown: string): string => {
	let fenceMarker: string | null = null;

	return markdown.split(/(\r?\n)/).map((segment) => {
		if (isLineBreak(segment)) return segment;

		const fence = segment.match(FENCE_START)?.[1];
		if (fenceMarker) {
			if (fence && fence[0] === fenceMarker[0] && fence.length >= fenceMarker.length) {
				fenceMarker = null;
			}
			return segment;
		}

		if (fence) {
			fenceMarker = fence;
			return segment;
		}

		return segment.replace(MARKDOWN_IMAGE_ATTRIBUTES, '$1');
	}).join('');
};

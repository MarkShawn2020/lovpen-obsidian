import {contentBlockExtension, type ContentBlock} from '@lovpen/shared';
export {blockToolbar, contentBlockCSS} from '@lovpen/shared';
import Handlebars from 'handlebars';
import {Renderer, marked} from 'marked';
import hljs from 'highlight.js';
import themesData from '../../../assets/themes.json';
import highlightsData from '../../../assets/highlights.json';
import templateKitsData from '../../../assets/template-kits.json';
import InlineCSS from '../../../obsidian/inline-css';
import {LOVPEN_FINAL_RENDER_CSS, applyPreviewRenderPlugins, stripMarkdownImageAttributes} from '@lovpen/shared';
import type {Template} from '@lovpen/shared';
import type {ArticleInfoData, PersonalInfo, ViteReactSettings} from '../types';

const themeCssModules = import.meta.glob('../../../assets/themes/*.css', {
	eager: true,
	query: '?raw',
	import: 'default'
}) as Record<string, string>;

const highlightCssModules = import.meta.glob('../../../assets/highlights/*.css', {
	eager: true,
	query: '?raw',
	import: 'default'
}) as Record<string, string>;

const templateModules = import.meta.glob('../../../assets/templates/*.html', {
	eager: true,
	query: '?raw',
	import: 'default'
}) as Record<string, string>;

const FRONT_MATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

export const STANDALONE_SAMPLE_MARKDOWN = `---
title: 基础排版示例
author: Lovpen
tags: [Markdown, Web, Lovpen]
---

# 基础排版示例

这是独立网页模式。左侧编辑 Markdown，右侧实时生成适合分发的排版预览。

## 代码示例

\`\`\`ts
const message = 'Hello, Lovpen';
console.log(message);
\`\`\`

## 表格示例

| 平台 | 用途 |
| --- | --- |
| 微信公众号 | 富文本复制 |
| 知乎 | HTML 复制 |
| 小红书 | 图片导出 |
`;

const fileStem = (path: string): string => {
	const fileName = path.split('/').pop() || '';
	return fileName.replace(/\.(css|html)$/, '');
};

const cssByStem = (modules: Record<string, string>): Record<string, string> =>
	Object.fromEntries(Object.entries(modules).map(([path, css]) => [fileStem(path), css]));

const themeCssByStem = cssByStem(themeCssModules);
const highlightCssByStem = cssByStem(highlightCssModules);
const templateByStem = cssByStem(templateModules);

const escapeHtml = (text: string): string =>
	text.replace(/[&<>"']/g, (char) => ({
		'&': '&amp;',
		'<': '&lt;',
		'>': '&gt;',
		'"': '&quot;',
		"'": '&#039;'
	}[char] || char));

const normalizeLanguage = (language?: string): string => {
	const value = (language || '').trim().split(/\s+/)[0];
	return value || 'plaintext';
};

marked.use(contentBlockExtension());

export function listContentBlocks(markdown: string): ContentBlock[] {
	const blocks: ContentBlock[] = [];
	const {body} = parseFrontMatter(markdown);
	marked.walkTokens(marked.lexer(stripMarkdownImageAttributes(body)), token => {
		if (token.type !== 'lovpenBlock') return;
		if (token.issue) throw new Error(token.issue);
		blocks.push(token.block);
	});
	return blocks;
}

const renderer = new Renderer();

renderer.heading = (text: string, level: number) =>
	`<h${level}><span class="prefix"></span><span class="content">${text}</span><span class="suffix"></span></h${level}>`;

renderer.code = (code: string, language?: string) => {
	const lang = normalizeLanguage(language);
	const highlighted = hljs.getLanguage(lang)
		? hljs.highlight(code, {language: lang}).value
		: escapeHtml(code);

	return `<pre><code class="hljs language-${lang}">${highlighted}</code></pre>`;
};

renderer.link = (href: string, title: string | null | undefined, text: string) => {
	const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
	return `<a href="${escapeHtml(href)}"${titleAttr} target="_blank" rel="noopener noreferrer">${text}</a>`;
};

renderer.image = (href: string, title: string | null | undefined, text: string) => {
	const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
	const altAttr = text ? ` alt="${escapeHtml(text)}"` : '';
	return `<img src="${escapeHtml(href)}"${altAttr}${titleAttr} loading="lazy">`;
};

Handlebars.registerHelper('isFirst', function (this: any, options: any) {
	return options.data.first ? options.fn(this) : options.inverse(this);
});

Handlebars.registerHelper('isLast', function (this: any, options: any) {
	return options.data.last ? options.fn(this) : options.inverse(this);
});

Handlebars.registerHelper('or', (...args) => args.slice(0, -1).some(Boolean));

Handlebars.registerHelper('markdown', (content: unknown) => {
	if (!content || typeof content !== 'string') return '';
	const html = marked.parse(stripMarkdownImageAttributes(content), {
		async: false,
		breaks: true,
		gfm: true,
		renderer
	}) as string;
	return new Handlebars.SafeString(html);
});

interface ParsedMarkdown {
	body: string;
	meta: Record<string, string | string[]>;
}

const parseFrontMatter = (markdown: string): ParsedMarkdown => {
	const match = markdown.match(FRONT_MATTER_REGEX);
	if (!match) {
		return {body: markdown, meta: {}};
	}

	const meta: Record<string, string | string[]> = {};
	for (const line of match[1].split(/\r?\n/)) {
		const separatorIndex = line.indexOf(':');
		if (separatorIndex === -1) continue;

		const key = line.slice(0, separatorIndex).trim();
		const rawValue = line.slice(separatorIndex + 1).trim();
		if (!key) continue;

		if (rawValue.startsWith('[') && rawValue.endsWith(']')) {
			meta[key] = rawValue
				.slice(1, -1)
				.split(',')
				.map((item) => item.trim().replace(/^["']|["']$/g, ''))
				.filter(Boolean);
		} else {
			meta[key] = rawValue.replace(/^["']|["']$/g, '');
		}
	}

	return {body: markdown.replace(FRONT_MATTER_REGEX, ''), meta};
};

const findFirstHeading = (markdown: string): string => {
	const match = markdown.match(/^#\s+(.+)$/m);
	return match?.[1]?.trim() || '';
};

const applyStandaloneArticleTransforms = (html: string, settings: ViteReactSettings): string => {
	return applyPreviewRenderPlugins(html, settings);
};

const resolveThemeName = (themeName: string): string => {
	const theme = (themesData as Array<{name: string; className: string}>).find(
		(item) => item.className === themeName || item.name === themeName
	);
	return theme?.className || themeName;
};

const resolveHighlightName = (highlightName: string): string => {
	if (highlightName === '默认') return 'default';
	const highlight = (highlightsData as Array<{name: string}>).find((item) => item.name === highlightName);
	return highlight?.name || highlightName;
};

const getTemplateContent = (templateName: string): string => {
	const cleanName = templateName.replace(/\.html$/, '');
	return templateByStem[cleanName] || '';
};

export const getStandaloneTemplateNames = (): string[] =>
	Object.keys(templateByStem).sort((a, b) => a.localeCompare(b));

export const getBuiltInTemplateKits = (): Template[] =>
	(templateKitsData as {templates: Template[]}).templates;

export const composeStandaloneCSS = (settings: ViteReactSettings): string => {
	const themeName = resolveThemeName(settings.defaultStyle);
	const highlightName = resolveHighlightName(settings.defaultHighlight);
	const themeCss = themeCssByStem[themeName] || '';
	const highlightCss = highlightCssByStem[highlightName] || '';
	const themeColorCss = settings.enableThemeColor ? `
:root {
  --primary-color: ${settings.themeColor || '#5B7083'};
  --theme-color-light: ${settings.themeColor || '#5B7083'}aa;
}
` : '';

	const useTemplateCss = settings.useTemplate && settings.defaultTemplate && getTemplateContent(settings.defaultTemplate);

	return `${themeColorCss}

${InlineCSS}

${highlightCss}

${useTemplateCss ? '' : themeCss}

${LOVPEN_FINAL_RENDER_CSS}`;
};

export const renderStandaloneArticle = (
	markdown: string,
	settings: ViteReactSettings,
	articleInfo: ArticleInfoData,
	personalInfo: PersonalInfo,
	prepared?: ContentBlock[]
): string => {
	let index = 0;
	const {body, meta} = parseFrontMatter(markdown);
	const rendered = marked.parse(stripMarkdownImageAttributes(body), {
		walkTokens(token) {
			if (token.type !== 'lovpenBlock' || !prepared) return;
			if (token.issue || prepared[index]?.kind !== token.block.kind) throw new Error('组件与媒体顺序不一致');
			token.block = prepared[index++];
		},
		async: false,
		breaks: true,
		gfm: true,
		renderer
	}) as string;

	let html = `<section class="lovpen" id="article-section">${rendered}</section>`;

	if (!settings.useTemplate || !settings.defaultTemplate) {
		return applyStandaloneArticleTransforms(html, settings);
	}

	const template = getTemplateContent(settings.defaultTemplate);
	if (!template) {
		return applyStandaloneArticleTransforms(html, settings);
	}

	const articleTitle = articleInfo.articleTitle || String(meta.articleTitle || meta.title || findFirstHeading(body));
	const articleSubtitle = articleInfo.articleSubtitle || String(meta.articleSubtitle || meta.subtitle || '');
	const tags = articleInfo.tags?.length
		? articleInfo.tags
		: Array.isArray(meta.tags)
			? meta.tags
			: typeof meta.tags === 'string'
				? meta.tags.split(',').map((tag) => tag.trim()).filter(Boolean)
				: [];

	const avatarConfig = articleInfo.authorAvatar || personalInfo.avatar;
	const avatarUrl = avatarConfig?.type === 'uploaded' && avatarConfig.data ? avatarConfig.data : '';

	const data = {
		...meta,
		title: articleTitle,
		subtitle: articleSubtitle,
		articleTitle,
		articleSubtitle,
		author: articleInfo.author || String(meta.author || personalInfo.name || ''),
		publishDate: articleInfo.publishDate || String(meta.publishDate || ''),
		episodeNum: articleInfo.episodeNum || String(meta.episodeNum || ''),
		seriesName: articleInfo.seriesName || String(meta.seriesName || ''),
		tags,
		summary: articleInfo.summary || String(meta.summary || ''),
		recommendation: articleInfo.recommendation || String(meta.recommendation || ''),
		personalInfo: {
			name: personalInfo.name || '',
			avatar: avatarUrl,
			bio: personalInfo.bio || '',
			email: personalInfo.email || '',
			website: personalInfo.website || ''
		},
		content: html
	};

	html = Handlebars.compile(template, {noEscape: true})(data, {data: {root: data}});
	return applyStandaloneArticleTransforms(html, settings);
};

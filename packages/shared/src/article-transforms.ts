interface TocHeading {
	element: HTMLHeadingElement;
	level: number;
	text: string;
}

export type TocRenderMode = 'text' | 'link';
export type TocMarkerStyle = 'bullet' | 'number';
export type PreviewRenderPluginId =
	'code-block-scale' |
	'cover' |
	'image-manager' |
	'hide-first-heading' |
	'toc' |
	'link-footnotes';

export interface GeneratedTocOptions {
	renderMode?: TocRenderMode;
	markerStyle?: TocMarkerStyle;
	minLevel?: number;
	maxLevel?: number;
	title?: string;
}

export interface LinkFootnotesOptions {
	skipInternalAnchors?: boolean;
}

export interface ImageManagementOptions {
	enableCaption?: boolean;
}

export interface PreviewRenderPluginSetting {
	id: PreviewRenderPluginId;
	enabled: boolean;
	order: number;
}

export interface PreviewRenderPluginSettings {
	previewRenderPlugins?: PreviewRenderPluginSetting[];
	scaleCodeBlockInImage?: boolean;
	showCoverInArticle?: boolean;
	hideFirstHeading?: boolean;
	enableToc?: boolean;
	enableLinkFootnotes?: boolean;
	enableImageCaption?: boolean;
	coverImageUrl?: string;
	tocRenderMode?: TocRenderMode;
	tocMarkerStyle?: TocMarkerStyle;
	tocMinLevel?: number;
	tocMaxLevel?: number;
	tocTitle?: string;
	linkFootnotesSkipInternalAnchors?: boolean;
}

export const DEFAULT_PREVIEW_RENDER_PLUGINS: PreviewRenderPluginSetting[] = [
	{id: 'code-block-scale', enabled: true, order: 0},
	{id: 'cover', enabled: true, order: 1},
	{id: 'image-manager', enabled: true, order: 2},
	{id: 'hide-first-heading', enabled: false, order: 3},
	{id: 'toc', enabled: false, order: 4},
	{id: 'link-footnotes', enabled: true, order: 5},
];

const previewRenderPluginIds = new Set<PreviewRenderPluginId>(
	DEFAULT_PREVIEW_RENDER_PLUGINS.map((plugin) => plugin.id)
);

const normalizeHeadingLevel = (level: number | undefined, defaultLevel: number): number => {
	if (!Number.isFinite(level)) return defaultLevel;
	return Math.min(6, Math.max(1, Math.round(level as number)));
};

const normalizeTocOptions = (options: GeneratedTocOptions = {}) => {
	const minLevel = normalizeHeadingLevel(options.minLevel, 2);
	const maxLevel = normalizeHeadingLevel(options.maxLevel, 4);
	return {
		renderMode: options.renderMode === 'text' ? 'text' : 'link',
		markerStyle: options.markerStyle === 'number' ? 'number' : 'bullet',
		minLevel: Math.min(minLevel, maxLevel),
		maxLevel: Math.max(minLevel, maxLevel),
		title: typeof options.title === 'string' && options.title.trim()
			? options.title.trim()
			: '目录'
	};
};

const normalizeLinkFootnotesOptions = (options: LinkFootnotesOptions = {}) => ({
	skipInternalAnchors: options.skipInternalAnchors !== false
});

const normalizeImageManagementOptions = (options: ImageManagementOptions = {}) => ({
	enableCaption: options.enableCaption !== false
});

const getHeadingSelector = (minLevel: number, maxLevel: number): string =>
	Array.from({length: maxLevel - minLevel + 1}, (_, index) => `h${minLevel + index}`).join(', ');

const getLegacyPluginEnabled = (
	id: PreviewRenderPluginId,
	settings?: PreviewRenderPluginSettings
): boolean | undefined => {
	if (!settings) return undefined;

	if (id === 'code-block-scale') return settings.scaleCodeBlockInImage;
	if (id === 'cover') return settings.showCoverInArticle;
	if (id === 'hide-first-heading') return settings.hideFirstHeading;
	if (id === 'toc') return settings.enableToc;
	if (id === 'link-footnotes') return settings.enableLinkFootnotes;
	return undefined;
};

export const normalizePreviewRenderPlugins = (
	plugins?: PreviewRenderPluginSetting[],
	settings?: PreviewRenderPluginSettings
): PreviewRenderPluginSetting[] => {
	const pluginById = new Map<PreviewRenderPluginId, PreviewRenderPluginSetting>();

	if (Array.isArray(plugins)) {
		plugins.forEach((plugin) => {
			if (previewRenderPluginIds.has(plugin.id)) {
				pluginById.set(plugin.id, plugin);
			}
		});
	}

	return DEFAULT_PREVIEW_RENDER_PLUGINS.map((defaultPlugin) => {
		const plugin = pluginById.get(defaultPlugin.id);
		const legacyEnabled = getLegacyPluginEnabled(defaultPlugin.id, settings);

		return {
			id: defaultPlugin.id,
			enabled: typeof plugin?.enabled === 'boolean'
				? plugin.enabled
				: typeof legacyEnabled === 'boolean'
					? legacyEnabled
					: defaultPlugin.enabled,
			order: Number.isFinite(plugin?.order) ? plugin!.order : defaultPlugin.order
		};
	}).sort((a, b) => a.order - b.order);
};

export const isPreviewRenderPluginEnabled = (
	settings: PreviewRenderPluginSettings,
	id: PreviewRenderPluginId
): boolean => normalizePreviewRenderPlugins(settings.previewRenderPlugins, settings)
	.find((plugin) => plugin.id === id)?.enabled ?? false;

const isFootnoteLink = (link: HTMLAnchorElement): boolean => {
	const href = link.getAttribute('href') || '';
	return href.startsWith('#fn-') ||
		href.startsWith('#fnref-') ||
		link.parentElement?.tagName === 'SUP' ||
		link.classList.contains('footnote-ref') ||
		link.classList.contains('footnote-backref');
};

const isInFootnoteSection = (link: HTMLAnchorElement): boolean =>
	Boolean(link.closest('.footnotes, section.footnotes'));

const isPureUrlLink = (href: string, text: string): boolean => {
	const trimmedText = text.trim();
	const urlPattern = /^https?:\/\/[^\s]+$/;
	if (!urlPattern.test(trimmedText)) return false;

	const normalizeUrl = (url: string) => url.replace(/\/$/, '').toLowerCase();
	return normalizeUrl(href) === normalizeUrl(trimmedText);
};

const shouldConvertLink = (link: HTMLAnchorElement, options: Required<LinkFootnotesOptions>): boolean => {
	const href = link.getAttribute('href');
	if (!href) return false;
	if (isInFootnoteSection(link)) return false;
	if (isFootnoteLink(link)) return false;
	if (href.startsWith('#') && options.skipInternalAnchors) return false;
	if (isPureUrlLink(href, link.textContent || '')) return false;

	return !href.startsWith('https://mp.weixin.qq.com') &&
		!href.startsWith('https://weixin.qq.com') &&
		!href.startsWith('http://mp.weixin.qq.com') &&
		!href.startsWith('http://weixin.qq.com');
};

const getHeadingText = (heading: Element): string => {
	const content = heading.querySelector('.content');
	return (content?.textContent || heading.textContent || '').trim();
};

const ensureHeadingId = (heading: HTMLHeadingElement, index: number, usedIds: Set<string>): string => {
	const currentId = heading.getAttribute('id')?.trim();
	if (currentId && !usedIds.has(currentId)) {
		usedIds.add(currentId);
		return currentId;
	}

	let nextId = `lovpen-heading-${index + 1}`;
	let offset = 1;
	while (usedIds.has(nextId)) {
		nextId = `lovpen-heading-${index + 1}-${offset}`;
		offset += 1;
	}

	heading.setAttribute('id', nextId);
	usedIds.add(nextId);
	return nextId;
};

export const applyGeneratedToc = (html: string, options?: GeneratedTocOptions): string => {
	const tocOptions = normalizeTocOptions(options);
	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
	const container = doc.body.firstElementChild as HTMLElement | null;
	if (!container) return html;

	const article = (container.querySelector('#article-section') || container.querySelector('.lovpen') || container) as HTMLElement;
	article.querySelectorAll('.lovpen-toc').forEach((toc) => toc.remove());

	const headings: TocHeading[] = Array.from(article.querySelectorAll<HTMLHeadingElement>(
		getHeadingSelector(tocOptions.minLevel, tocOptions.maxLevel)
	))
		.filter((heading) => !heading.closest('.lovpen-toc'))
		.map((heading) => ({
			element: heading,
			level: Number(heading.tagName.slice(1)),
			text: getHeadingText(heading)
		}))
		.filter((heading) => heading.text.length > 0);

	if (headings.length === 0) return container.innerHTML;

	const usedIds = new Set<string>();
	const toc = doc.createElement('nav');
	toc.className = 'lovpen-toc';
	toc.setAttribute('aria-label', '目录');

	const title = doc.createElement('div');
	title.className = 'lovpen-toc-title';
	title.textContent = tocOptions.title;
	toc.appendChild(title);

	const list = doc.createElement(tocOptions.markerStyle === 'number' ? 'ol' : 'ul');
	list.className = `lovpen-toc-list lovpen-toc-list-${tocOptions.markerStyle}`;

	headings.forEach((heading, index) => {
		const item = doc.createElement('li');
		item.className = `lovpen-toc-item lovpen-toc-level-${heading.level}`;

		if (tocOptions.renderMode === 'link') {
			const id = ensureHeadingId(heading.element, index, usedIds);
			const link = doc.createElement('a');
			link.setAttribute('href', `#${id}`);
			link.textContent = heading.text;
			item.appendChild(link);
		} else {
			const text = doc.createElement('span');
			text.className = 'lovpen-toc-text';
			text.textContent = heading.text;
			item.appendChild(text);
		}

		list.appendChild(item);
	});

	toc.appendChild(list);
	article.insertBefore(toc, article.firstChild);

	return container.innerHTML;
};

export const applyHideFirstHeading = (html: string): string => {
	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
	const container = doc.body.firstElementChild as HTMLElement | null;
	if (!container) return html;

	const article = (container.querySelector('#article-section') || container.querySelector('.lovpen') || container) as HTMLElement;
	article.querySelector('h1')?.remove();
	return container.innerHTML;
};

const getStoredCoverImageUrl = (): string | undefined => {
	try {
		if (typeof localStorage === 'undefined') return undefined;

		const coverData = localStorage.getItem('cover-designer-preview-1');
		if (!coverData) return undefined;

		const parsed = JSON.parse(coverData);
		const cover = parsed?.covers?.[0];
		return typeof cover?.imageUrl === 'string' && cover.imageUrl ? cover.imageUrl : undefined;
	} catch {
		return undefined;
	}
};

export const applyCoverImage = (html: string, imageUrl?: string): string => {
	const coverImageUrl = imageUrl || getStoredCoverImageUrl();
	if (!coverImageUrl) return html;

	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
	const container = doc.body.firstElementChild as HTMLElement | null;
	if (!container) return html;

	const article = (container.querySelector('#article-section') || container.querySelector('.lovpen') || container) as HTMLElement;
	article.querySelectorAll('[data-lovpen-cover="true"]').forEach((cover) => cover.remove());

	const paragraph = doc.createElement('p');
	paragraph.setAttribute('data-lovpen-cover', 'true');

	const image = doc.createElement('img');
	image.setAttribute('src', coverImageUrl);
	image.setAttribute('alt', '封面');

	paragraph.appendChild(image);
	article.insertBefore(paragraph, article.firstChild);
	return container.innerHTML;
};

const isWhitespaceNode = (node: ChildNode): boolean =>
	node.nodeType === 3 && !node.textContent?.trim();

const elementContainsOnly = (parent: Element, child: Element): boolean =>
	Array.from(parent.childNodes).every((node) => node === child || isWhitespaceNode(node));

const getImageCaptionText = (image: HTMLImageElement): string => {
	const text = (image.getAttribute('alt') || image.getAttribute('title') || '').trim();
	if (!text || text === '图片' || text === '封面') return '';
	return text;
};

const hasDirectFigcaption = (figure: HTMLElement): boolean =>
	Array.from(figure.children).some((child) => child.tagName === 'FIGCAPTION');

const createImageCaption = (doc: Document, text: string): HTMLElement => {
	const caption = doc.createElement('figcaption');
	caption.className = 'lovpen-image-caption';
	caption.textContent = text;
	return caption;
};

const getStandaloneImageContent = (image: HTMLImageElement): { content: HTMLElement; target: HTMLElement } | null => {
	const link = image.parentElement?.tagName === 'A'
		? image.parentElement as HTMLElement
		: null;

	if (link && !elementContainsOnly(link, image)) return null;

	const content = link || image;
	const parent = content.parentElement;
	if (!parent) return null;

	if (parent.tagName === 'P') {
		if (!elementContainsOnly(parent, content)) return null;
		return {content, target: parent};
	}

	return {content, target: content};
};

export const applyImageManagement = (html: string, options?: ImageManagementOptions): string => {
	const imageOptions = normalizeImageManagementOptions(options);
	if (!imageOptions.enableCaption) return html;

	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
	const container = doc.body.firstElementChild as HTMLElement | null;
	if (!container) return html;

	const article = (container.querySelector('#article-section') || container.querySelector('.lovpen') || container) as HTMLElement;

	Array.from(article.querySelectorAll<HTMLImageElement>('img')).forEach((image) => {
		if (image.closest('[data-lovpen-cover="true"], .lovpen-toc, .footnotes, section.footnotes')) return;

		const captionText = getImageCaptionText(image);
		if (!captionText) return;

		const existingFigure = image.closest('figure') as HTMLElement | null;
		if (existingFigure) {
			existingFigure.classList.add('lovpen-image-figure');
			if (!hasDirectFigcaption(existingFigure)) {
				existingFigure.appendChild(createImageCaption(doc, captionText));
			}
			return;
		}

		const imageContent = getStandaloneImageContent(image);
		if (!imageContent) return;

		const targetParent = imageContent.target.parentNode;
		if (!targetParent) return;

		const figure = doc.createElement('figure');
		figure.className = 'lovpen-image-figure';
		targetParent.insertBefore(figure, imageContent.target);
		figure.appendChild(imageContent.content);
		figure.appendChild(createImageCaption(doc, captionText));
		if (imageContent.target !== imageContent.content) {
			imageContent.target.remove();
		}
	});

	return container.innerHTML;
};

export const applyLinkFootnotes = (html: string, options?: LinkFootnotesOptions): string => {
	const linkFootnotesOptions = normalizeLinkFootnotesOptions(options);
	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
	const container = doc.body.firstElementChild as HTMLElement | null;
	if (!container) return html;

	const footnotes: string[] = [];
	const urlToFootnoteIndex = new Map<string, number>();
	const footnoteTexts = new Map<number, Set<string>>();

	Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).forEach((link) => {
		if (!shouldConvertLink(link, linkFootnotesOptions)) {
			if (isFootnoteLink(link)) {
				if (link.parentElement?.tagName === 'SUP') {
					const supElement = link.parentElement;
					const supText = link.textContent;
					link.replaceWith(supText || '');
					if (supText) supElement.textContent = supText;
				} else {
					const supElement = container.ownerDocument.createElement('sup');
					supElement.textContent = link.textContent || '';
					link.replaceWith(supElement);
				}
			}
			return;
		}

		const href = link.getAttribute('href') as string;
		const linkText = link.textContent || '';
		let footnoteIndex: number;

		if (urlToFootnoteIndex.has(href)) {
			footnoteIndex = urlToFootnoteIndex.get(href) as number;
		} else {
			footnoteIndex = footnotes.length + 1;
			urlToFootnoteIndex.set(href, footnoteIndex);
			footnotes.push('');
		}

		if (linkText.trim()) {
			const texts = footnoteTexts.get(footnoteIndex) || new Set<string>();
			texts.add(linkText.trim());
			footnoteTexts.set(footnoteIndex, texts);
		}

		const footnoteRef = container.ownerDocument.createElement('sup');
		footnoteRef.textContent = `[${footnoteIndex}]`;
		footnoteRef.style.color = '#3370ff';

		link.after(footnoteRef);
		link.replaceWith(linkText);
	});

	if (footnotes.length === 0) return container.innerHTML;

	const finalFootnotes: string[] = [];
	urlToFootnoteIndex.forEach((footnoteIndex, url) => {
		const texts = footnoteTexts.get(footnoteIndex);
		let footnoteContent = `[${footnoteIndex}] `;

		if (texts && texts.size > 0) {
			const textArray = Array.from(texts);
			footnoteContent += textArray.length > 1
				? `${textArray.join(' / ')}, ${url}`
				: `${textArray[0]}, ${url}`;
		} else {
			footnoteContent += url;
		}

		finalFootnotes[footnoteIndex - 1] = footnoteContent;
	});

	const hr = container.ownerDocument.createElement('hr');
	hr.style.borderTop = '1px solid #e5e5e5';
	hr.style.margin = '30px 0 20px 0';

	const footnoteSection = container.ownerDocument.createElement('section');
	footnoteSection.style.fontSize = '14px';
	footnoteSection.style.color = '#666';
	footnoteSection.style.lineHeight = '1.6';
	footnoteSection.style.textAlign = 'left';
	footnoteSection.style.wordBreak = 'break-word';
	footnoteSection.style.wordWrap = 'break-word';
	footnoteSection.style.overflowWrap = 'break-word';

	finalFootnotes.forEach((note) => {
		if (!note) return;
		const p = container.ownerDocument.createElement('p');
		p.style.margin = '8px 0';
		p.style.textAlign = 'left';
		p.textContent = note;
		footnoteSection.appendChild(p);
	});

	const articleSection = container.querySelector('#article-section') || container.querySelector('.lovpen') || container;
	articleSection.appendChild(hr);
	articleSection.appendChild(footnoteSection);

	return container.innerHTML;
};

export const applyPreviewRenderPlugins = (
	html: string,
	settings: PreviewRenderPluginSettings
): string => normalizePreviewRenderPlugins(settings.previewRenderPlugins, settings)
	.filter((plugin) => plugin.enabled)
	.reduce((processedHtml, plugin) => {
		if (plugin.id === 'code-block-scale') {
			return processedHtml;
		}
		if (plugin.id === 'cover') {
			return applyCoverImage(processedHtml, settings.coverImageUrl);
		}
		if (plugin.id === 'image-manager') {
			return applyImageManagement(processedHtml, {
				enableCaption: settings.enableImageCaption
			});
		}
		if (plugin.id === 'hide-first-heading') {
			return applyHideFirstHeading(processedHtml);
		}
		if (plugin.id === 'toc') {
			return applyGeneratedToc(processedHtml, {
				renderMode: settings.tocRenderMode,
				markerStyle: settings.tocMarkerStyle,
				minLevel: settings.tocMinLevel,
				maxLevel: settings.tocMaxLevel,
				title: settings.tocTitle
			});
		}
		if (plugin.id === 'link-footnotes') {
			return applyLinkFootnotes(processedHtml, {
				skipInternalAnchors: settings.linkFootnotesSkipInternalAnchors
			});
		}
		return processedHtml;
	}, html);

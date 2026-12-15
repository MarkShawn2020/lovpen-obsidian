import {mapBlockPaths} from '@lovpen/shared';
import type {PersistentFile} from '../types';

export type MarkdownAssetKind = 'markdown-image' | 'wiki-embed' | 'html-media';

export interface MarkdownAssetReference {
	source: string;
	kind: MarkdownAssetKind;
}

export interface MarkdownLocalAsset {
	source: string;
	kind: MarkdownAssetKind;
	file: PersistentFile;
	width?: number;
	height?: number;
	cloudUrl?: string;
}

export interface MarkdownImportFile {
	file: File;
	relativePath: string;
}

const MARKDOWN_IMAGE_PATTERN = /!\[([^\]]*)\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["']([^"']*)["'])?\s*\)/g;
const WIKI_EMBED_PATTERN = /!\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g;
const HTML_MEDIA_PATTERN = /<(?:img|source|video|audio)\b[^>]*?\b(?:src|poster)=["']([^"']+)["'][^>]*>/gi;

const isLocalAssetSource = (source: string): boolean => {
	const value = source.trim();
	if (!value || value.startsWith('#') || value.startsWith('//')) return false;
	if (/^file:/i.test(value)) return true;
	return !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(value);
};

const decodePath = (path: string): string => {
	try {
		return decodeURIComponent(path);
	} catch {
		return path;
	}
};

export const normalizeMarkdownAssetPath = (path: string): string => {
	const cleanPath = decodePath(path)
		.replace(/^file:\/+/i, '')
		.replace(/[?#].*$/, '')
		.replace(/\\/g, '/')
		.replace(/^\.\//, '');
	const segments: string[] = [];
	for (const segment of cleanPath.split('/')) {
		if (!segment || segment === '.') continue;
		if (segment === '..') {
			segments.pop();
			continue;
		}
		segments.push(segment);
	}
	return segments.join('/');
};

export const extractMarkdownAssetReferences = (markdown: string): MarkdownAssetReference[] => {
	const references = new Map<string, MarkdownAssetReference>();
	const addReference = (source: string, kind: MarkdownAssetKind) => {
		const trimmed = source.trim();
		if (!isLocalAssetSource(trimmed) || references.has(trimmed)) return;
		references.set(trimmed, {source: trimmed, kind});
	};

	mapBlockPaths(markdown, source => {
		addReference(source, 'html-media');
		return source;
	});
	for (const match of markdown.matchAll(MARKDOWN_IMAGE_PATTERN)) {
		addReference(match[2] || match[3] || '', 'markdown-image');
	}
	for (const match of markdown.matchAll(WIKI_EMBED_PATTERN)) {
		addReference(match[1] || '', 'wiki-embed');
	}
	for (const match of markdown.matchAll(HTML_MEDIA_PATTERN)) {
		addReference(match[1] || '', 'html-media');
	}

	return Array.from(references.values());
};

const getDirectory = (path: string): string => {
	const normalized = normalizeMarkdownAssetPath(path);
	const separator = normalized.lastIndexOf('/');
	return separator === -1 ? '' : normalized.slice(0, separator);
};

const getBasename = (path: string): string => {
	const normalized = normalizeMarkdownAssetPath(path);
	return normalized.slice(normalized.lastIndexOf('/') + 1);
};

export const resolveMarkdownAssetFiles = (
	references: MarkdownAssetReference[],
	files: MarkdownImportFile[],
	markdownPath: string
): Map<string, MarkdownImportFile> => {
	const markdownDirectory = getDirectory(markdownPath);
	const byPath = new Map<string, MarkdownImportFile>();
	const byBasename = new Map<string, MarkdownImportFile[]>();

	for (const entry of files) {
		const path = normalizeMarkdownAssetPath(entry.relativePath || entry.file.name);
		byPath.set(path, entry);
		const basename = getBasename(path);
		byBasename.set(basename, [...(byBasename.get(basename) || []), entry]);
	}

	const resolved = new Map<string, MarkdownImportFile>();
	for (const reference of references) {
		const sourcePath = normalizeMarkdownAssetPath(reference.source);
		const expectedPath = normalizeMarkdownAssetPath(
			markdownDirectory ? `${markdownDirectory}/${sourcePath}` : sourcePath
		);
		const exact = byPath.get(expectedPath) || byPath.get(sourcePath);
		if (exact) {
			resolved.set(reference.source, exact);
			continue;
		}

		const suffixMatch = files.find((entry) => {
			const path = normalizeMarkdownAssetPath(entry.relativePath || entry.file.name);
			return path === expectedPath || path.endsWith(`/${expectedPath}`);
		});
		if (suffixMatch) {
			resolved.set(reference.source, suffixMatch);
			continue;
		}

		const basenameMatches = byBasename.get(getBasename(sourcePath)) || [];
		if (basenameMatches.length === 1) resolved.set(reference.source, basenameMatches[0]);
	}

	return resolved;
};

const escapeHtml = (value: string): string => value
	.replace(/&/g, '&amp;')
	.replace(/</g, '&lt;')
	.replace(/>/g, '&gt;')
	.replace(/"/g, '&quot;');

const getPlaceholderUrl = (asset: MarkdownLocalAsset): string => {
	const width = asset.width || 1;
	const height = asset.height || 1;
	return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`)}`;
};

const renderImage = (alt: string, url: string, asset: MarkdownLocalAsset): string => {
	const dimensions = asset.width && asset.height
		? ` width="${asset.width}" height="${asset.height}" style="aspect-ratio:${asset.width}/${asset.height}"`
		: '';
	return `<img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}"${dimensions} decoding="async" />`;
};

export const materializeMarkdownAssetUrls = (
	markdown: string,
	assets: MarkdownLocalAsset[],
	urls: Record<string, string>
): string => {
	const bySource = new Map(assets.map((asset) => [asset.source, asset]));
	const withBlocks = mapBlockPaths(markdown, source => {
		const asset = bySource.get(source);
		return asset && urls[asset.file.id] || source;
	});
	let result = withBlocks.replace(MARKDOWN_IMAGE_PATTERN, (full, alt, angleSource, plainSource) => {
		const source = String(angleSource || plainSource || '').trim();
		const asset = bySource.get(source);
		if (!asset) return full;
		return renderImage(String(alt || ''), urls[asset.file.id] || getPlaceholderUrl(asset), asset);
	});

	result = result.replace(WIKI_EMBED_PATTERN, (full, source) => {
		const asset = bySource.get(String(source || '').trim());
		if (!asset) return full;
		return renderImage(asset.file.name, urls[asset.file.id] || getPlaceholderUrl(asset), asset);
	});

	return result.replace(HTML_MEDIA_PATTERN, (full, source) => {
		const asset = bySource.get(String(source || '').trim());
		if (!asset) return full;
		const url = escapeHtml(urls[asset.file.id] || getPlaceholderUrl(asset));
		const withUrl = full.replace(source, url);
		if (!asset.width || !asset.height || /\b(?:width|height)=/i.test(withUrl)) return withUrl;
		return withUrl.replace(/\s*\/>$|>$/, ` width="${asset.width}" height="${asset.height}" style="aspect-ratio:${asset.width}/${asset.height}" />`);
	});
};

export const replaceMarkdownAssetsWithCloudUrls = (
	markdown: string,
	assets: MarkdownLocalAsset[]
): string => {
	const cloudUrls = Object.fromEntries(
		assets.filter((asset) => asset.cloudUrl).map((asset) => [asset.file.id, asset.cloudUrl!])
	);
	return materializeMarkdownAssetUrls(markdown, assets.filter((asset) => asset.cloudUrl), cloudUrls);
};

export const getImageDimensions = async (file: File): Promise<{width?: number; height?: number}> => {
	if (!file.type.startsWith('image/')) return {};
	try {
		const bitmap = await createImageBitmap(file);
		const dimensions = {width: bitmap.width, height: bitmap.height};
		bitmap.close();
		return dimensions;
	} catch {
		return {};
	}
};

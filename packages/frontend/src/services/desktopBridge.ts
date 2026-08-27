import {convertFileSrc, invoke, isTauri} from '@tauri-apps/api/core';
import {getCurrent, onOpenUrl} from '@tauri-apps/plugin-deep-link';
import {listen} from '@tauri-apps/api/event';
import {getCurrentWebview} from '@tauri-apps/api/webview';
import {open} from '@tauri-apps/plugin-dialog';
import {openUrl} from '@tauri-apps/plugin-opener';
import type {MarkdownAssetKind, MarkdownLocalAsset} from './markdownAssets';

interface NativeMarkdownAsset {
	source: string;
	kind: MarkdownAssetKind;
	id: string;
	name: string;
	path: string;
	mimeType: string;
	size: number;
	width?: number;
	height?: number;
}

interface NativeMarkdownBundle {
	name: string;
	sourcePath: string;
	markdown: string;
	assets: NativeMarkdownAsset[];
	missingSources: string[];
}

export interface DesktopMarkdownImport {
	name: string;
	sourcePath: string;
	markdown: string;
	assets: MarkdownLocalAsset[];
	missingSources: string[];
}

interface MarkdownImportProgress {
	current: number;
	total: number;
	label: string;
}

export const isDesktopRuntime = (): boolean => isTauri();

export const DESKTOP_AUTH_CALLBACK_URL = 'lovpen://auth/callback';

export async function openDesktopAuthUrl(url: string): Promise<void> {
	await openUrl(url);
}

export async function startDesktopAuthCallback(): Promise<string> {
	return invoke<string>('start_auth_callback');
}

export async function connectDesktopAuthCallback(
	onCallback: (url: string) => void
): Promise<() => void> {
	const unlistenLoopback = await listen<string>('desktop-auth-callback', (event) => {
		onCallback(event.payload);
	});
	const unlistenDeepLink = await onOpenUrl((urls) => {
		urls.forEach(onCallback);
	});
	const currentUrls = await getCurrent();
	currentUrls?.forEach(onCallback);
	return () => {
		unlistenLoopback();
		unlistenDeepLink();
	};
}

export const getDesktopAssetUrl = (path: string): string => convertFileSrc(path);

export async function pickDesktopDocumentPath(): Promise<string | null> {
	const selected = await open({
		multiple: false,
		directory: false,
		filters: [{name: '文档', extensions: ['md', 'markdown', 'pdf']}]
	});
	return typeof selected === 'string' ? selected : null;
}

export async function importDesktopMarkdown(
	path: string,
	onProgress: (progress: MarkdownImportProgress) => void
): Promise<DesktopMarkdownImport> {
	return importDesktopMarkdownCommand('import_markdown_document', {path}, onProgress);
}

export async function importDesktopMarkdownDependencies(
	sourcePath: string,
	markdown: string,
	onProgress: (progress: MarkdownImportProgress) => void
): Promise<DesktopMarkdownImport> {
	return importDesktopMarkdownCommand('import_markdown_dependencies', {sourcePath, markdown}, onProgress);
}

async function importDesktopMarkdownCommand(
	command: 'import_markdown_document' | 'import_markdown_dependencies',
	args: Record<string, string>,
	onProgress: (progress: MarkdownImportProgress) => void
): Promise<DesktopMarkdownImport> {
	const unlisten = await listen<MarkdownImportProgress>('markdown-import-progress', (event) => {
		onProgress(event.payload);
	});
	try {
		const bundle = await invoke<NativeMarkdownBundle>(command, args);
		const now = new Date().toISOString();
		return {
			name: bundle.name,
			sourcePath: bundle.sourcePath,
			markdown: bundle.markdown,
			missingSources: bundle.missingSources,
			assets: bundle.assets.map((asset) => ({
				source: asset.source,
				kind: asset.kind,
				file: {
					id: asset.id,
					name: asset.name,
					path: asset.path,
					type: asset.mimeType,
					size: asset.size,
					createdAt: now,
					lastUsed: now,
					storage: 'desktop'
				},
				width: asset.width,
				height: asset.height
			}))
		};
	} finally {
		unlisten();
	}
}

export async function readDesktopPdf(path: string): Promise<File> {
	const response = await invoke<ArrayBuffer | number[]>('read_binary_file', {path});
	const data = response instanceof ArrayBuffer ? response : Uint8Array.from(response).buffer;
	const name = path.split(/[\\/]/).filter(Boolean).at(-1) || 'document.pdf';
	return new File([data], name, {type: 'application/pdf', lastModified: Date.now()});
}

export async function connectDesktopDocumentDrop({
	onDrop,
	onHoverChange
}: {
	onDrop: (path: string) => void;
	onHoverChange: (hovering: boolean) => void;
}): Promise<() => void> {
	return getCurrentWebview().onDragDropEvent((event) => {
		if (event.payload.type === 'over') {
			onHoverChange(true);
			return;
		}
		if (event.payload.type === 'leave') {
			onHoverChange(false);
			return;
		}
		onHoverChange(false);
		const path = event.payload.paths.find((candidate) => /\.(?:md|markdown|pdf)$/i.test(candidate));
		if (path) onDrop(path);
	});
}

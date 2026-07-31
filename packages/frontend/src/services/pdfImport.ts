import {convert, initPdfWorker} from '@pdf2md/core';
import type {ConversionCode, ConversionProgress} from '@pdf2md/core';
import {getDocument, GlobalWorkerOptions, OPS} from 'pdfjs-dist';
import type {PDFPageProxy} from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {PersistentFile} from '../types';

const PDF_VISUAL_MAX_WIDTH = 1280;
const PDF_ASSET_PROTOCOL = 'lovpen-pdf-asset://';
let pdfWorker: Worker | null = null;

const IMAGE_OPERATORS = new Set<number>([
	OPS.paintImageMaskXObject,
	OPS.paintImageMaskXObjectGroup,
	OPS.paintImageXObject,
	OPS.paintInlineImageXObject,
	OPS.paintInlineImageXObjectGroup,
	OPS.paintImageXObjectRepeat,
	OPS.paintImageMaskXObjectRepeat,
	OPS.paintSolidColorImageMask
]);

const VECTOR_OPERATORS = new Set<number>([
	OPS.shadingFill,
	OPS.constructPath,
	OPS.rawFillPath
]);

const ensurePdfWorker = async (): Promise<void> => {
	if (pdfWorker) return;
	await initPdfWorker();
	GlobalWorkerOptions.workerPort?.terminate();
	pdfWorker = new Worker(pdfWorkerUrl, {type: 'module'});
	GlobalWorkerOptions.workerPort = pdfWorker;
};

export type PdfImportStage = 'loading' | 'parsing' | 'structuring' | 'assembling' | 'rendering' | 'storing';

export interface PdfImportProgress {
	stage: PdfImportStage;
	currentPage: number;
	totalPages: number;
}

export interface PdfVisualPage {
	pageNumber: number;
	file: File;
	width: number;
	height: number;
}

export interface PdfImportResult {
	markdown: string;
	pageCount: number;
	visualPages: PdfVisualPage[];
}

export interface PersistedPdfVisualPage {
	pageNumber: number;
	file: PersistentFile;
	width: number;
	height: number;
}

const hasVisualContent = async (page: PDFPageProxy): Promise<boolean> => {
	const operatorList = await page.getOperatorList();
	return operatorList.fnArray.some((operator) =>
		IMAGE_OPERATORS.has(operator) || VECTOR_OPERATORS.has(operator)
	);
};

const canvasToPng = (canvas: HTMLCanvasElement): Promise<Blob> =>
	new Promise((resolve, reject) => {
		canvas.toBlob((blob) => {
			if (blob) {
				resolve(blob);
				return;
			}
			reject(new Error('PDF 页面图表生成失败'));
		}, 'image/png');
	});

const renderVisualPage = async (page: PDFPageProxy, pageNumber: number, fileTitle: string): Promise<PdfVisualPage> => {
	const baseViewport = page.getViewport({scale: 1});
	const scale = Math.min(2, PDF_VISUAL_MAX_WIDTH / baseViewport.width);
	const viewport = page.getViewport({scale});
	const canvas = document.createElement('canvas');
	canvas.width = Math.ceil(viewport.width);
	canvas.height = Math.ceil(viewport.height);

	await page.render({
		canvas,
		viewport,
		background: '#ffffff'
	}).promise;

	const blob = await canvasToPng(canvas);
	return {
		pageNumber,
		file: new File([blob], `${fileTitle}-第${pageNumber}页.png`, {type: 'image/png'}),
		width: canvas.width,
		height: canvas.height
	};
};

const getConversionErrorMessage = (code?: ConversionCode): string => {
	if (code === 'password_protected') return 'PDF 已加密，请先解锁后导入';
	if (code === 'cancelled') return 'PDF 转换已取消';
	return 'PDF 解析失败';
};

export const getPdfImportProgressText = (progress: PdfImportProgress): string => {
	if (progress.stage === 'loading') return '正在读取 PDF';
	if (progress.stage === 'parsing') return `正在提取第 ${progress.currentPage}/${progress.totalPages} 页文字`;
	if (progress.stage === 'structuring') return '正在识别标题、段落与表格';
	if (progress.stage === 'assembling') return '正在生成 Markdown';
	if (progress.stage === 'rendering') return `正在保留第 ${progress.currentPage}/${progress.totalPages} 页图表`;
	return '正在保存原文件与图表';
};

export const getPdfImportProgressPercent = (progress: PdfImportProgress): number => {
	const pageRatio = progress.totalPages > 0
		? Math.min(1, progress.currentPage / progress.totalPages)
		: 0;
	if (progress.stage === 'loading') return 8;
	if (progress.stage === 'parsing') return Math.round(10 + pageRatio * 45);
	if (progress.stage === 'structuring') return 60;
	if (progress.stage === 'assembling') return 68;
	if (progress.stage === 'rendering') return Math.round(70 + pageRatio * 25);
	return 98;
};

export const convertPdfFile = async (
	file: File,
	onProgress?: (progress: PdfImportProgress) => void
): Promise<PdfImportResult> => {
	await ensurePdfWorker();
	const sourceBuffer = await file.arrayBuffer();
	const reportProgress = (progress: ConversionProgress) => onProgress?.({
		stage: progress.stage,
		currentPage: progress.currentPage,
		totalPages: progress.totalPages
	});

	const conversion = await convert(sourceBuffer.slice(0), {
		includeMetadata: true,
		outputFormat: 'json',
		onProgress: reportProgress
	});
	const conversionError = conversion.messages.find((message) => message.severity === 'error');
	const canRepresentAsPageImages = conversionError?.code === 'no_extractable_text' || conversionError?.code === 'oversized';
	if (conversion.status === 'failed' && !canRepresentAsPageImages) {
		throw new Error(getConversionErrorMessage(conversionError?.code));
	}

	const loadingTask = getDocument({
		data: new Uint8Array(sourceBuffer.slice(0)),
		useSystemFonts: true
	});
	const pdf = await loadingTask.promise;
	const pageCount = pdf.numPages;
	const fileTitle = file.name.replace(/\.pdf$/i, '') || 'PDF 文档';
	const captureEveryPage = !conversion.markdown.trim();
	const visualPages: PdfVisualPage[] = [];

	try {
		for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
			onProgress?.({
				stage: 'rendering',
				currentPage: pageNumber,
				totalPages: pageCount
			});
			const page = await pdf.getPage(pageNumber);
			if (captureEveryPage || await hasVisualContent(page)) {
				visualPages.push(await renderVisualPage(page, pageNumber, fileTitle));
			}
			page.cleanup();
		}
	} finally {
		await pdf.destroy();
	}

	return {
		markdown: conversion.markdown.trim(),
		pageCount,
		visualPages
	};
};

export const getPdfAssetUrl = (fileId: string): string =>
	`${PDF_ASSET_PROTOCOL}${encodeURIComponent(fileId)}`;

export const composePdfMarkdown = (
	extractedMarkdown: string,
	fileTitle: string,
	visualPages: PersistedPdfVisualPage[]
): string => {
	const body = extractedMarkdown.trim() || `# ${fileTitle}`;
	if (visualPages.length === 0) return body;

	const visualMarkdown = visualPages
		.sort((left, right) => left.pageNumber - right.pageNumber)
		.map((page) => `![第 ${page.pageNumber} 页](${getPdfAssetUrl(page.file.id)})`)
		.join('\n\n');

	return `${body}\n\n---\n\n## 原文图表\n\n${visualMarkdown}`;
};

export const materializePdfAssetUrls = (
	markdown: string,
	fileUrls: Record<string, string>
): string => markdown.replace(
	/lovpen-pdf-asset:\/\/([^\s)"']+)/g,
	(source, encodedFileId: string) => fileUrls[decodeURIComponent(encodedFileId)] || source
);

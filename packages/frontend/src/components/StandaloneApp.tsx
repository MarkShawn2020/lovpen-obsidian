import React, {useCallback, useDeferredValue, useEffect, useMemo, useRef, useState} from 'react';
import {useSetAtom} from 'jotai';
import {domToPng} from 'modern-screenshot';
import {LOVPEN_WECHAT_COPY_ROOT_SELECTOR, applyCodeBlockScale, extractWechatClipboardHTML, findScreenshotElement, isPreviewRenderPluginEnabled, normalizePreviewRenderPlugins} from '@lovpen/shared';
import type {Template} from '@lovpen/shared';
import {BlockLibrary} from './BlockLibrary';
import {prepareForCopy} from '../services/platformMedia';
import {LovpenReactBridge} from './LovpenReactBridge';
import {AvatarPreview} from './ui/AvatarPreview';
import {LovpenLogo} from './ui/LovpenLogo';
import {
	articleInfoAtom,
	defaultArticleInfo,
	defaultPersonalInfo,
	defaultSettings,
	personalInfoAtom,
	setAtomStorageOwner,
	settingsAtom
} from '../store/atoms';
import type {ArticleInfoData, PersistentFile, PersonalInfo, ViteReactSettings} from '../types';
import {webAdapter} from '../adapters/web-adapter';
import {useAuth} from '../hooks/useAuth';
import {supabase} from '@lovpen/api';
import type {Json, Tables, TablesInsert} from '@lovpen/api';
import {persistentStorageService} from '../services/persistentStorage';
import {
	STANDALONE_SAMPLE_MARKDOWN,
	composeStandaloneCSS,
	getBuiltInTemplateKits,
	getStandaloneTemplateNames,
	renderStandaloneArticle
} from '../services/standaloneRenderer';
import {
	getUploadedImages,
	isCloudConfigComplete,
	saveUploadedImages,
	setUploadedImagesOwner,
	uploadToQiniu
} from '../services/qiniuUpload';
import {
	composePdfMarkdown,
	convertPdfFile,
	getPdfImportProgressPercent,
	getPdfImportProgressText,
	materializePdfAssetUrls
} from '../services/pdfImport';
import type {PdfImportProgress, PersistedPdfVisualPage} from '../services/pdfImport';
import {
	extractMarkdownAssetReferences,
	getImageDimensions,
	materializeMarkdownAssetUrls,
	replaceMarkdownAssetsWithCloudUrls,
	resolveMarkdownAssetFiles
} from '../services/markdownAssets';
import type {MarkdownImportFile, MarkdownLocalAsset} from '../services/markdownAssets';
import {
	connectDesktopDocumentDrop,
	importDesktopMarkdown,
	importDesktopMarkdownDependencies,
	isDesktopRuntime,
	pickDesktopDocumentPath,
	readDesktopPdf
} from '../services/desktopBridge';
import {ArrowLeft, Blocks, Check, CircleAlert, Cloud, CloudUpload, CopyPlus, Download, Eye, FilePlus2, FileSearch, FileText, FolderInput, FolderOpen, Images, LoaderCircle, LogOut, Palette, Plus, Trash2, Upload, User} from 'lucide-react';
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle
} from './ui/alert-dialog';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle
} from './ui/dialog';
import {defaultCloudStorageSettings} from '../types';
import packageJson from '../../package.json';

persistentStorageService.setDataOwner(null);
setUploadedImagesOwner(null);
setAtomStorageOwner(null);

const PROJECTS_STORAGE_KEY = 'lovpen-standalone-projects';
const ACTIVE_PROJECT_STORAGE_KEY = 'lovpen-standalone-active-project';
const EDITOR_WIDTH_STORAGE_KEY = 'lovpen-standalone-editor-width';
const EDITOR_HEIGHT_STORAGE_KEY = 'lovpen-standalone-editor-height';
const PROJECT_LIST_WIDTH_STORAGE_KEY = 'lovpen-standalone-project-list-width';
const PROJECT_LIST_HEIGHT_STORAGE_KEY = 'lovpen-standalone-project-list-height';
const PROJECT_LIST_WIDTH = 264;
const PROJECT_LIST_MOBILE_HEIGHT = 240;
const PROJECT_LIST_MIN_WIDTH = 220;
const PROJECT_LIST_MAX_WIDTH = 360;
const PROJECT_LIST_MIN_HEIGHT = 180;
const PROJECT_LIST_MAX_HEIGHT = 360;
const MARKET_CONTENT_MIN_WIDTH = 520;
const MARKET_CONTENT_MIN_HEIGHT = 360;
const EDITOR_MIN_WIDTH = 320;
const PREVIEW_MIN_WIDTH = 420;
const EDITOR_MIN_HEIGHT = 220;
const PREVIEW_MIN_HEIGHT = 320;
const RESIZER_SIZE = 4;
const WORKSPACE_MAX_WIDTH_CSS_PX = 1200;
const DOCUMENT_TEMPLATE_PREVIEW_WIDTH = 520;
const DOCUMENT_TEMPLATE_PREVIEW_HEIGHT = 640;
const DOCUMENT_TEMPLATE_PREVIEW_OFFSET = 18;
const DOCUMENT_TEMPLATE_PREVIEW_MARGIN = 16;
const AUTO_SAVE_NOTICE_TIMEOUT = 1600;
const FREE_ARTICLE_LIMIT = 3;
const PAID_ARTICLE_CREDIT_COST = 1;
const ARTICLE_ROUTE_PREFIX = '/articles';

interface StandaloneProject {
	id: string;
	title: string;
	markdown: string;
	articleInfo: ArticleInfoData;
	personalInfo: PersonalInfo;
	settings: Partial<ViteReactSettings>;
	createdAt: string;
	updatedAt: string;
	lovstudioSyncedAt?: string;
	sourceDocument?: StandalonePdfSourceDocument;
	sourceMarkdownPath?: string;
	localAssets?: MarkdownLocalAsset[];
}

interface StandalonePdfSourceDocument {
	type: 'pdf';
	originalFile: PersistentFile;
	visualPages: PersistedPdfVisualPage[];
	pageCount: number;
	importedAt: string;
}

type LovstudioProjectRow = Tables<'lovpen_projects'>;
type LovstudioProjectInsert = TablesInsert<'lovpen_projects'>;
type StandaloneWorkspaceView = 'editor' | 'template-market' | 'theme-market';
type ProjectRouteNavigation = 'push' | 'replace' | 'none';

interface StandaloneDocumentTemplate {
	id: string;
	name: string;
	description: string;
	markdown: string;
	tags: string[];
}

interface DocumentTemplatePreviewState {
	templateId: string;
	left: number;
	top: number;
	width: number;
	height: number;
}

interface AssetTaskProgress {
	stage: 'importing' | 'uploading';
	current: number;
	total: number;
	label: string;
}

const clamp = (value: number, min: number, max: number) =>
	Math.min(Math.max(value, min), Math.max(min, max));

const getDocumentTemplatePreviewPosition = (
	clientX: number,
	clientY: number
): Omit<DocumentTemplatePreviewState, 'templateId'> => {
	const width = Math.min(DOCUMENT_TEMPLATE_PREVIEW_WIDTH, window.innerWidth - DOCUMENT_TEMPLATE_PREVIEW_MARGIN * 2);
	const height = Math.min(DOCUMENT_TEMPLATE_PREVIEW_HEIGHT, window.innerHeight - DOCUMENT_TEMPLATE_PREVIEW_MARGIN * 2);
	const rightSideLeft = clientX + DOCUMENT_TEMPLATE_PREVIEW_OFFSET;
	const leftSideLeft = clientX - width - DOCUMENT_TEMPLATE_PREVIEW_OFFSET;
	const lowerTop = clientY + DOCUMENT_TEMPLATE_PREVIEW_OFFSET;
	const upperTop = clientY - height - DOCUMENT_TEMPLATE_PREVIEW_OFFSET;
	const left = rightSideLeft + width <= window.innerWidth - DOCUMENT_TEMPLATE_PREVIEW_MARGIN
		? rightSideLeft
		: leftSideLeft;
	const top = lowerTop + height <= window.innerHeight - DOCUMENT_TEMPLATE_PREVIEW_MARGIN
		? lowerTop
		: upperTop;

	return {
		left: clamp(left, DOCUMENT_TEMPLATE_PREVIEW_MARGIN, window.innerWidth - width - DOCUMENT_TEMPLATE_PREVIEW_MARGIN),
		top: clamp(top, DOCUMENT_TEMPLATE_PREVIEW_MARGIN, window.innerHeight - height - DOCUMENT_TEMPLATE_PREVIEW_MARGIN),
		width,
		height
	};
};

const readStoredNumber = (key: string, defaultValue: number): number => {
	try {
		const value = Number(localStorage.getItem(key));
		return Number.isFinite(value) && value > 0 ? value : defaultValue;
	} catch {
		return defaultValue;
	}
};

const getInitialEditorWidth = () => {
	if (typeof window === 'undefined') return 520;
	return clamp(Math.round(window.innerWidth * 0.38), EDITOR_MIN_WIDTH, 720);
};

const getInitialEditorHeight = () => {
	if (typeof window === 'undefined') return 320;
	return clamp(Math.round(window.innerHeight * 0.38), EDITOR_MIN_HEIGHT, 520);
};

const getProjectListMaxWidth = (containerWidth: number, isMarketView: boolean) => {
	const availableWidth = isMarketView
		? containerWidth - MARKET_CONTENT_MIN_WIDTH - RESIZER_SIZE
		: containerWidth - EDITOR_MIN_WIDTH - PREVIEW_MIN_WIDTH - RESIZER_SIZE * 2;
	return Math.min(PROJECT_LIST_MAX_WIDTH, Math.max(PROJECT_LIST_MIN_WIDTH, availableWidth));
};

const getProjectListMaxHeight = (containerHeight: number, isMarketView: boolean) => {
	const availableHeight = isMarketView
		? containerHeight - MARKET_CONTENT_MIN_HEIGHT - RESIZER_SIZE
		: containerHeight - EDITOR_MIN_HEIGHT - PREVIEW_MIN_HEIGHT - RESIZER_SIZE * 2;
	return Math.min(PROJECT_LIST_MAX_HEIGHT, Math.max(PROJECT_LIST_MIN_HEIGHT, availableHeight));
};

const getEditorMaxWidth = (containerWidth: number, projectListWidth: number) =>
	containerWidth - projectListWidth - PREVIEW_MIN_WIDTH - RESIZER_SIZE * 2;

const getEditorMaxHeight = (containerHeight: number, projectListHeight: number) =>
	containerHeight - projectListHeight - PREVIEW_MIN_HEIGHT - RESIZER_SIZE * 2;

const toDebugRect = (rect: DOMRect | undefined) => rect
	? {
		left: Math.round(rect.left),
		right: Math.round(rect.right),
		width: Math.round(rect.width),
		height: Math.round(rect.height)
	}
	: null;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const normalizePersistentFile = (value: unknown): PersistentFile | null => {
	if (!isRecord(value)) return null;
	if (
		typeof value.id !== 'string' ||
		typeof value.name !== 'string' ||
		typeof value.path !== 'string' ||
		typeof value.type !== 'string' ||
		typeof value.size !== 'number' ||
		typeof value.createdAt !== 'string' ||
		typeof value.lastUsed !== 'string'
	) return null;

	return {
		id: value.id,
		name: value.name,
		path: value.path,
		type: value.type,
		size: value.size,
		createdAt: value.createdAt,
		lastUsed: value.lastUsed,
		storage: value.storage === 'desktop' ? 'desktop' : undefined
	};
};

const normalizePdfSourceDocument = (value: unknown): StandalonePdfSourceDocument | undefined => {
	if (!isRecord(value) || value.type !== 'pdf') return undefined;
	const originalFile = normalizePersistentFile(value.originalFile);
	if (!originalFile) return undefined;

	const visualPages = Array.isArray(value.visualPages)
		? value.visualPages.flatMap<PersistedPdfVisualPage>((page) => {
			if (!isRecord(page)) return [];
			const file = normalizePersistentFile(page.file);
			if (
				!file ||
				typeof page.pageNumber !== 'number' ||
				typeof page.width !== 'number' ||
				typeof page.height !== 'number'
			) return [];
			return [{
				pageNumber: page.pageNumber,
				file,
				width: page.width,
				height: page.height
			}];
		})
		: [];

	return {
		type: 'pdf',
		originalFile,
		visualPages,
		pageCount: typeof value.pageCount === 'number' ? value.pageCount : visualPages.length,
		importedAt: typeof value.importedAt === 'string' ? value.importedAt : originalFile.createdAt
	};
};

const normalizeLocalAssets = (value: unknown): MarkdownLocalAsset[] => {
	if (!Array.isArray(value)) return [];
	return value.flatMap<MarkdownLocalAsset>((asset) => {
		if (!isRecord(asset) || typeof asset.source !== 'string') return [];
		if (asset.kind !== 'markdown-image' && asset.kind !== 'wiki-embed' && asset.kind !== 'html-media') return [];
		const file = normalizePersistentFile(asset.file);
		if (!file) return [];
		return [{
			source: asset.source,
			kind: asset.kind,
			file,
			width: typeof asset.width === 'number' ? asset.width : undefined,
			height: typeof asset.height === 'number' ? asset.height : undefined,
			cloudUrl: typeof asset.cloudUrl === 'string' ? asset.cloudUrl : undefined
		}];
	});
};

const getPdfSourceFiles = (sourceDocument?: StandalonePdfSourceDocument): PersistentFile[] =>
	sourceDocument
		? [sourceDocument.originalFile, ...sourceDocument.visualPages.map((page) => page.file)]
		: [];

const toJsonRecord = (value: unknown): Json =>
	isRecord(value) ? value as Json : {};

const normalizeMarkdownTitle = (value: string): string =>
	value.trim().replace(/^["']|["']$/g, '');

const getMarkdownName = (markdown: string): string | null => {
	const frontmatter = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
	const frontmatterTitle = frontmatter?.[1]
		.split(/\r?\n/)
		.map((line) => line.trim())
		.find((line) => /^title\s*:/i.test(line));
	if (frontmatterTitle) {
		const value = normalizeMarkdownTitle(frontmatterTitle.replace(/^title\s*:\s*/i, ''));
		if (value) return value;
	}

	const heading = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
		.split('\n')
		.map((line) => line.trim())
		.find((line) => /^#\s+/.test(line));
	return heading ? normalizeMarkdownTitle(heading.replace(/^#\s+/, '')) || null : null;
};

const UNTITLED_DOCUMENT_TITLE = '未命名文档';
const BLANK_DOCUMENT_MARKDOWN = '';

const getProjectTitle = (markdown: string): string => {
	const title = getMarkdownName(markdown) || UNTITLED_DOCUMENT_TITLE;
	return title.length > 36 ? `${title.slice(0, 36)}...` : title;
};

const normalizeDocumentTitle = (title: string): string =>
	title.trim() || UNTITLED_DOCUMENT_TITLE;

const getProjectRoute = (projectId: string): string =>
	`${ARTICLE_ROUTE_PREFIX}/${encodeURIComponent(projectId)}`;

const getProjectIdFromPathname = (pathname: string): string | null => {
	const match = pathname.match(/^\/articles\/([^/]+)\/?$/);
	if (!match) return null;

	try {
		return decodeURIComponent(match[1]);
	} catch {
		return null;
	}
};

const updateProjectRoute = (projectId: string, navigation: Exclude<ProjectRouteNavigation, 'none'>) => {
	const route = getProjectRoute(projectId);
	if (window.location.pathname === route) return;

	window.history[`${navigation}State`]({projectId}, '', route);
};

const sanitizeProjectSettings = (settings?: Partial<ViteReactSettings>): Partial<ViteReactSettings> => {
	if (!settings) return {};

	const safeSettings: Partial<ViteReactSettings> = {};
	if (typeof settings.defaultStyle === 'string') safeSettings.defaultStyle = settings.defaultStyle;
	if (typeof settings.defaultHighlight === 'string') safeSettings.defaultHighlight = settings.defaultHighlight;
	if (typeof settings.defaultTemplate === 'string') safeSettings.defaultTemplate = settings.defaultTemplate;
	if (typeof settings.useTemplate === 'boolean') safeSettings.useTemplate = settings.useTemplate;
	if (typeof settings.lastSelectedTemplate === 'string') safeSettings.lastSelectedTemplate = settings.lastSelectedTemplate;
	if (typeof settings.enableThemeColor === 'boolean') safeSettings.enableThemeColor = settings.enableThemeColor;
	if (typeof settings.themeColor === 'string') safeSettings.themeColor = settings.themeColor;
	if (typeof settings.useCustomCss === 'boolean') safeSettings.useCustomCss = settings.useCustomCss;
	if (typeof settings.scaleCodeBlockInImage === 'boolean') safeSettings.scaleCodeBlockInImage = settings.scaleCodeBlockInImage;
	if (typeof settings.hideFirstHeading === 'boolean') safeSettings.hideFirstHeading = settings.hideFirstHeading;
	if (typeof settings.enableHeadingNumber === 'boolean') safeSettings.enableHeadingNumber = settings.enableHeadingNumber;
	if (
		settings.headingNumberStyle === 'decimal' ||
		settings.headingNumberStyle === 'decimal-leading-zero' ||
		settings.headingNumberStyle === 'chinese' ||
		settings.headingNumberStyle === 'chinese-chapter'
	) {
		safeSettings.headingNumberStyle = settings.headingNumberStyle;
	}
	if (typeof settings.headingNumberLevel === 'number') safeSettings.headingNumberLevel = settings.headingNumberLevel;
	if (typeof settings.showCoverInArticle === 'boolean') safeSettings.showCoverInArticle = settings.showCoverInArticle;
	if (typeof settings.enableLinkFootnotes === 'boolean') safeSettings.enableLinkFootnotes = settings.enableLinkFootnotes;
	if (typeof settings.enableImageCaption === 'boolean') safeSettings.enableImageCaption = settings.enableImageCaption;
	if (typeof settings.enableToc === 'boolean') safeSettings.enableToc = settings.enableToc;
	if (typeof settings.linkFootnotesSkipInternalAnchors === 'boolean') safeSettings.linkFootnotesSkipInternalAnchors = settings.linkFootnotesSkipInternalAnchors;
	if (Array.isArray(settings.previewRenderPlugins)) {
		safeSettings.previewRenderPlugins = normalizePreviewRenderPlugins(settings.previewRenderPlugins, settings);
	}
	if (settings.tocRenderMode === 'text' || settings.tocRenderMode === 'link') safeSettings.tocRenderMode = settings.tocRenderMode;
	if (settings.tocMarkerStyle === 'bullet' || settings.tocMarkerStyle === 'number') safeSettings.tocMarkerStyle = settings.tocMarkerStyle;
	if (typeof settings.tocMinLevel === 'number') safeSettings.tocMinLevel = settings.tocMinLevel;
	if (typeof settings.tocMaxLevel === 'number') safeSettings.tocMaxLevel = settings.tocMaxLevel;
	if (typeof settings.tocTitle === 'string') safeSettings.tocTitle = settings.tocTitle;
	if (
		settings.tocInsertionPosition === 'document-start' ||
		settings.tocInsertionPosition === 'before-first-heading'
	) safeSettings.tocInsertionPosition = settings.tocInsertionPosition;
	return safeSettings;
};

const pickProjectSettings = (settings: ViteReactSettings): Partial<ViteReactSettings> =>
	sanitizeProjectSettings({
		defaultStyle: settings.defaultStyle,
		defaultHighlight: settings.defaultHighlight,
		defaultTemplate: settings.defaultTemplate,
		useTemplate: settings.useTemplate,
		lastSelectedTemplate: settings.lastSelectedTemplate,
		enableThemeColor: settings.enableThemeColor,
		themeColor: settings.themeColor,
		useCustomCss: settings.useCustomCss,
		scaleCodeBlockInImage: settings.scaleCodeBlockInImage,
		hideFirstHeading: settings.hideFirstHeading,
		enableHeadingNumber: settings.enableHeadingNumber,
		headingNumberStyle: settings.headingNumberStyle,
		headingNumberLevel: settings.headingNumberLevel,
		showCoverInArticle: settings.showCoverInArticle,
		enableLinkFootnotes: settings.enableLinkFootnotes,
		enableImageCaption: settings.enableImageCaption,
		enableToc: settings.enableToc,
		linkFootnotesSkipInternalAnchors: settings.linkFootnotesSkipInternalAnchors,
		previewRenderPlugins: settings.previewRenderPlugins,
		tocRenderMode: settings.tocRenderMode,
		tocMarkerStyle: settings.tocMarkerStyle,
		tocMinLevel: settings.tocMinLevel,
		tocMaxLevel: settings.tocMaxLevel,
		tocTitle: settings.tocTitle,
		tocInsertionPosition: settings.tocInsertionPosition
	});

const mergeSettingsWithProject = (
	settings: ViteReactSettings,
	project: StandaloneProject
): ViteReactSettings => ({
	...settings,
	...sanitizeProjectSettings(project.settings),
	personalInfo: {
		...settings.personalInfo,
		...project.personalInfo
	}
});

const templateToProjectSettings = (
	template: Template,
	currentSettings: ViteReactSettings
): Partial<ViteReactSettings> => ({
	defaultStyle: template.theme || currentSettings.defaultStyle,
	defaultHighlight: template.codeHighlight || currentSettings.defaultHighlight,
	defaultTemplate: template.htmlLayout ? template.htmlLayout.replace(/\.html$/, '') : '',
	useTemplate: Boolean(template.htmlLayout),
	enableThemeColor: Boolean(template.customThemeColor),
	themeColor: template.customThemeColor || currentSettings.themeColor
});

const createDocumentTemplatePreviewSrcDoc = (cssContent: string, articleHTML: string): string => `<!doctype html>
<html>
<head>
	<meta charset="utf-8" />
	<style>
		html {
			background: #fdfcf9;
		}

			body {
				margin: 0;
				background: #fdfcf9;
				overflow: auto;
				scrollbar-gutter: stable;
			}

		.preview-document {
			box-sizing: border-box;
			min-height: 100vh;
			padding: 22px 28px 64px;
		}
	</style>
	<style>${cssContent}</style>
	</head>
	<body>
		<div class="preview-document">
			<div class="lovpen-renderer">
				<div class="lovpen-content-container">${articleHTML}</div>
			</div>
		</div>
	</body>
	</html>`;

const STANDALONE_DOCUMENT_TEMPLATES: StandaloneDocumentTemplate[] = [
	{
		id: 'lovpen-web-sample',
		name: '基础排版示例',
		description: '包含 frontmatter、代码块和表格的基础示例，适合快速验证排版与复制导出。',
		markdown: STANDALONE_SAMPLE_MARKDOWN,
		tags: ['基础示例', '代码块', '表格']
	}
];

const createStandaloneProject = ({
	title,
	markdown = BLANK_DOCUMENT_MARKDOWN,
	settings = {},
	personalInfo = defaultPersonalInfo,
	articleInfo = defaultArticleInfo,
	sourceDocument,
	sourceMarkdownPath,
	localAssets
}: {
	title?: string;
	markdown?: string;
	settings?: Partial<ViteReactSettings>;
	personalInfo?: PersonalInfo;
	articleInfo?: ArticleInfoData;
	sourceDocument?: StandalonePdfSourceDocument;
	sourceMarkdownPath?: string;
	localAssets?: MarkdownLocalAsset[];
}): StandaloneProject => {
	const now = new Date().toISOString();
	return {
		id: crypto.randomUUID(),
		title: title ? normalizeDocumentTitle(title) : getProjectTitle(markdown),
		markdown,
		settings: sanitizeProjectSettings(settings),
		personalInfo: {
			...defaultPersonalInfo,
			...personalInfo
		},
		articleInfo: {
			...defaultArticleInfo,
			...articleInfo
		},
		sourceDocument,
		sourceMarkdownPath,
		localAssets,
		createdAt: now,
		updatedAt: now
	};
};

const normalizeProject = (value: unknown): StandaloneProject | null => {
	if (!isRecord(value)) return null;

	const markdown = typeof value.markdown === 'string' ? value.markdown : STANDALONE_SAMPLE_MARKDOWN;
	const now = new Date().toISOString();
	const personalInfo = isRecord(value.personalInfo) ? value.personalInfo : {};
	const articleInfo = isRecord(value.articleInfo) ? value.articleInfo : {};
	const settings = isRecord(value.settings) ? value.settings as Partial<ViteReactSettings> : {};

	return {
		id: typeof value.id === 'string' && value.id ? value.id : crypto.randomUUID(),
		title: typeof value.title === 'string' && value.title.trim() ? value.title : getProjectTitle(markdown),
		markdown,
		settings: sanitizeProjectSettings(settings),
		personalInfo: {
			...defaultPersonalInfo,
			...personalInfo
		} as PersonalInfo,
		articleInfo: {
			...defaultArticleInfo,
			...articleInfo
		} as ArticleInfoData,
		createdAt: typeof value.createdAt === 'string' ? value.createdAt : now,
		updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : now,
		lovstudioSyncedAt: typeof value.lovstudioSyncedAt === 'string' ? value.lovstudioSyncedAt : undefined,
		sourceDocument: normalizePdfSourceDocument(value.sourceDocument),
		sourceMarkdownPath: typeof value.sourceMarkdownPath === 'string' ? value.sourceMarkdownPath : undefined,
		localAssets: normalizeLocalAssets(value.localAssets)
	};
};

const getAccountStorageKey = (key: string, userId: string) => `${key}:user:${userId}`;

const loadAccountSettings = (userId: string): ViteReactSettings => {
	try {
		const stored = localStorage.getItem(getAccountStorageKey('lovpen-settings', userId));
		if (!stored) return defaultSettings;
		const parsed = JSON.parse(stored) as Partial<ViteReactSettings>;
		return {
			...defaultSettings,
			...parsed,
			personalInfo: {
				...defaultPersonalInfo,
				...(parsed.personalInfo || {})
			}
		};
	} catch {
		return defaultSettings;
	}
};

const createGuestProjectState = (): {projects: StandaloneProject[]; activeProjectId: string} => {
	const project = createStandaloneProject({
		markdown: STANDALONE_SAMPLE_MARKDOWN,
		settings: pickProjectSettings(defaultSettings),
		personalInfo: defaultPersonalInfo,
		articleInfo: defaultArticleInfo
	});
	return {projects: [project], activeProjectId: project.id};
};

const loadAccountProjectState = (userId: string): {projects: StandaloneProject[]; activeProjectId: string} | null => {
	try {
		const storedProjects = localStorage.getItem(getAccountStorageKey(PROJECTS_STORAGE_KEY, userId));
		if (storedProjects) {
			const parsed = JSON.parse(storedProjects);
			if (Array.isArray(parsed)) {
				const projects = parsed
					.map(normalizeProject)
					.filter((project): project is StandaloneProject => Boolean(project));
				const routeProjectId = getProjectIdFromPathname(window.location.pathname);
				const storedActiveProjectId = localStorage.getItem(getAccountStorageKey(ACTIVE_PROJECT_STORAGE_KEY, userId));
				const activeProjectId = projects.some((project) => project.id === routeProjectId)
					? routeProjectId!
					: projects.some((project) => project.id === storedActiveProjectId)
						? storedActiveProjectId!
						: projects[0]?.id;

				if (projects.length && activeProjectId) {
					return {projects, activeProjectId};
				}
			}
		}
	} catch {}
	return null;
};

const persistAccountProjectState = (
	userId: string,
	projects: StandaloneProject[],
	activeProjectId: string
) => {
	localStorage.setItem(getAccountStorageKey(PROJECTS_STORAGE_KEY, userId), JSON.stringify(projects));
	localStorage.setItem(getAccountStorageKey(ACTIVE_PROJECT_STORAGE_KEY, userId), activeProjectId);
};

const formatProjectTime = (isoTime: string): string => {
	const date = new Date(isoTime);
	if (Number.isNaN(date.getTime())) return '';
	return new Intl.DateTimeFormat('zh-CN', {
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit'
	}).format(date);
};

const getTimestamp = (isoTime?: string): number => {
	if (!isoTime) return 0;
	const time = new Date(isoTime).getTime();
	return Number.isFinite(time) ? time : 0;
};

const isProjectSyncedToLovstudio = (project: StandaloneProject): boolean =>
	Boolean(project.lovstudioSyncedAt) && getTimestamp(project.lovstudioSyncedAt) >= getTimestamp(project.updatedAt);

const projectToLovstudioRow = (project: StandaloneProject, userId: string): LovstudioProjectInsert => ({
	id: project.id,
	user_id: userId,
	title: project.title,
	markdown: project.markdown,
	settings: toJsonRecord(project.settings),
	personal_info: toJsonRecord(project.personalInfo),
	article_info: toJsonRecord(project.articleInfo),
	created_at: project.createdAt,
	updated_at: project.updatedAt,
	version: 1
});

const projectFromLovstudioRow = (row: LovstudioProjectRow): StandaloneProject | null => {
	const project = normalizeProject({
		id: row.id,
		title: row.title,
		markdown: row.markdown,
		settings: isRecord(row.settings) ? row.settings : {},
		personalInfo: isRecord(row.personal_info) ? row.personal_info : {},
		articleInfo: isRecord(row.article_info) ? row.article_info : {},
		createdAt: row.created_at,
		updatedAt: row.updated_at,
		lovstudioSyncedAt: row.updated_at
	});
	return project;
};

const getLovpenProjectCreateErrorMessage = (error: unknown): string => {
	const message = error instanceof Error ? error.message : String(error || '');
	if (message.includes('lovpen_auth_required')) return '请先登录 Lovstudio';
	if (message.includes('lovpen_credits_required')) {
		return `免费 ${FREE_ARTICLE_LIMIT} 篇文章额度已用完，新建文章需要 ${PAID_ARTICLE_CREDIT_COST} credit`;
	}
	return message || 'Lovstudio 新建文档失败';
};

const mergeProjectsByUpdatedAt = (
	localProjects: StandaloneProject[],
	remoteProjects: StandaloneProject[]
): StandaloneProject[] => {
	const projectMap = new Map<string, StandaloneProject>();

	for (const project of localProjects) {
		projectMap.set(project.id, project);
	}

	for (const remoteProject of remoteProjects) {
		const localProject = projectMap.get(remoteProject.id);
		if (!localProject || getTimestamp(remoteProject.updatedAt) >= getTimestamp(localProject.updatedAt)) {
			projectMap.set(remoteProject.id, {
				...remoteProject,
				sourceDocument: localProject?.sourceDocument,
				sourceMarkdownPath: localProject?.sourceMarkdownPath,
				localAssets: localProject?.localAssets
			});
			continue;
		}
		projectMap.set(remoteProject.id, {
			...localProject,
			lovstudioSyncedAt: remoteProject.lovstudioSyncedAt
		});
	}

	return Array.from(projectMap.values())
		.sort((left, right) => getTimestamp(right.updatedAt) - getTimestamp(left.updatedAt));
};

export const StandaloneApp: React.FC = () => {
	const desktopRuntime = isDesktopRuntime();
	const setToolbarSettings = useSetAtom(settingsAtom);
	const setToolbarPersonalInfo = useSetAtom(personalInfoAtom);
	const setToolbarArticleInfo = useSetAtom(articleInfoAtom);
	const initialRouteProjectId = useMemo(
		() => getProjectIdFromPathname(window.location.pathname),
		[]
	);
	const initialProjectState = useMemo(() => createGuestProjectState(), []);
	const initialActiveProject = useMemo(
		() => initialProjectState.projects.find((project) => project.id === initialProjectState.activeProjectId)
			|| initialProjectState.projects[0],
		[initialProjectState]
	);
	const [projects, setProjects] = useState<StandaloneProject[]>(initialProjectState.projects);
	const [activeProjectId, setActiveProjectId] = useState(initialProjectState.activeProjectId);
	const [markdown, setMarkdown] = useState(() => initialActiveProject.markdown);
	const [settings, setSettings] = useState<ViteReactSettings>(() =>
		mergeSettingsWithProject(defaultSettings, initialActiveProject)
	);
	const [personalInfo, setPersonalInfo] = useState<PersonalInfo>(() => ({
		...defaultPersonalInfo,
		...initialActiveProject.personalInfo
	}));
	const [articleInfo, setArticleInfo] = useState<ArticleInfoData>(() => ({
		...defaultArticleInfo,
		...initialActiveProject.articleInfo
	}));
	const [editorWidth, setEditorWidth] = useState(() =>
		readStoredNumber(EDITOR_WIDTH_STORAGE_KEY, getInitialEditorWidth())
	);
	const [editorHeight, setEditorHeight] = useState(() =>
		readStoredNumber(EDITOR_HEIGHT_STORAGE_KEY, getInitialEditorHeight())
	);
	const [projectListWidth, setProjectListWidth] = useState(() =>
		clamp(
			readStoredNumber(PROJECT_LIST_WIDTH_STORAGE_KEY, PROJECT_LIST_WIDTH),
			PROJECT_LIST_MIN_WIDTH,
			PROJECT_LIST_MAX_WIDTH
		)
	);
	const [projectListHeight, setProjectListHeight] = useState(() =>
		clamp(
			readStoredNumber(PROJECT_LIST_HEIGHT_STORAGE_KEY, PROJECT_LIST_MOBILE_HEIGHT),
			PROJECT_LIST_MIN_HEIGHT,
			PROJECT_LIST_MAX_HEIGHT
		)
	);
	const [isWideLayout, setIsWideLayout] = useState(() =>
		typeof window === 'undefined' ? true : window.matchMedia('(min-width: 1024px)').matches
	);
	const [, setLovstudioSyncError] = useState<string | null>(null);
	const [workspaceView, setWorkspaceView] = useState<StandaloneWorkspaceView>('editor');
	const [isCreatingBlankProject, setIsCreatingBlankProject] = useState(false);
	const [isCreatingProjectWithQuota, setIsCreatingProjectWithQuota] = useState(false);
	const [creditBalance, setCreditBalance] = useState<number | null>(null);
	const [cloudProjectCount, setCloudProjectCount] = useState<number | null>(null);
	const [isDraggingDocument, setIsDraggingDocument] = useState(false);
	const [pdfImportProgress, setPdfImportProgress] = useState<PdfImportProgress | null>(null);
	const [sourceFileUrls, setSourceFileUrls] = useState<Record<string, string>>({});
	const [localAssetUrls, setLocalAssetUrls] = useState<Record<string, string>>({});
	const [assetTaskProgress, setAssetTaskProgress] = useState<AssetTaskProgress | null>(null);
	const [assetMenuOpen, setAssetMenuOpen] = useState(false);
	const [libraryOpen, setLibraryOpen] = useState(() => /^\/components\/?$/.test(window.location.pathname));
	const [isSourcePdfOpen, setIsSourcePdfOpen] = useState(false);
	const [documentTemplatePreview, setDocumentTemplatePreview] = useState<DocumentTemplatePreviewState | null>(null);
	const [themeTemplatePreview, setThemeTemplatePreview] = useState<DocumentTemplatePreviewState | null>(null);
	const [cloudConfigPromptOpen, setCloudConfigPromptOpen] = useState(false);
	const [guestLoginPromptOpen, setGuestLoginPromptOpen] = useState(false);
	const [guestHasChanges, setGuestHasChanges] = useState(false);
	const [documentTitleDraft, setDocumentTitleDraft] = useState(() =>
		initialActiveProject.title || getProjectTitle(initialActiveProject.markdown)
	);

	const editorRef = useRef<HTMLTextAreaElement>(null);
	const insertComponent = (template: string) => {
		const position = editorRef.current?.selectionEnd ?? markdown.length;
		const frontmatter = markdown.match(/^---\r?\n[\s\S]*?\n---(?:\r?\n|$)/)?.[0];
		const at = frontmatter && position < frontmatter.length ? markdown.length : position;
		const prefix = markdown.slice(0, at);
		const addition = (prefix && !prefix.endsWith('\n\n') ? (prefix.endsWith('\n') ? '\n' : '\n\n') : '') + template + '\n\n';
		setWorkspaceView('editor');
		setMarkdown(prefix + addition + markdown.slice(at));
		requestAnimationFrame(() => {
			const editor = editorRef.current;
			editor?.focus();
			editor?.setSelectionRange(at + addition.length, at + addition.length);
		});
	};
	const markdownRef = useRef(markdown);
	const settingsRef = useRef(settings);
	const projectsRef = useRef(projects);
	const activeProjectIdRef = useRef(activeProjectId);
	const pendingRouteProjectIdRef = useRef(
		initialRouteProjectId && initialRouteProjectId !== activeProjectId
			? initialRouteProjectId
			: null
	);
	const layoutRef = useRef<HTMLDivElement>(null);
	const themePreviewPanelRef = useRef<HTMLDivElement>(null);
	const themePreviewFrameRef = useRef<HTMLIFrameElement>(null);
	const openDocumentInputRef = useRef<HTMLInputElement>(null);
	const assetFileInputRef = useRef<HTMLInputElement>(null);
	const assetFolderInputRef = useRef<HTMLInputElement>(null);
	const isResizingRef = useRef(false);
	const isProjectListResizingRef = useRef(false);
	const blankProjectCreateLockRef = useRef(false);
	const projectCreateLockRef = useRef(false);
	const pdfImportLockRef = useRef(false);
	const assetTaskLockRef = useRef(false);
	const documentDragDepthRef = useRef(0);
	const loadedLovstudioUserRef = useRef<string | null>(null);
	const syncInFlightRef = useRef<string | null>(null);
	const syncTimerRef = useRef<number | null>(null);
	const guestTrackingReadyRef = useRef(false);
	const activeProject = useMemo(
		() => projects.find((project) => project.id === activeProjectId) || projects[0],
		[activeProjectId, projects]
	);
	const activeSourceDocument = activeProject?.sourceDocument;
	const activeLocalAssets = useMemo(
		() => activeProject?.localAssets || [],
		[activeProject?.localAssets]
	);
	const libraryAssets = useMemo(() => {
		const urls = new Map<string, string>();
		for (const asset of activeLocalAssets) {
			const url = localAssetUrls[asset.file.id];
			if (url) urls.set(asset.source, url);
		}
		return urls;
	}, [activeLocalAssets, localAssetUrls]);
	const deferredMarkdown = useDeferredValue(markdown);
	const localAssetReferences = useMemo(
		() => extractMarkdownAssetReferences(deferredMarkdown),
		[deferredMarkdown]
	);
	const activeLocalAssetSources = useMemo(
		() => new Set(activeLocalAssets.map((asset) => asset.source)),
		[activeLocalAssets]
	);
	const missingLocalAssetReferences = useMemo(
		() => localAssetReferences.filter((reference) => !activeLocalAssetSources.has(reference.source)),
		[activeLocalAssetSources, localAssetReferences]
	);
	const originalPdfUrl = activeSourceDocument
		? sourceFileUrls[activeSourceDocument.originalFile.id]
		: undefined;
	const {user, profile, isLoading: authLoading, signOut} = useAuth();
	const authUserIdRef = useRef<string | null>(user?.id || null);
	authUserIdRef.current = user?.id || null;
	const freeArticleCountBasis = user ? cloudProjectCount ?? projects.length : projects.length;
	const remainingFreeArticles = Math.max(0, FREE_ARTICLE_LIMIT - freeArticleCountBasis);
	const accountDisplayName = profile?.display_name || user?.user_metadata?.display_name || user?.email || articleInfo.author || personalInfo.name || '未登录';
	const accountMeta = user
		? `${creditBalance === null ? 'Credits 加载中' : `${creditBalance} credits`} · 免费剩余 ${remainingFreeArticles}`
		: '访客内容不会保存';
	const currentDocumentTitle = activeProject?.title || UNTITLED_DOCUMENT_TITLE;
	const isBlankProjectActive = currentDocumentTitle === UNTITLED_DOCUMENT_TITLE && markdown === BLANK_DOCUMENT_MARKDOWN;
	const isNewProjectDisabled = isCreatingBlankProject || isCreatingProjectWithQuota || isBlankProjectActive;
	const isTemplateMarketView = workspaceView === 'template-market';
	const isThemeMarketView = workspaceView === 'theme-market';
	const isMarketView = isTemplateMarketView || isThemeMarketView;
	const logWorkspaceLayout = useCallback((source: string, observedSize?: {width: number; height: number}) => {
		const workspace = layoutRef.current;
		const root = document.getElementById('root');
		const outer = workspace?.parentElement;
		const workspaceRect = workspace?.getBoundingClientRect();
		const rootRect = root?.getBoundingClientRect();
		const outerRect = outer?.getBoundingClientRect();
		const computedStyle = workspace ? window.getComputedStyle(workspace) : null;
		const bodyStyle = window.getComputedStyle(document.body);
		const rootStyle = root ? window.getComputedStyle(root) : null;
		const expectedGap = rootRect && !desktopRuntime
			? Math.max(0, Math.round((rootRect.width - WORKSPACE_MAX_WIDTH_CSS_PX) / 2))
			: 0;
		const actualGapLeft = rootRect && workspaceRect ? Math.round(workspaceRect.left - rootRect.left) : null;
		const actualGapRight = rootRect && workspaceRect ? Math.round(rootRect.right - workspaceRect.right) : null;
		const centerDelta = rootRect && workspaceRect
			? Math.round((workspaceRect.left + workspaceRect.width / 2) - (rootRect.left + rootRect.width / 2))
			: null;

		const debugPayload = {
			source,
			viewport: {
				innerWidth: window.innerWidth,
				documentClientWidth: document.documentElement.clientWidth,
				bodyClientWidth: document.body.clientWidth,
				documentScrollWidth: document.documentElement.scrollWidth,
				bodyScrollWidth: document.body.scrollWidth,
				visualViewportWidth: window.visualViewport?.width ?? null,
				devicePixelRatio: window.devicePixelRatio
			},
			rootRect: toDebugRect(rootRect),
			outerRect: toDebugRect(outerRect),
			workspaceRect: toDebugRect(workspaceRect),
			observedSize: observedSize
				? {width: Math.round(observedSize.width), height: Math.round(observedSize.height)}
				: null,
			computed: computedStyle
				? {
					width: computedStyle.width,
					marginLeft: computedStyle.marginLeft,
					marginRight: computedStyle.marginRight,
					display: computedStyle.display
				}
				: null,
			bodyComputed: {
				width: bodyStyle.width,
				marginLeft: bodyStyle.marginLeft,
				marginRight: bodyStyle.marginRight,
				paddingLeft: bodyStyle.paddingLeft,
				paddingRight: bodyStyle.paddingRight
			},
			rootComputed: rootStyle
				? {
					width: rootStyle.width,
					marginLeft: rootStyle.marginLeft,
					marginRight: rootStyle.marginRight,
					paddingLeft: rootStyle.paddingLeft,
					paddingRight: rootStyle.paddingRight
			}
				: null,
			expected: {
				maxWidthCssPx: desktopRuntime ? null : WORKSPACE_MAX_WIDTH_CSS_PX,
				horizontalGapFromRoot: expectedGap,
				actualGapLeft,
				actualGapRight,
				centerDelta
			},
			layoutState: {
				isWideLayout,
				isMarketView,
				projectListWidth,
				projectListHeight,
				editorWidth,
				editorHeight
			}
		};

		console.log('[DEBUG][StandaloneApp] workspace layout:', debugPayload);
		console.log('[DEBUG][StandaloneApp] workspace layout json:', JSON.stringify(debugPayload));
	}, [desktopRuntime, editorHeight, editorWidth, isMarketView, isWideLayout, projectListHeight, projectListWidth]);

	useEffect(() => {
		markdownRef.current = markdown;
	}, [markdown]);

	useEffect(() => {
		settingsRef.current = settings;
	}, [settings]);

	useEffect(() => {
		setToolbarSettings(settings);
		setToolbarPersonalInfo(personalInfo);
		setToolbarArticleInfo(articleInfo);
	}, [articleInfo, personalInfo, setToolbarArticleInfo, setToolbarPersonalInfo, setToolbarSettings, settings]);

	useEffect(() => {
		projectsRef.current = projects;
		if (user && loadedLovstudioUserRef.current === user.id) {
			persistAccountProjectState(user.id, projects, activeProjectIdRef.current);
		}
		if (!user && guestTrackingReadyRef.current) setGuestHasChanges(true);
	}, [projects, user]);

	useEffect(() => {
		setDocumentTitleDraft(currentDocumentTitle);
	}, [activeProjectId, currentDocumentTitle]);

	useEffect(() => {
		if (!isCreatingBlankProject) return;
		blankProjectCreateLockRef.current = false;
		setIsCreatingBlankProject(false);
	}, [isCreatingBlankProject, projects.length]);

	useEffect(() => {
		activeProjectIdRef.current = activeProjectId;
		if (user && loadedLovstudioUserRef.current === user.id) {
			localStorage.setItem(
				getAccountStorageKey(ACTIVE_PROJECT_STORAGE_KEY, user.id),
				activeProjectId
			);
		}
		if (!libraryOpen && !pendingRouteProjectIdRef.current) updateProjectRoute(activeProjectId, 'replace');
	}, [activeProjectId, user, libraryOpen]);

	useEffect(() => {
		let disposed = false;
		setSourceFileUrls({});
		setIsSourcePdfOpen(false);
		if (!activeSourceDocument) return () => {
			disposed = true;
		};

		const sourceFiles = getPdfSourceFiles(activeSourceDocument);
		void Promise.all(sourceFiles.map(async (file) => [
			file.id,
			await persistentStorageService.getFileUrl(file)
		] as const)).then((entries) => {
			if (!disposed) setSourceFileUrls(Object.fromEntries(entries));
		}).catch((error) => {
			console.error('读取 PDF 原文件失败:', error);
		});

		return () => {
			disposed = true;
		};
	}, [activeProjectId, activeSourceDocument]);

	useEffect(() => {
		let disposed = false;
		setLocalAssetUrls({});
		if (activeLocalAssets.length === 0) return () => {
			disposed = true;
		};

		void Promise.all(activeLocalAssets.map(async (asset) => [
			asset.file.id,
			await persistentStorageService.getFileUrl(asset.file)
		] as const)).then((entries) => {
			if (!disposed) setLocalAssetUrls(Object.fromEntries(entries));
		}).catch((error) => {
			console.error('读取 Markdown 素材失败:', error);
		});

		return () => {
			disposed = true;
		};
	}, [activeLocalAssets]);

	useEffect(() => {
		const now = new Date().toISOString();
		setProjects((current) => current.map((project) =>
			project.id === activeProjectId
				? {
					...project,
					markdown,
					settings: pickProjectSettings(settings),
					personalInfo,
					articleInfo,
					updatedAt: now
				}
				: project
		));
	}, [activeProjectId, articleInfo, markdown, personalInfo, settings]);

	useEffect(() => {
		if (authLoading) return;
		guestTrackingReadyRef.current = false;
		setGuestHasChanges(false);
		const frame = window.requestAnimationFrame(() => {
			guestTrackingReadyRef.current = !user;
		});
		return () => window.cancelAnimationFrame(frame);
	}, [authLoading, user]);

	useEffect(() => {
		if (user || !guestHasChanges) return;
		const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
			event.preventDefault();
			event.returnValue = '';
		};
		window.addEventListener('beforeunload', warnBeforeLeaving);
		return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
	}, [guestHasChanges, user]);

	useEffect(() => {
		const mediaQuery = window.matchMedia('(min-width: 1024px)');
		const updateLayoutMode = () => setIsWideLayout(mediaQuery.matches);
		updateLayoutMode();
		mediaQuery.addEventListener('change', updateLayoutMode);
		return () => mediaQuery.removeEventListener('change', updateLayoutMode);
	}, []);

	useEffect(() => {
		localStorage.setItem(EDITOR_WIDTH_STORAGE_KEY, String(editorWidth));
	}, [editorWidth]);

	useEffect(() => {
		localStorage.setItem(EDITOR_HEIGHT_STORAGE_KEY, String(editorHeight));
	}, [editorHeight]);

	useEffect(() => {
		localStorage.setItem(PROJECT_LIST_WIDTH_STORAGE_KEY, String(projectListWidth));
	}, [projectListWidth]);

	useEffect(() => {
		localStorage.setItem(PROJECT_LIST_HEIGHT_STORAGE_KEY, String(projectListHeight));
	}, [projectListHeight]);

	useEffect(() => {
		const handleSaveShortcut = (event: KeyboardEvent) => {
			if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 's') return;

			event.preventDefault();
			event.stopPropagation();
			if (event.repeat) return;

			new webAdapter.Notice('文章已自动保存', AUTO_SAVE_NOTICE_TIMEOUT);
		};

		window.addEventListener('keydown', handleSaveShortcut, true);
		return () => window.removeEventListener('keydown', handleSaveShortcut, true);
	}, []);

	useEffect(() => {
		if (!themeTemplatePreview) return;

		const frame = window.requestAnimationFrame(() => {
			themePreviewPanelRef.current?.focus({preventScroll: true});
		});

		return () => window.cancelAnimationFrame(frame);
	}, [themeTemplatePreview]);

	useEffect(() => {
		if (!themeTemplatePreview) return;

		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			setThemeTemplatePreview(null);
		};

		const handlePointerDown = (event: PointerEvent) => {
			const target = event.target as Element | null;
			if (!target) return;
			if (themePreviewPanelRef.current?.contains(target)) return;
			if (target.closest('[data-theme-preview-trigger="true"]')) return;
			setThemeTemplatePreview(null);
		};

		window.addEventListener('keydown', handleKeyDown);
		document.addEventListener('pointerdown', handlePointerDown, true);
		return () => {
			window.removeEventListener('keydown', handleKeyDown);
			document.removeEventListener('pointerdown', handlePointerDown, true);
		};
	}, [themeTemplatePreview]);

	useEffect(() => {
		const frame = window.requestAnimationFrame(() => {
			logWorkspaceLayout('render');
		});
		const handleWindowResize = () => logWorkspaceLayout('window-resize');

		window.addEventListener('resize', handleWindowResize);
		return () => {
			window.cancelAnimationFrame(frame);
			window.removeEventListener('resize', handleWindowResize);
		};
	}, [logWorkspaceLayout]);

	useEffect(() => {
		const container = layoutRef.current;
		if (!container) return;

		const resizeObserver = new ResizeObserver(([entry]) => {
			const {width, height} = entry.contentRect;
			logWorkspaceLayout('resize-observer', {width, height});
			const nextProjectListWidth = clamp(
				projectListWidth,
				PROJECT_LIST_MIN_WIDTH,
				getProjectListMaxWidth(width, isMarketView)
			);
			const nextProjectListHeight = clamp(
				projectListHeight,
				PROJECT_LIST_MIN_HEIGHT,
				getProjectListMaxHeight(height, isMarketView)
			);
			setProjectListWidth((current) =>
				clamp(current, PROJECT_LIST_MIN_WIDTH, getProjectListMaxWidth(width, isMarketView))
			);
			setProjectListHeight((current) =>
				clamp(current, PROJECT_LIST_MIN_HEIGHT, getProjectListMaxHeight(height, isMarketView))
			);
			setEditorWidth((current) =>
				clamp(current, EDITOR_MIN_WIDTH, getEditorMaxWidth(width, nextProjectListWidth))
			);
			setEditorHeight((current) =>
				clamp(current, EDITOR_MIN_HEIGHT, getEditorMaxHeight(height, nextProjectListHeight))
			);
		});

		resizeObserver.observe(container);
		return () => resizeObserver.disconnect();
	}, [isMarketView, logWorkspaceLayout, projectListHeight, projectListWidth]);

	const startProjectListResize = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
		const container = layoutRef.current;
		if (!container) return;

		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		isProjectListResizingRef.current = true;

		const rect = container.getBoundingClientRect();

		const onPointerMove = (moveEvent: PointerEvent) => {
			if (!isProjectListResizingRef.current) return;

			if (isWideLayout) {
				const nextWidth = clamp(
					moveEvent.clientX - rect.left,
					PROJECT_LIST_MIN_WIDTH,
					getProjectListMaxWidth(rect.width, isMarketView)
				);
				setProjectListWidth(nextWidth);
				if (!isMarketView) {
					setEditorWidth((current) => clamp(current, EDITOR_MIN_WIDTH, getEditorMaxWidth(rect.width, nextWidth)));
				}
			} else {
				const nextHeight = clamp(
					moveEvent.clientY - rect.top,
					PROJECT_LIST_MIN_HEIGHT,
					getProjectListMaxHeight(rect.height, isMarketView)
				);
				setProjectListHeight(nextHeight);
				if (!isMarketView) {
					setEditorHeight((current) => clamp(current, EDITOR_MIN_HEIGHT, getEditorMaxHeight(rect.height, nextHeight)));
				}
			}
		};

		const stopResize = () => {
			isProjectListResizingRef.current = false;
			document.body.style.cursor = '';
			document.body.style.userSelect = '';
			window.removeEventListener('pointermove', onPointerMove);
			window.removeEventListener('pointerup', stopResize);
			window.removeEventListener('pointercancel', stopResize);
		};

		document.body.style.cursor = isWideLayout ? 'col-resize' : 'row-resize';
		document.body.style.userSelect = 'none';
		window.addEventListener('pointermove', onPointerMove);
		window.addEventListener('pointerup', stopResize);
		window.addEventListener('pointercancel', stopResize);
	}, [isMarketView, isWideLayout]);

	const startEditorResize = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
		const container = layoutRef.current;
		if (!container) return;

		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		isResizingRef.current = true;

		const rect = container.getBoundingClientRect();

		const onPointerMove = (moveEvent: PointerEvent) => {
			if (!isResizingRef.current) return;

			if (isWideLayout) {
				const nextWidth = moveEvent.clientX - rect.left - projectListWidth - RESIZER_SIZE;
				setEditorWidth(clamp(
					nextWidth,
					EDITOR_MIN_WIDTH,
					getEditorMaxWidth(rect.width, projectListWidth)
				));
			} else {
				const nextHeight = moveEvent.clientY - rect.top - projectListHeight - RESIZER_SIZE;
				setEditorHeight(clamp(
					nextHeight,
					EDITOR_MIN_HEIGHT,
					getEditorMaxHeight(rect.height, projectListHeight)
				));
			}
		};

		const stopResize = () => {
			isResizingRef.current = false;
			document.body.style.cursor = '';
			document.body.style.userSelect = '';
			window.removeEventListener('pointermove', onPointerMove);
			window.removeEventListener('pointerup', stopResize);
			window.removeEventListener('pointercancel', stopResize);
		};

		document.body.style.cursor = isWideLayout ? 'col-resize' : 'row-resize';
		document.body.style.userSelect = 'none';
		window.addEventListener('pointermove', onPointerMove);
		window.addEventListener('pointerup', stopResize);
		window.addEventListener('pointercancel', stopResize);
	}, [isWideLayout, projectListHeight, projectListWidth]);

	const openProject = useCallback((
		project: StandaloneProject,
		navigation: ProjectRouteNavigation = 'push'
	) => {
		const nextPersonalInfo = {
			...defaultPersonalInfo,
			...project.personalInfo
		};
		const nextArticleInfo = {
			...defaultArticleInfo,
			...project.articleInfo
		};
		const projectWithNormalizedData = {
			...project,
			personalInfo: nextPersonalInfo,
			articleInfo: nextArticleInfo
		};
		const nextSettings = mergeSettingsWithProject(settingsRef.current, projectWithNormalizedData);

		activeProjectIdRef.current = project.id;
		pendingRouteProjectIdRef.current = null;
		if (navigation !== 'none') updateProjectRoute(project.id, navigation);
		setActiveProjectId(project.id);
		markdownRef.current = project.markdown;
		settingsRef.current = nextSettings;
		setMarkdown(project.markdown);
		setPersonalInfo(nextPersonalInfo);
		setArticleInfo(nextArticleInfo);
		setSettings(nextSettings);
		setWorkspaceView('editor');
	}, []);

	useEffect(() => {
		const handlePopState = () => {
			const projectId = getProjectIdFromPathname(window.location.pathname);
			const project = projectsRef.current.find((candidate) => candidate.id === projectId);
			if (project) {
				openProject(project, 'none');
				return;
			}

			updateProjectRoute(activeProjectIdRef.current, 'replace');
		};

		window.addEventListener('popstate', handlePopState);
		return () => window.removeEventListener('popstate', handlePopState);
	}, [openProject]);

	const openAuthPage = useCallback(() => {
		const redirect = `${window.location.pathname}${window.location.search}${window.location.hash}`;
		window.location.assign(`/auth?redirect=${encodeURIComponent(redirect)}`);
	}, []);

	const requestLogin = useCallback(() => {
		if (guestHasChanges) {
			setGuestLoginPromptOpen(true);
			return;
		}
		openAuthPage();
	}, [guestHasChanges, openAuthPage]);

	const confirmGuestLogin = useCallback(() => {
		setGuestLoginPromptOpen(false);
		setGuestHasChanges(false);
		window.requestAnimationFrame(openAuthPage);
	}, [openAuthPage]);

	const refreshCreditState = useCallback(async () => {
		if (!user) {
			setCreditBalance(null);
			setCloudProjectCount(null);
			return;
		}

		const [creditsResult, projectsResult] = await Promise.all([
			supabase
				.from('user_credits')
				.select('balance')
				.eq('user_id', user.id)
				.maybeSingle(),
			supabase
				.from('lovpen_projects')
				.select('id', {count: 'exact', head: true})
				.eq('user_id', user.id)
		]);

		if (creditsResult.error) throw creditsResult.error;
		if (projectsResult.error) throw projectsResult.error;
		if (authUserIdRef.current !== user.id) return;

		setCreditBalance(creditsResult.data?.balance ?? 0);
		setCloudProjectCount(projectsResult.count ?? 0);
	}, [user]);

	const createLovstudioProject = useCallback(async (project: StandaloneProject): Promise<StandaloneProject> => {
		if (!user) throw new Error('lovpen_auth_required');

		const {data, error} = await supabase.rpc('create_lovpen_project_with_quota', {
			_id: project.id,
			_title: project.title,
			_markdown: project.markdown,
			_settings: toJsonRecord(project.settings),
			_personal_info: toJsonRecord(project.personalInfo),
			_article_info: toJsonRecord(project.articleInfo),
			_created_at: project.createdAt,
			_updated_at: project.updatedAt
		});

		if (error) throw error;

		const savedProject = data ? projectFromLovstudioRow(data as LovstudioProjectRow) : null;
		if (!savedProject) throw new Error('Lovstudio 新建文档失败');
		return {
			...savedProject,
			sourceDocument: project.sourceDocument,
			sourceMarkdownPath: project.sourceMarkdownPath,
			localAssets: project.localAssets
		};
	}, [user]);

	const createProject = useCallback(async (projectInput?: {
		title?: string;
		markdown?: string;
		settings?: Partial<ViteReactSettings>;
		sourceDocument?: StandalonePdfSourceDocument;
		sourceMarkdownPath?: string;
		localAssets?: MarkdownLocalAsset[];
	}): Promise<StandaloneProject | null> => {
		if (projectCreateLockRef.current) return null;
		const projectUserId = user?.id || null;
		if (authUserIdRef.current !== projectUserId) return null;

		projectCreateLockRef.current = true;
		setIsCreatingProjectWithQuota(true);

		try {
			const project = createStandaloneProject({
				title: projectInput?.title,
				markdown: projectInput?.markdown,
				settings: {
					...pickProjectSettings(settingsRef.current),
					...(projectInput?.settings || {})
				},
				personalInfo,
				articleInfo: defaultArticleInfo,
				sourceDocument: projectInput?.sourceDocument,
				sourceMarkdownPath: projectInput?.sourceMarkdownPath,
				localAssets: projectInput?.localAssets
			});

			if (!user && projectsRef.current.length >= FREE_ARTICLE_LIMIT) {
				new webAdapter.Notice(`免费 ${FREE_ARTICLE_LIMIT} 篇文章额度已用完，请登录后使用 credits 新建文章`);
				requestLogin();
				return null;
			}

			if (user) {
				const savedProject = await createLovstudioProject(project);
				if (authUserIdRef.current !== projectUserId) return null;
				setProjects((current) => [savedProject, ...current]);
				openProject(savedProject);
				setLovstudioSyncError(null);
				await refreshCreditState();
				return savedProject;
			}

			setProjects((current) => [project, ...current]);
			openProject(project);
			return project;
		} catch (error) {
			const message = getLovpenProjectCreateErrorMessage(error);
			setLovstudioSyncError(message);
			new webAdapter.Notice(message);
			return null;
		} finally {
			projectCreateLockRef.current = false;
			setIsCreatingProjectWithQuota(false);
		}
	}, [createLovstudioProject, openProject, personalInfo, refreshCreditState, requestLogin, user]);

	const createBlankProject = useCallback(async () => {
		if (blankProjectCreateLockRef.current) return;
		if (currentDocumentTitle === UNTITLED_DOCUMENT_TITLE && markdownRef.current === BLANK_DOCUMENT_MARKDOWN) return;

		blankProjectCreateLockRef.current = true;
		setIsCreatingBlankProject(true);
		try {
			await createProject({
				title: UNTITLED_DOCUMENT_TITLE,
				markdown: BLANK_DOCUMENT_MARKDOWN
			});
		} finally {
			blankProjectCreateLockRef.current = false;
			setIsCreatingBlankProject(false);
		}
	}, [createProject, currentDocumentTitle]);

	const persistResolvedMarkdownAssets = useCallback(async (
		markdownContent: string,
		markdownPath: string,
		files: MarkdownImportFile[],
		existingAssets: MarkdownLocalAsset[] = []
	): Promise<MarkdownLocalAsset[]> => {
		const references = extractMarkdownAssetReferences(markdownContent);
		const existingSources = new Set(existingAssets.map((asset) => asset.source));
		const unresolvedReferences = references.filter((reference) => !existingSources.has(reference.source));
		const resolvedFiles = resolveMarkdownAssetFiles(unresolvedReferences, files, markdownPath);
		const referencesToStore = unresolvedReferences.filter((reference) => resolvedFiles.has(reference.source));
		if (referencesToStore.length === 0) return existingAssets;
		if (assetTaskLockRef.current) return existingAssets;
		assetTaskLockRef.current = true;

		const storedByInput = new Map<File, PersistentFile>();
		const importedAssets: MarkdownLocalAsset[] = [];
		try {
			for (let index = 0; index < referencesToStore.length; index++) {
				const reference = referencesToStore[index];
				const input = resolvedFiles.get(reference.source)!;
				setAssetTaskProgress({
					stage: 'importing',
					current: index,
					total: referencesToStore.length,
					label: input.file.name
				});
				let storedFile = storedByInput.get(input.file);
				if (!storedFile) {
					storedFile = await persistentStorageService.saveFile(input.file);
					storedByInput.set(input.file, storedFile);
				}
				const dimensions = await getImageDimensions(input.file);
				importedAssets.push({
					source: reference.source,
					kind: reference.kind,
					file: storedFile,
					...dimensions
				});
				setAssetTaskProgress({
					stage: 'importing',
					current: index + 1,
					total: referencesToStore.length,
					label: input.file.name
				});
				if ((index + 1) % 4 === 0) {
					await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
				}
			}
			return [...existingAssets, ...importedAssets];
		} finally {
			assetTaskLockRef.current = false;
			setAssetTaskProgress(null);
		}
	}, []);

	const uploadProjectAssets = useCallback(async (
		projectId: string,
		assets: MarkdownLocalAsset[],
		sourceMarkdown: string
	) => {
		const assetUserId = authUserIdRef.current;
		const cloudStorage = settingsRef.current.cloudStorage;
		if (!cloudStorage || !isCloudConfigComplete(cloudStorage)) {
			setCloudConfigPromptOpen(true);
			return;
		}

		const referencedSources = new Set(
			extractMarkdownAssetReferences(sourceMarkdown).map((reference) => reference.source)
		);
		const assetsToUpload = assets.filter((asset) => referencedSources.has(asset.source) && !asset.cloudUrl);
		if (assetsToUpload.length === 0) {
			new webAdapter.Notice('当前文档没有待上传的本地素材');
			return;
		}
		if (assetTaskLockRef.current) return;
		assetTaskLockRef.current = true;

		const uploadedImages: Awaited<ReturnType<typeof uploadToQiniu>>[] = [];
		const uploadedAssets: MarkdownLocalAsset[] = [];
		let uploadError: unknown = null;
		try {
			for (let index = 0; index < assetsToUpload.length; index++) {
				const asset = assetsToUpload[index];
				setAssetTaskProgress({
					stage: 'uploading',
					current: index,
					total: assetsToUpload.length,
					label: asset.file.name
				});
				try {
					const fileUrl = await persistentStorageService.getFileUrl(asset.file);
					const blob = await (await fetch(fileUrl)).blob();
					const file = new File([blob], asset.file.name, {type: asset.file.type || blob.type});
					const uploaded = await uploadToQiniu(file, cloudStorage);
					uploadedImages.push(uploaded);
					uploadedAssets.push({...asset, cloudUrl: uploaded.url});
				} catch (error) {
					uploadError = error;
					break;
				}
				setAssetTaskProgress({
					stage: 'uploading',
					current: index + 1,
					total: assetsToUpload.length,
					label: asset.file.name
				});
			}

			if (uploadedAssets.length > 0) {
				if (authUserIdRef.current !== assetUserId) return;
				const uploadedBySource = new Map(uploadedAssets.map((asset) => [asset.source, asset]));
				const nextAssets = assets.map((asset) => uploadedBySource.get(asset.source) || asset);
				const nextMarkdown = replaceMarkdownAssetsWithCloudUrls(sourceMarkdown, uploadedAssets);
				setProjects((current) => current.map((project) => project.id === projectId
					? {...project, markdown: nextMarkdown, localAssets: nextAssets, updatedAt: new Date().toISOString()}
					: project
				));
				if (activeProjectIdRef.current === projectId) {
					markdownRef.current = nextMarkdown;
					setMarkdown(nextMarkdown);
				}
				saveUploadedImages([...uploadedImages, ...getUploadedImages()]);
			}
			if (uploadError) {
				const message = uploadError instanceof Error ? uploadError.message : '素材上传失败';
				new webAdapter.Notice(uploadedAssets.length > 0
					? `已上传 ${uploadedAssets.length} 个素材，其余未上传：${message}`
					: message
				);
			} else {
				new webAdapter.Notice(`已上传 ${uploadedAssets.length} 个素材，文档已可云端使用`);
			}
		} catch (error) {
			new webAdapter.Notice(error instanceof Error ? error.message : '素材上传失败');
		} finally {
			assetTaskLockRef.current = false;
			setAssetTaskProgress(null);
		}
	}, []);

	const attachAssetsToActiveProject = useCallback(async (files: File[]) => {
		if (files.length === 0) return;
		const assetUserId = authUserIdRef.current;
		try {
			const projectId = activeProjectIdRef.current;
			const project = projectsRef.current.find((candidate) => candidate.id === projectId);
			if (!project) return;
			const importFiles = files.map<MarkdownImportFile>((file) => ({
				file,
				relativePath: file.webkitRelativePath || file.name
			}));
			const nextAssets = await persistResolvedMarkdownAssets(
				markdownRef.current,
				'',
				importFiles,
				project.localAssets || []
			);
			if (authUserIdRef.current !== assetUserId) return;
			setProjects((current) => current.map((candidate) => candidate.id === projectId
				? {...candidate, localAssets: nextAssets, updatedAt: new Date().toISOString()}
				: candidate
			));

			const remaining = extractMarkdownAssetReferences(markdownRef.current)
				.filter((reference) => !nextAssets.some((asset) => asset.source === reference.source));
			new webAdapter.Notice(remaining.length > 0
				? `已导入 ${nextAssets.length - (project.localAssets?.length || 0)} 个素材，仍缺少 ${remaining.length} 个`
				: '本地素材已全部导入');
			if (settingsRef.current.cloudStorage?.autoUploadLocalAssets) {
				await uploadProjectAssets(projectId, nextAssets, markdownRef.current);
			}
		} catch (error) {
			setAssetTaskProgress(null);
			new webAdapter.Notice(error instanceof Error ? error.message : '导入素材失败');
		}
	}, [persistResolvedMarkdownAssets, uploadProjectAssets]);

	const openDocumentFiles = useCallback(async (files: File[]) => {
		const file = files.find((candidate) => /\.(md|markdown|pdf)$/i.test(candidate.name));
		if (!file) {
			new webAdapter.Notice('请选择 Markdown 或 PDF 文档');
			return;
		}
		const isMarkdownFile = /\.(md|markdown)$/i.test(file.name);
		const isPdfFile = /\.pdf$/i.test(file.name);
		if (!isMarkdownFile && !isPdfFile) {
			new webAdapter.Notice('请选择 Markdown 或 PDF 文档');
			return;
		}

		if (isPdfFile) {
			if (pdfImportLockRef.current) return;
			pdfImportLockRef.current = true;
			const persistedFiles: PersistentFile[] = [];

			try {
				setPdfImportProgress({stage: 'loading', currentPage: 0, totalPages: 0});
				const result = await convertPdfFile(file, setPdfImportProgress);
				setPdfImportProgress({
					stage: 'storing',
					currentPage: result.pageCount,
					totalPages: result.pageCount
				});

				const sourcePdf = file.type === 'application/pdf'
					? file
					: new File([file], file.name, {type: 'application/pdf'});
				const originalFile = await persistentStorageService.saveProjectFile(sourcePdf);
				persistedFiles.push(originalFile);
				const visualPages: PersistedPdfVisualPage[] = [];
				for (const page of result.visualPages) {
					const storedFile = await persistentStorageService.saveProjectFile(page.file);
					persistedFiles.push(storedFile);
					visualPages.push({
						pageNumber: page.pageNumber,
						file: storedFile,
						width: page.width,
						height: page.height
					});
				}
				const fileTitle = file.name.replace(/\.pdf$/i, '') || 'PDF 文档';
				const sourceDocument: StandalonePdfSourceDocument = {
					type: 'pdf',
					originalFile,
					visualPages,
					pageCount: result.pageCount,
					importedAt: new Date().toISOString()
				};
				const project = await createProject({
					title: fileTitle,
					markdown: composePdfMarkdown(result.markdown, fileTitle, visualPages),
					sourceDocument
				});
				if (!project) {
					await Promise.all(persistedFiles.map((storedFile) =>
						persistentStorageService.deleteProjectFile(storedFile)
					));
					return;
				}

				new webAdapter.Notice(`PDF 已转为 Markdown: ${file.name}`);
			} catch (error) {
				try {
					await Promise.all(persistedFiles.map((storedFile) =>
						persistentStorageService.deleteProjectFile(storedFile)
					));
				} catch (cleanupError) {
					console.error('清理 PDF 导入文件失败:', cleanupError);
				}
				new webAdapter.Notice(error instanceof Error ? error.message : 'PDF 转换失败');
			} finally {
				pdfImportLockRef.current = false;
				setPdfImportProgress(null);
			}
			return;
		}

		try {
			const fileMarkdown = await file.text();
			const fileTitle = file.name.replace(/\.(md|markdown)$/i, '');
			const importFiles = files
				.filter((candidate) => candidate !== file)
				.map<MarkdownImportFile>((candidate) => ({
					file: candidate,
					relativePath: candidate.webkitRelativePath || candidate.name
				}));
			const markdownPath = file.webkitRelativePath || file.name;
			const localAssets = await persistResolvedMarkdownAssets(fileMarkdown, markdownPath, importFiles);
			const project = await createProject({
				title: fileTitle,
				markdown: fileMarkdown,
				localAssets
			});
			if (project) {
				const totalDependencies = extractMarkdownAssetReferences(fileMarkdown).length;
				const missingCount = Math.max(0, totalDependencies - localAssets.length);
				new webAdapter.Notice(missingCount > 0
					? `已打开 ${file.name}，${localAssets.length} 个素材已入库，仍缺少 ${missingCount} 个`
					: totalDependencies > 0
						? `已打开 ${file.name}，${localAssets.length} 个素材已入库`
						: `已打开文档: ${file.name}`
				);
				if (missingCount > 0) setAssetMenuOpen(true);
				if (localAssets.length > 0 && settingsRef.current.cloudStorage?.autoUploadLocalAssets) {
					await uploadProjectAssets(project.id, localAssets, fileMarkdown);
				}
			}
		} catch (error) {
			new webAdapter.Notice(error instanceof Error ? error.message : '打开文档失败');
		}
	}, [createProject, persistResolvedMarkdownAssets, uploadProjectAssets]);

	const openDesktopDocumentPath = useCallback(async (path: string) => {
		if (/\.pdf$/i.test(path)) {
			try {
				const file = await readDesktopPdf(path);
				await openDocumentFiles([file]);
			} catch (error) {
				new webAdapter.Notice(error instanceof Error ? error.message : '打开 PDF 失败');
			}
			return;
		}
		if (!/\.(?:md|markdown)$/i.test(path)) {
			new webAdapter.Notice('请选择 Markdown 或 PDF 文档');
			return;
		}
		if (assetTaskLockRef.current) return;

		assetTaskLockRef.current = true;
		setAssetTaskProgress({stage: 'importing', current: 0, total: 1, label: '正在分析文档依赖'});
		let importedProject: StandaloneProject | null = null;
		let importedAssets: MarkdownLocalAsset[] = [];
		let importedMarkdown = '';
		try {
			const bundle = await importDesktopMarkdown(path, (progress) => {
				setAssetTaskProgress({
					stage: 'importing',
					current: progress.current,
					total: Math.max(1, progress.total),
					label: progress.label
				});
			});
			importedAssets = bundle.assets;
			importedMarkdown = bundle.markdown;
			importedProject = await createProject({
				title: bundle.name.replace(/\.(?:md|markdown)$/i, ''),
				markdown: bundle.markdown,
				sourceMarkdownPath: bundle.sourcePath,
				localAssets: bundle.assets
			});
			if (!importedProject) return;

			const dependencyCount = bundle.assets.length + bundle.missingSources.length;
			new webAdapter.Notice(bundle.missingSources.length > 0
				? `已打开 ${bundle.name}，${bundle.assets.length} 个素材已入库，仍缺少 ${bundle.missingSources.length} 个`
				: dependencyCount > 0
					? `已打开 ${bundle.name}，${bundle.assets.length} 个素材已自动入库`
					: `已打开文档: ${bundle.name}`
			);
			if (bundle.missingSources.length > 0) setAssetMenuOpen(true);
		} catch (error) {
			new webAdapter.Notice(error instanceof Error ? error.message : '打开文档失败');
		} finally {
			assetTaskLockRef.current = false;
			setAssetTaskProgress(null);
		}

		if (
			importedProject &&
			importedAssets.length > 0 &&
			settingsRef.current.cloudStorage?.autoUploadLocalAssets
		) {
			await uploadProjectAssets(importedProject.id, importedAssets, importedMarkdown);
		}
	}, [createProject, openDocumentFiles, uploadProjectAssets]);

	const openDocumentPicker = useCallback(async () => {
		if (!isDesktopRuntime()) {
			openDocumentInputRef.current?.click();
			return;
		}
		try {
			const path = await pickDesktopDocumentPath();
			if (path) await openDesktopDocumentPath(path);
		} catch (error) {
			new webAdapter.Notice(error instanceof Error ? error.message : '打开文件选择器失败');
		}
	}, [openDesktopDocumentPath]);

	const refreshDesktopMarkdownAssets = useCallback(async (
		projectId: string,
		sourcePath: string,
		markdownContent: string
	) => {
		const assetUserId = authUserIdRef.current;
		if (assetTaskLockRef.current) return;
		assetTaskLockRef.current = true;
		setAssetTaskProgress({stage: 'importing', current: 0, total: 1, label: '正在分析粘贴内容'});
		let nextAssets: MarkdownLocalAsset[] = [];
		try {
			const bundle = await importDesktopMarkdownDependencies(sourcePath, markdownContent, (progress) => {
				setAssetTaskProgress({
					stage: 'importing',
					current: progress.current,
					total: Math.max(1, progress.total),
					label: progress.label
				});
			});
			if (authUserIdRef.current !== assetUserId) return;
			const currentProject = projectsRef.current.find((project) => project.id === projectId);
			const currentAssets = new Map(
				(currentProject?.localAssets || []).map((asset) => [asset.source, asset])
			);
			nextAssets = bundle.assets.map((asset) => ({
				...asset,
				cloudUrl: currentAssets.get(asset.source)?.cloudUrl
			}));
			setProjects((current) => current.map((project) => project.id === projectId
				? {...project, localAssets: nextAssets, updatedAt: new Date().toISOString()}
				: project
			));
			new webAdapter.Notice(bundle.missingSources.length > 0
				? `已自动导入 ${nextAssets.length} 个素材，仍缺少 ${bundle.missingSources.length} 个`
				: `已自动导入 ${nextAssets.length} 个素材`
			);
			if (bundle.missingSources.length > 0) setAssetMenuOpen(true);
		} catch (error) {
			new webAdapter.Notice(error instanceof Error ? error.message : '粘贴素材分析失败');
		} finally {
			assetTaskLockRef.current = false;
			setAssetTaskProgress(null);
		}

		if (nextAssets.length > 0 && settingsRef.current.cloudStorage?.autoUploadLocalAssets) {
			await uploadProjectAssets(projectId, nextAssets, markdownContent);
		}
	}, [uploadProjectAssets]);

	useEffect(() => {
		if (!isDesktopRuntime()) return;
		let disposed = false;
		let disconnect: (() => void) | undefined;
		void connectDesktopDocumentDrop({
			onDrop: (path) => void openDesktopDocumentPath(path),
			onHoverChange: setIsDraggingDocument
		}).then((unsubscribe) => {
			if (disposed) unsubscribe();
			else disconnect = unsubscribe;
		});
		return () => {
			disposed = true;
			disconnect?.();
		};
	}, [openDesktopDocumentPath]);

	const handleDocumentDragEnter = useCallback((event: React.DragEvent<HTMLDivElement>) => {
		if (!event.dataTransfer.types.includes('Files')) return;
		event.preventDefault();
		documentDragDepthRef.current += 1;
		setIsDraggingDocument(true);
	}, []);

	const handleDocumentDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
		if (!event.dataTransfer.types.includes('Files')) return;
		event.preventDefault();
		event.dataTransfer.dropEffect = 'copy';
	}, []);

	const handleDocumentDragLeave = useCallback((event: React.DragEvent<HTMLDivElement>) => {
		event.preventDefault();
		documentDragDepthRef.current = Math.max(0, documentDragDepthRef.current - 1);
		if (documentDragDepthRef.current === 0) {
			setIsDraggingDocument(false);
		}
	}, []);

	const handleDocumentDrop = useCallback((event: React.DragEvent<HTMLDivElement>) => {
		if (event.dataTransfer.files.length === 0) return;
		event.preventDefault();
		documentDragDepthRef.current = 0;
		setIsDraggingDocument(false);
		void openDocumentFiles(Array.from(event.dataTransfer.files));
	}, [openDocumentFiles]);

	const commitDocumentTitle = useCallback((title: string) => {
		const nextTitle = normalizeDocumentTitle(title);
		setDocumentTitleDraft(nextTitle);
		setProjects((current) => current.map((project) =>
			project.id === activeProjectId
				? {
					...project,
					title: nextTitle,
					updatedAt: new Date().toISOString()
				}
				: project
		));
	}, [activeProjectId]);

	const openLovpenSection = useCallback((section: string) => {
		window.dispatchEvent(new CustomEvent('lovpen-open-section', {detail: {section}}));
	}, []);

	const openTemplateMarket = useCallback(() => {
		setWorkspaceView('template-market');
	}, []);

	const openThemeMarket = useCallback(() => {
		setWorkspaceView('theme-market');
	}, []);

	const installThemeFromMarket = useCallback(async (template: Template) => {
		const installedThemeId = `installed-${template.id}`;
		const installedKits = await persistentStorageService.getTemplateKits();
		const isInstalled = installedKits.some((kit) => {
			const config = kit.configData as Partial<Template> | undefined;
			return config?.id === installedThemeId;
		});

		if (isInstalled) {
			new webAdapter.Notice(`主题已安装: ${template.name}`);
			return;
		}

		await persistentStorageService.saveTemplateKit({
			...template,
			id: installedThemeId,
			builtIn: false,
			tags: [...(template.tags || [])]
		}, template.name);
		new webAdapter.Notice(`已安装主题: ${template.name}`);
	}, []);

	const cloneThemeFromMarket = useCallback(async (template: Template) => {
		const clonedTheme: Template = {
			...template,
			id: `${template.id}-clone-${Date.now()}`,
			name: `${template.name} 副本`,
			builtIn: false,
			tags: [...(template.tags || []), '自定义']
		};

		await persistentStorageService.saveTemplateKit(clonedTheme, clonedTheme.name);
		new webAdapter.Notice(`已克隆主题: ${clonedTheme.name}`);
	}, []);

	const createProjectFromDocumentTemplate = useCallback(async (template: StandaloneDocumentTemplate) => {
		const project = await createProject({
			title: template.name,
			markdown: template.markdown
		});
		if (project) {
			new webAdapter.Notice(`已用模板创建文档: ${template.name}`);
		}
	}, [createProject]);

	const deleteProject = useCallback((projectId: string) => {
		if (projects.length <= 1) {
			new webAdapter.Notice('至少保留一个文档');
			return;
		}

		const projectIndex = projects.findIndex((project) => project.id === projectId);
		const projectToDelete = projects[projectIndex];
		const nextProjects = projects.filter((project) => project.id !== projectId);
		setProjects(nextProjects);
		const sourceFiles = getPdfSourceFiles(projectToDelete?.sourceDocument);
		if (sourceFiles.length > 0) {
			void Promise.all(sourceFiles.map((file) =>
				persistentStorageService.deleteProjectFile(file)
			)).catch((error) => console.error('删除 PDF 原文件失败:', error));
		}

		if (projectId === activeProjectId) {
			openProject(
				nextProjects[Math.min(projectIndex, nextProjects.length - 1)] || nextProjects[0],
				'replace'
			);
		}

		if (user && loadedLovstudioUserRef.current === user.id) {
			void supabase
				.from('lovpen_projects')
				.delete()
				.eq('id', projectId)
				.eq('user_id', user.id)
				.then(({error}) => {
					if (!error) return;
					const message = error.message || 'Lovstudio 删除失败';
					setLovstudioSyncError(message);
					new webAdapter.Notice(message);
				});
		}
	}, [activeProjectId, openProject, projects, user]);

	const getCurrentProjects = useCallback((touchActiveProject = false): StandaloneProject[] => {
		const now = new Date().toISOString();
		return projectsRef.current.map((project) =>
			project.id === activeProjectId
				? {
					...project,
					markdown: markdownRef.current,
					settings: pickProjectSettings(settingsRef.current),
					personalInfo,
					articleInfo,
					updatedAt: touchActiveProject ? now : project.updatedAt
				}
				: project
		);
	}, [activeProjectId, articleInfo, personalInfo]);

	const saveProjectsToLovstudio = useCallback(async (projectsToSave: StandaloneProject[]) => {
		if (!user || projectsToSave.length === 0) return;
		const syncUserId = user.id;

		const syncedProjects = projectsToSave.filter((project) => project.lovstudioSyncedAt);
		const newProjects = projectsToSave.filter((project) => !project.lovstudioSyncedAt);
		const savedRows: LovstudioProjectRow[] = [];

		if (syncedProjects.length) {
			const {data, error} = await supabase
				.from('lovpen_projects')
				.upsert(syncedProjects.map((project) => projectToLovstudioRow(project, user.id)), {onConflict: 'id'})
				.select();

			if (error) throw error;
			savedRows.push(...((data || []) as LovstudioProjectRow[]));
		}

		for (const project of newProjects) {
			const savedProject = await createLovstudioProject(project);
			savedRows.push(projectToLovstudioRow(savedProject, user.id) as LovstudioProjectRow);
		}
		if (authUserIdRef.current !== syncUserId) return;

		const syncedAtById = new Map(savedRows.map((row) => [row.id, row.updated_at]));
		setProjects((current) => current.map((project) => {
			const syncedAt = syncedAtById.get(project.id);
			return syncedAt ? {...project, lovstudioSyncedAt: syncedAt} : project;
		}));
		setLovstudioSyncError(null);
		await refreshCreditState();
	}, [createLovstudioProject, refreshCreditState, user]);

	const loadProjectsFromLovstudio = useCallback(async (): Promise<StandaloneProject[]> => {
		if (!user) return [];

		const {data, error} = await supabase
			.from('lovpen_projects')
			.select('*')
			.eq('user_id', user.id)
			.order('updated_at', {ascending: false});

		if (error) throw error;
		return (data || [])
			.map(projectFromLovstudioRow)
			.filter((project): project is StandaloneProject => Boolean(project));
	}, [user]);

	const syncProjectsWithLovstudio = useCallback(async () => {
		if (!user || syncInFlightRef.current === user.id) return;
		const syncUserId = user.id;
		syncInFlightRef.current = syncUserId;
		setLovstudioSyncError(null);
		try {
			const isInitialAccountLoad = loadedLovstudioUserRef.current !== user.id;
			const storedState = isInitialAccountLoad ? loadAccountProjectState(user.id) : null;
			const accountSeedState = storedState || createGuestProjectState();
			const localProjects = isInitialAccountLoad
				? storedState?.projects || []
				: getCurrentProjects(false);
			if (isInitialAccountLoad) {
				persistentStorageService.setDataOwner(user.id);
				setUploadedImagesOwner(user.id);
				setAtomStorageOwner(user.id);
				settingsRef.current = loadAccountSettings(user.id);
				loadedLovstudioUserRef.current = user.id;
				setProjects(accountSeedState.projects);
				openProject(
					accountSeedState.projects.find((project) => project.id === accountSeedState.activeProjectId)
						|| accountSeedState.projects[0],
					'replace'
				);
			}
			const remoteProjects = await loadProjectsFromLovstudio();
			if (authUserIdRef.current !== syncUserId) return;
			const mergedProjects = mergeProjectsByUpdatedAt(localProjects, remoteProjects);
			const nextProjects = mergedProjects.length ? mergedProjects : accountSeedState.projects;
			const pendingRouteProjectId = pendingRouteProjectIdRef.current;
			const nextActiveProject = (
				pendingRouteProjectId
					? nextProjects.find((project) => project.id === pendingRouteProjectId)
					: undefined
			) || nextProjects.find((project) => project.id === storedState?.activeProjectId)
				|| (isInitialAccountLoad ? undefined : nextProjects.find((project) => project.id === activeProjectId))
				|| nextProjects[0];

			setProjects(nextProjects);
			if (nextActiveProject) {
				openProject(nextActiveProject, 'replace');
			}
			await saveProjectsToLovstudio(nextProjects);
		} catch (error) {
			if (authUserIdRef.current !== syncUserId) return;
			const message = error instanceof Error ? error.message : 'Lovstudio 同步失败';
			setLovstudioSyncError(message);
			new webAdapter.Notice(message);
		} finally {
			if (syncInFlightRef.current === syncUserId) syncInFlightRef.current = null;
		}
	}, [
		activeProjectId,
		getCurrentProjects,
		loadProjectsFromLovstudio,
		openProject,
		saveProjectsToLovstudio,
		user
	]);

	useEffect(() => {
		if (authLoading) return;
		if (!user) {
			const wasAuthenticated = loadedLovstudioUserRef.current !== null;
			persistentStorageService.setDataOwner(null);
			setUploadedImagesOwner(null);
			setAtomStorageOwner(null);
			loadedLovstudioUserRef.current = null;
			syncInFlightRef.current = null;
			setLovstudioSyncError(null);
			if (wasAuthenticated) {
				const guestState = createGuestProjectState();
				settingsRef.current = defaultSettings;
				setProjects(guestState.projects);
				openProject(guestState.projects[0], 'replace');
				pendingRouteProjectIdRef.current = null;
			}
			return;
		}
		if (loadedLovstudioUserRef.current === user.id) return;

		void syncProjectsWithLovstudio();
	}, [authLoading, syncProjectsWithLovstudio, user]);

	useEffect(() => {
		if (authLoading) return;
		const creditUserId = user?.id || null;

		void refreshCreditState().catch((error) => {
			if (authUserIdRef.current !== creditUserId) return;
			const message = error instanceof Error ? error.message : 'Lovstudio credits 读取失败';
			setLovstudioSyncError(message);
		});
	}, [authLoading, refreshCreditState]);

	useEffect(() => {
		if (!user) return;

		const syncVisibleProjects = () => {
			if (document.visibilityState === 'hidden') return;
			void syncProjectsWithLovstudio();
		};

		window.addEventListener('focus', syncVisibleProjects);
		window.addEventListener('online', syncVisibleProjects);
		document.addEventListener('visibilitychange', syncVisibleProjects);

		return () => {
			window.removeEventListener('focus', syncVisibleProjects);
			window.removeEventListener('online', syncVisibleProjects);
			document.removeEventListener('visibilitychange', syncVisibleProjects);
		};
	}, [syncProjectsWithLovstudio, user]);

	useEffect(() => {
		if (!user || loadedLovstudioUserRef.current !== user.id) return;
		const unsyncedProjects = projects.filter((project) => !isProjectSyncedToLovstudio(project));
		if (!unsyncedProjects.length) return;

		if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
		syncTimerRef.current = window.setTimeout(() => {
			void saveProjectsToLovstudio(unsyncedProjects).catch((error) => {
				const message = error instanceof Error ? error.message : 'Lovstudio 同步失败';
				setLovstudioSyncError(message);
			});
		}, 900);

		return () => {
			if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
		};
	}, [projects, saveProjectsToLovstudio, user]);

	const handleAccountClick = useCallback(() => {
		if (user) {
			openLovpenSection('personal');
			return;
		}
		requestLogin();
	}, [openLovpenSection, requestLogin, user]);

	const handleSignOut = useCallback(async (event: React.MouseEvent<HTMLButtonElement>) => {
		event.stopPropagation();
		try {
			await signOut();
			new webAdapter.Notice('已退出 Lovstudio');
		} catch (error) {
			new webAdapter.Notice(error instanceof Error ? error.message : '退出失败');
		}
	}, [signOut]);

	const updateSettings = useCallback((update: Partial<ViteReactSettings>) => {
		const current = settingsRef.current;
		const next = {
			...current,
			...update,
			personalInfo: {
				...current.personalInfo,
				...(update.personalInfo || {})
			}
		};
		settingsRef.current = next;
		setSettings(next);
	}, []);

	const applyTemplateKit = useCallback(async (kitId: string) => {
		const customKits = (await persistentStorageService.getTemplateKits())
			.map((kit) => kit.configData as Template)
			.filter(Boolean);
		const template = [...getBuiltInTemplateKits(), ...customKits].find((item) => item.id === kitId);
		if (!template) {
			new webAdapter.Notice(`未找到模板: ${kitId}`);
			return;
		}

		updateSettings({
			defaultStyle: template.theme || settingsRef.current.defaultStyle,
			defaultHighlight: template.codeHighlight || settingsRef.current.defaultHighlight,
			defaultTemplate: template.htmlLayout ? template.htmlLayout.replace(/\.html$/, '') : '',
			useTemplate: Boolean(template.htmlLayout),
			enableThemeColor: Boolean(template.customThemeColor),
			themeColor: template.customThemeColor || settingsRef.current.themeColor
		});
		new webAdapter.Notice(`已应用模板: ${template.name}`);
	}, [updateSettings]);

	const uploadDataUrl = useCallback(async (name: string, dataUrl: string) => {
		const cloudStorage = settingsRef.current.cloudStorage;
		if (!cloudStorage || !isCloudConfigComplete(cloudStorage)) {
			return {success: false, error: '请先在设置中启用七牛云存储'};
		}

		const blob = await (await fetch(dataUrl)).blob();
		const file = new File([blob], name, {type: 'image/png'});
		const uploaded = await uploadToQiniu(file, cloudStorage);
		saveUploadedImages([uploaded, ...getUploadedImages()]);
		return {success: true, imageUrl: uploaded.url};
	}, []);

	const uploadImageFile = useCallback(async (file: File) => {
		const cloudStorage = settingsRef.current.cloudStorage;
		if (!cloudStorage || !isCloudConfigComplete(cloudStorage)) {
			return {success: false as const, error: '请先在设置中启用七牛云存储'};
		}
		const uploaded = await uploadToQiniu(file, cloudStorage);
		saveUploadedImages([uploaded, ...getUploadedImages()]);
		return {success: true as const, imageUrl: uploaded.url};
	}, []);

	const handleEditorPaste = useCallback(async (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
		const items = Array.from(event.clipboardData?.items || []);
		const clipboardFiles = items
			.filter((item) => item.kind === 'file')
			.map((item) => item.getAsFile())
			.filter((file): file is File => Boolean(file));
		if (clipboardFiles.some((file) => /\.(md|markdown)$/i.test(file.name))) {
			event.preventDefault();
			await openDocumentFiles(clipboardFiles);
			return;
		}
		const imageItems = items.filter((item) => item.kind === 'file' && item.type.startsWith('image/'));
		if (imageItems.length === 0) {
			const pastedText = event.clipboardData.getData('text/plain');
			const pastedReferences = extractMarkdownAssetReferences(pastedText);
			if (pastedReferences.length > 0) {
				const project = projectsRef.current.find((candidate) => candidate.id === activeProjectIdRef.current);
				if (isDesktopRuntime() && project?.sourceMarkdownPath) {
					event.preventDefault();
					const textarea = event.currentTarget;
					const start = textarea.selectionStart;
					const nextMarkdown = markdownRef.current.slice(0, start)
						+ pastedText
						+ markdownRef.current.slice(textarea.selectionEnd);
					markdownRef.current = nextMarkdown;
					setMarkdown(nextMarkdown);
					requestAnimationFrame(() => {
						const cursor = start + pastedText.length;
						textarea.selectionStart = textarea.selectionEnd = cursor;
					});
					await refreshDesktopMarkdownAssets(project.id, project.sourceMarkdownPath, nextMarkdown);
					return;
				}
				new webAdapter.Notice(`已分析粘贴内容，发现 ${pastedReferences.length} 个本地素材依赖`);
			}
			return;
		}

		event.preventDefault();

		const cloudStorage = settingsRef.current.cloudStorage;
		if (!cloudStorage || !isCloudConfigComplete(cloudStorage)) {
			setCloudConfigPromptOpen(true);
			return;
		}

		const textarea = event.currentTarget;
		const start = textarea.selectionStart;
		const end = textarea.selectionEnd;
		const current = markdownRef.current;

		const stamp = Date.now();
		const placeholders = imageItems.map((_, idx) => `![uploading-${stamp}-${idx}]()`);
		const placeholderBlock = placeholders.join('\n');
		const withPlaceholders = current.slice(0, start) + placeholderBlock + current.slice(end);
		setMarkdown(withPlaceholders);

		const cursorAfter = start + placeholderBlock.length;
		requestAnimationFrame(() => {
			textarea.selectionStart = textarea.selectionEnd = cursorAfter;
		});

		for (let idx = 0; idx < imageItems.length; idx++) {
			const file = imageItems[idx].getAsFile();
			if (!file) continue;
			const ext = (file.type.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '') || 'png';
			const named = file.name && file.name !== 'image.png'
				? file
				: new File([file], `paste-${stamp}-${idx}.${ext}`, {type: file.type});
			const result = await uploadImageFile(named);
			setMarkdown((prev) => {
				if (!result.success) {
					new webAdapter.Notice(result.error || '图片上传失败');
					return prev.replace(placeholders[idx], '');
				}
				return prev.replace(placeholders[idx], `![](${result.imageUrl})`);
			});
		}
	}, [openDocumentFiles, refreshDesktopMarkdownAssets, uploadImageFile]);

	const goConfigureCloudStorage = useCallback(() => {
		const current = settingsRef.current.cloudStorage ?? defaultCloudStorageSettings;
		if (!current.enabled) {
			updateSettings({
				cloudStorage: {
					...current,
					enabled: true,
					provider: 'qiniu'
				}
			});
		}
		setCloudConfigPromptOpen(false);
		window.dispatchEvent(new CustomEvent('lovpen-open-section', {detail: {section: 'cloud'}}));
	}, [updateSettings]);

	useEffect(() => {
		window.lovpenReactAPI = {
			loadTemplateKits: async () => {
				const customKits = (await persistentStorageService.getTemplateKits())
					.map((kit) => kit.configData as Template)
					.filter(Boolean);
				return [...getBuiltInTemplateKits(), ...customKits];
			},
			loadTemplates: async () => getStandaloneTemplateNames(),
			onKitApply: applyTemplateKit,
			onKitCreate: async (basicInfo: any) => {
				const current = settingsRef.current;
				const template: Template = {
					id: basicInfo.id,
					name: basicInfo.name,
					description: basicInfo.description || '',
					author: basicInfo.author || 'User',
					version: basicInfo.version || '1.0.0',
					tags: basicInfo.tags || [],
					theme: current.defaultStyle,
					codeHighlight: current.defaultHighlight,
					customThemeColor: current.enableThemeColor ? current.themeColor : undefined,
					htmlLayout: current.useTemplate && current.defaultTemplate ? `${current.defaultTemplate}.html` : ''
				};
				await persistentStorageService.saveTemplateKit(template, template.name);
				new webAdapter.Notice('模板已创建');
			},
			onKitDelete: async (kitId: string) => {
				const storedKits = await persistentStorageService.getTemplateKits();
				const storedKit = storedKits.find((kit) => {
					const config = kit.configData as Partial<Template> | undefined;
					return kit.id === kitId || config?.id === kitId;
				});
				if (!storedKit) {
					new webAdapter.Notice('未找到模板');
					return;
				}
				await persistentStorageService.deleteTemplateKit(storedKit.id);
				new webAdapter.Notice('模板已删除');
			},
			onKitExport: async (kitId: string) => {
				const templates = await window.lovpenReactAPI.loadTemplateKits();
				return templates.find((template) => template.id === kitId) || null;
			},
			onKitImport: async (template: Template) => {
				await persistentStorageService.saveTemplateKit(template, template.name);
				new webAdapter.Notice('模板已导入');
			},
			onSettingsChange: updateSettings,
			onPersonalInfoChange: (info: PersonalInfo) => {
				setPersonalInfo(info);
				updateSettings({personalInfo: info});
			},
			onArticleInfoChange: (info) => {
				const next = {
					...defaultArticleInfo,
					...info
				};
				setArticleInfo(next);
			},
			onSaveSettings: () => {
				new webAdapter.Notice('设置已保存');
			},
			persistentStorage: persistentStorageService,
			requestUrl: webAdapter.requestUrl,
			uploadCodeBlockAsImage: async (codeContent: string, imageDataUrl: string) => {
				const result = await uploadDataUrl(`codeblock-${Date.now()}.png`, imageDataUrl);
				if (result.success && result.imageUrl) {
					const normalizedInput = codeContent.split('\n').map((line) => line.trimEnd()).join('\n').trim();
					const pattern = /```(\w*)\n([\s\S]*?)\n```/g;
					const nextMarkdown = markdownRef.current.replace(pattern, (block, _lang, blockContent) => {
						const normalizedBlock = String(blockContent).split('\n').map((line) => line.trimEnd()).join('\n').trim();
						return normalizedBlock === normalizedInput ? `![](${result.imageUrl})` : block;
					});
					setMarkdown(nextMarkdown);
				}
				return result;
			},
			uploadTableAsImage: async (tableMarkdown: string, imageDataUrl: string) => {
				const result = await uploadDataUrl(`table-${Date.now()}.png`, imageDataUrl);
				if (result.success && result.imageUrl) {
					setMarkdown((current) => current.includes(tableMarkdown)
						? current.replace(tableMarkdown, `![](${result.imageUrl})`)
						: current
					);
				}
				return result;
			}
		};
	}, [applyTemplateKit, updateSettings, uploadDataUrl]);

	const renderMarkdown = useMemo(
		() => materializePdfAssetUrls(
			materializeMarkdownAssetUrls(markdown, activeLocalAssets, localAssetUrls),
			sourceFileUrls
		),
		[activeLocalAssets, localAssetUrls, markdown, sourceFileUrls]
	);
	const articleHTML = useMemo(
		() => renderStandaloneArticle(renderMarkdown, settings, articleInfo, personalInfo),
		[articleInfo, personalInfo, renderMarkdown, settings]
	);

	const cssContent = useMemo(() => composeStandaloneCSS(settings), [settings]);
	const documentTemplatePreviews = useMemo(() =>
		new Map<string, string>(STANDALONE_DOCUMENT_TEMPLATES.map<[string, string]>((template) => [
			template.id,
			createDocumentTemplatePreviewSrcDoc(
				cssContent,
				renderStandaloneArticle(template.markdown, settings, articleInfo, personalInfo)
			)
		])),
	[articleInfo, cssContent, personalInfo, settings]);
	const activeDocumentTemplatePreview = useMemo(() =>
		documentTemplatePreview
			? STANDALONE_DOCUMENT_TEMPLATES.find((template) => template.id === documentTemplatePreview.templateId) || null
			: null,
	[documentTemplatePreview]);
	const moveDocumentTemplatePreview = useCallback((
		templateId: string,
		event: React.PointerEvent<HTMLDivElement>
	) => {
		if (!isWideLayout) {
			setDocumentTemplatePreview(null);
			return;
		}

		setDocumentTemplatePreview({
			templateId,
			...getDocumentTemplatePreviewPosition(event.clientX, event.clientY)
		});
	}, [isWideLayout]);
	const openThemeTemplatePreview = useCallback((
		templateId: string,
		event: React.MouseEvent<HTMLButtonElement>
	) => {
		if (!isWideLayout) {
			setThemeTemplatePreview(null);
			return;
		}

		setThemeTemplatePreview({
			templateId,
			...getDocumentTemplatePreviewPosition(event.clientX, event.clientY)
		});
	}, [isWideLayout]);

	const closeThemePreviewOnFocusLeave = useCallback((event: React.FocusEvent<HTMLDivElement>) => {
		const panel = event.currentTarget;
		window.setTimeout(() => {
			const activeElement = document.activeElement;
			if (activeElement && panel.contains(activeElement)) return;
			setThemeTemplatePreview(null);
		}, 0);
	}, []);

	const scrollThemePreviewFrame = useCallback((key: string) => {
		const frameWindow = themePreviewFrameRef.current?.contentWindow;
		if (!frameWindow) return false;

		const viewportHeight = frameWindow.innerHeight || 560;
		const scrollBy = (top: number) => frameWindow.scrollBy({top, behavior: 'smooth'});

		switch (key) {
			case 'ArrowDown':
				scrollBy(80);
				return true;
			case 'ArrowUp':
				scrollBy(-80);
				return true;
			case 'PageDown':
				scrollBy(viewportHeight * 0.85);
				return true;
			case 'PageUp':
				scrollBy(-viewportHeight * 0.85);
				return true;
			case 'Home':
				frameWindow.scrollTo({top: 0, behavior: 'smooth'});
				return true;
			case 'End':
				frameWindow.scrollTo({top: frameWindow.document.documentElement.scrollHeight, behavior: 'smooth'});
				return true;
			default:
				return false;
		}
	}, []);

	const handleThemePreviewKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
		if (event.key === 'Escape') {
			event.preventDefault();
			setThemeTemplatePreview(null);
			return;
		}

		if (scrollThemePreviewFrame(event.key)) {
			event.preventDefault();
		}
	}, [scrollThemePreviewFrame]);

	const handleThemePreviewFrameLoad = useCallback((event: React.SyntheticEvent<HTMLIFrameElement>) => {
		const frameWindow = event.currentTarget.contentWindow;
		if (!frameWindow) return;

		const handleKeyDown = (keyEvent: KeyboardEvent) => {
			if (keyEvent.key !== 'Escape') return;
			keyEvent.preventDefault();
			setThemeTemplatePreview(null);
		};

		frameWindow.addEventListener('keydown', handleKeyDown);
	}, []);

	const builtInTemplateKits = useMemo(() =>
		getBuiltInTemplateKits().filter((template) => template.id !== 'raw'),
	[]);
	const previewThemeTemplate = useMemo(() =>
		themeTemplatePreview
			? builtInTemplateKits.find((template) => template.id === themeTemplatePreview.templateId) || null
			: null,
	[builtInTemplateKits, themeTemplatePreview]);
	const themePreviewSettings = useMemo(() =>
		previewThemeTemplate
			? {
				...settings,
				...templateToProjectSettings(previewThemeTemplate, settings)
			}
			: settings,
	[previewThemeTemplate, settings]);
	const themePreviewMarkdown = renderMarkdown.trim() ? renderMarkdown : STANDALONE_SAMPLE_MARKDOWN;
	const themePreviewSrcDoc = useMemo(() =>
		previewThemeTemplate
			? createDocumentTemplatePreviewSrcDoc(
				composeStandaloneCSS(themePreviewSettings),
				renderStandaloneArticle(themePreviewMarkdown, themePreviewSettings, articleInfo, personalInfo)
			)
			: '',
	[articleInfo, personalInfo, previewThemeTemplate, themePreviewMarkdown, themePreviewSettings]);
	const copyArticle = useCallback(async (mode?: string) => {
		if (mode === 'pdf' || mode === 'arxiv') {
			window.print();
			return;
		}

		if (mode === 'image' || (mode === 'xiaohongshu' && document.querySelector('[data-lp-block]'))) {
			if (mode === 'xiaohongshu') {
				document.querySelector<HTMLButtonElement>('.lp-platform [data-platform="xiaohongshu"]')?.click();
				try {
					await prepareForCopy(document.documentElement, 'xiaohongshu');
				} catch {
					new webAdapter.Notice('素材未合成，未复制。请查看小红书预览。');
					return;
				}
			}
			const result = findScreenshotElement(document);
			if (!result) {
				new webAdapter.Notice('未找到文章内容，无法生成图片');
				return;
			}

			const codeBlockScale = isPreviewRenderPluginEnabled(settings, 'code-block-scale')
				? applyCodeBlockScale(result.element)
				: null;
			const dataUrl = await domToPng(result.element, {
				quality: 1, scale: 2,
				filter: node => !(node instanceof Element && node.matches('.lp-chooser,.lp-output [data-lp-review],[data-lp-view] a[download]'))
			}).finally(() => codeBlockScale?.restore());
			const blob = await (await fetch(dataUrl)).blob();
			await navigator.clipboard.write([new ClipboardItem({'image/png': blob})]);
			new webAdapter.Notice('已复制图片到剪贴板');
			return;
		}

		const articleElement = document.querySelector('#article-section') || document.querySelector('.lovpen');
		const wechatCopyRoot = document.querySelector(LOVPEN_WECHAT_COPY_ROOT_SELECTOR);
		const wechatRenderer = wechatCopyRoot?.querySelector('.lovpen-renderer') || document.querySelector('.lovpen-renderer');
		const copyElement = mode === 'wechat' ? (wechatRenderer || wechatCopyRoot || articleElement) : articleElement;
		if (!copyElement) {
			new webAdapter.Notice('未找到文章内容');
			return;
		}

		if (mode === 'wechat') {
			try {
				await prepareForCopy(copyElement, 'wechat');
			} catch {
				new webAdapter.Notice('动图未合成，未复制。请查看公众号预览。');
				return;
			}
		}
		if (mode === 'wechat' && copyElement.querySelector('[data-lp-media]')) {
			new webAdapter.Notice('复制后请按标题插入原生音视频。可用 --prepare-media 生成素材清单。');
		}
		const portableHtml = () => {
			const clone = copyElement.cloneNode(true) as HTMLElement;
			clone.querySelectorAll('.lp-chooser,[data-lp-view]:not([data-lp-view="pdf"])').forEach(el=>el.remove());
			clone.querySelectorAll<HTMLElement>('[data-lp-view="pdf"]').forEach(el=>{el.style.display='block';});
			return clone.outerHTML;
		};
		const htmlContent = mode === 'wechat'
			? extractWechatClipboardHTML(copyElement, (copyElement as HTMLElement).outerHTML, {
				styleSourceElement: copyElement,
				backgroundSourceElement: wechatCopyRoot || copyElement
			})
			: portableHtml();

		await navigator.clipboard.write([new ClipboardItem({
			'text/html': new Blob([htmlContent], {type: 'text/html'})
		})]);

		const modeText = mode === 'wechat' ? '（微信公众号格式）' :
			mode === 'zhihu' ? '（知乎格式）' :
				mode === 'xiaohongshu' ? '（小红书格式）' :
					mode === 'html' ? '（HTML格式）' : '';
		new webAdapter.Notice(`已复制到剪贴板${modeText}`);
	}, [settings]);
	const currentReferencedSources = new Set(localAssetReferences.map((reference) => reference.source));
	const pendingUploadAssets = activeLocalAssets.filter((asset) =>
		currentReferencedSources.has(asset.source) && !asset.cloudUrl
	);
	const cloudConfigReady = isCloudConfigComplete(settings.cloudStorage);
	const assetProgressPercent = assetTaskProgress?.total
		? Math.round((assetTaskProgress.current / assetTaskProgress.total) * 100)
		: 0;

	return (
		<>
			<BlockLibrary key={activeProjectId} open={libraryOpen} onOpenChange={setLibraryOpen}
				assets={libraryAssets} onInsert={insertComponent} />
			<Dialog open={isSourcePdfOpen} onOpenChange={setIsSourcePdfOpen}>
				<DialogContent className="h-[min(90vh,900px)] max-w-[min(94vw,1200px)] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden border-[#D8D2C4] bg-[#FDFCF9] p-0">
					<DialogHeader className="border-b border-[#E8E3D8] bg-[#F7F4EE] px-5 py-4 pr-12">
						<DialogTitle className="truncate text-[#26231F]">
							{activeSourceDocument?.originalFile.name || '原始 PDF'}
						</DialogTitle>
						<DialogDescription className="text-[#7A7469]">
							原文件 · {activeSourceDocument?.pageCount || 0} 页
						</DialogDescription>
					</DialogHeader>
					<div className="min-h-0 bg-[#E9E6DF]">
						{originalPdfUrl ? (
							<iframe
								title="PDF 原文件"
								src={`${originalPdfUrl}#view=FitH`}
								className="h-full w-full border-0"
							/>
						) : (
							<div className="grid h-full place-items-center text-sm text-[#7A7469]">
								<div className="flex items-center gap-2">
									<LoaderCircle size={16} className="animate-spin" />
									正在读取原文件
								</div>
							</div>
						)}
					</div>
				</DialogContent>
			</Dialog>
			<Dialog open={assetMenuOpen} onOpenChange={setAssetMenuOpen}>
				<DialogContent className="max-h-[min(86vh,720px)] max-w-[min(92vw,620px)] overflow-hidden border-[#D8D2C4] bg-[#FDFCF9] p-0">
					<DialogHeader className="border-b border-[#E8E3D8] bg-[#F7F4EE] px-5 py-4 pr-12">
						<DialogTitle className="flex items-center gap-2 text-[#26231F]">
							<Images size={18} strokeWidth={1.8} className="text-[#B9654C]" />
							文档素材
						</DialogTitle>
						<DialogDescription className="text-[#7A7469]">
							{localAssetReferences.length} 个本地依赖 · {activeLocalAssets.length} 个已入库 · {missingLocalAssetReferences.length} 个待补充
						</DialogDescription>
					</DialogHeader>
					<div className="min-h-0 overflow-y-auto p-5">
						<div className="grid grid-cols-3 gap-2">
							<div className="rounded-lg border border-[#E5E0D6] bg-white px-3 py-2.5">
								<div className="text-lg font-semibold tabular-nums text-[#26231F]">{activeLocalAssets.length}</div>
								<div className="text-[11px] text-[#7A7469]">本地素材</div>
							</div>
							<div className="rounded-lg border border-[#E5E0D6] bg-white px-3 py-2.5">
								<div className="text-lg font-semibold tabular-nums text-[#26231F]">{activeLocalAssets.filter((asset) => asset.cloudUrl).length}</div>
								<div className="text-[11px] text-[#7A7469]">已云端化</div>
							</div>
							<div className={`rounded-lg border px-3 py-2.5 ${missingLocalAssetReferences.length ? 'border-[#E7C8B7] bg-[#FBF2ED]' : 'border-[#DDE3D6] bg-[#F4F7F1]'}`}>
								<div className="text-lg font-semibold tabular-nums text-[#26231F]">{missingLocalAssetReferences.length}</div>
								<div className="text-[11px] text-[#7A7469]">缺失依赖</div>
							</div>
						</div>

						<div className="mt-4 flex items-center justify-between gap-4 rounded-lg border border-[#E5E0D6] bg-white px-3 py-2.5">
							<div className="min-w-0">
								<div className="text-xs font-medium text-[#26231F]">导入后自动上传</div>
								<div className="mt-0.5 text-[11px] text-[#7A7469]">
									{cloudConfigReady ? '上传完成后一次性替换为云端链接' : '先完成云存储配置即可启用'}
								</div>
							</div>
							<button
								type="button"
								role="switch"
								aria-checked={settings.cloudStorage?.autoUploadLocalAssets ?? false}
								disabled={!cloudConfigReady}
								onClick={() => updateSettings({
									cloudStorage: {
										...(settingsRef.current.cloudStorage || defaultCloudStorageSettings),
										autoUploadLocalAssets: !(settingsRef.current.cloudStorage?.autoUploadLocalAssets ?? false)
									}
								})}
								className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${settings.cloudStorage?.autoUploadLocalAssets ? 'bg-[#CC785C]' : 'bg-[#D8D2C4]'}`}
							>
								<span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${settings.cloudStorage?.autoUploadLocalAssets ? 'translate-x-6' : 'translate-x-1'}`} />
							</button>
						</div>

						<div className="mt-4 max-h-64 overflow-y-auto rounded-lg border border-[#E5E0D6] bg-white">
							{activeLocalAssets.map((asset) => (
								<div key={`${asset.source}-${asset.file.id}`} className="flex h-11 items-center gap-3 border-b border-[#EEEAE1] px-3 last:border-b-0">
									<div className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-[#F2EFE8] text-[#9B6757]">
										<Images size={14} strokeWidth={1.8} />
									</div>
									<div className="min-w-0 flex-1">
										<div className="truncate text-xs font-medium text-[#39352F]">{asset.file.name}</div>
										<div className="truncate text-[10px] text-[#8A8175]">{asset.source}</div>
									</div>
									<span className={`inline-flex shrink-0 items-center gap-1 text-[10px] ${asset.cloudUrl ? 'text-[#55724E]' : 'text-[#8A6B4F]'}`}>
										{asset.cloudUrl ? <Check size={12} /> : <Cloud size={12} />}
										{asset.cloudUrl ? '云端' : '本地'}
									</span>
								</div>
							))}
							{missingLocalAssetReferences.map((reference) => (
								<div key={reference.source} className="flex h-11 items-center gap-3 border-b border-[#EEEAE1] px-3 last:border-b-0">
									<div className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-[#FBF2ED] text-[#B9654C]">
										<CircleAlert size={14} strokeWidth={1.8} />
									</div>
									<div className="min-w-0 flex-1 truncate text-xs text-[#5F594F]">{reference.source}</div>
									<span className="shrink-0 text-[10px] text-[#B9654C]">待补充</span>
								</div>
							))}
							{activeLocalAssets.length === 0 && missingLocalAssetReferences.length === 0 ? (
								<div className="grid h-24 place-items-center text-xs text-[#8A8175]">当前文档没有本地素材依赖</div>
							) : null}
						</div>

						<div className="mt-4 flex flex-wrap items-center gap-2">
							<button type="button" onClick={() => assetFileInputRef.current?.click()} className="inline-flex h-9 items-center gap-2 rounded-md border border-[#D8D2C4] bg-white px-3 text-xs font-medium text-[#4F4B45] hover:border-[#CC785C] hover:text-[#A75C45]">
								<FolderInput size={14} strokeWidth={1.8} />
								选择素材
							</button>
							<button type="button" onClick={() => assetFolderInputRef.current?.click()} className="inline-flex h-9 items-center gap-2 rounded-md border border-[#D8D2C4] bg-white px-3 text-xs font-medium text-[#4F4B45] hover:border-[#CC785C] hover:text-[#A75C45]">
								<FolderOpen size={14} strokeWidth={1.8} />
								选择文件夹
							</button>
							<div className="flex-1" />
							<button
								type="button"
								disabled={!cloudConfigReady || pendingUploadAssets.length === 0 || Boolean(assetTaskProgress)}
								onClick={() => void uploadProjectAssets(activeProjectId, activeLocalAssets, markdownRef.current)}
								className="inline-flex h-9 items-center gap-2 rounded-md bg-[#CC785C] px-3 text-xs font-medium text-white hover:bg-[#B9654C] disabled:cursor-not-allowed disabled:bg-[#D8D2C4]"
							>
								<CloudUpload size={14} strokeWidth={1.8} />
								上传全部{pendingUploadAssets.length > 0 ? ` (${pendingUploadAssets.length})` : ''}
							</button>
						</div>
					</div>
				</DialogContent>
			</Dialog>
			<AlertDialog open={cloudConfigPromptOpen} onOpenChange={setCloudConfigPromptOpen}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>需要先配置图床</AlertDialogTitle>
						<AlertDialogDescription>
							将本地素材转为云端链接需要先启用七牛云存储。
							完成「云存储」配置后，可以手动一键上传，也可以开启导入后自动上传。
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>稍后</AlertDialogCancel>
						<AlertDialogAction onClick={goConfigureCloudStorage}>去配置</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
			<AlertDialog open={guestLoginPromptOpen} onOpenChange={setGuestLoginPromptOpen}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>登录将进入独立账号空间</AlertDialogTitle>
						<AlertDialogDescription>
							当前访客内容只存在于本次会话，不会迁移到登录账号。登录后会打开该账号自己的文档和素材。
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>继续访客编辑</AlertDialogCancel>
						<AlertDialogAction onClick={confirmGuestLogin}>放弃访客内容并登录</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
			<div
				className={`relative h-screen w-full overflow-hidden bg-[#ECE8DF] text-[#181818] ${
					desktopRuntime ? 'p-0' : 'p-2 sm:p-3 lg:p-4'
				}`}
				onDragEnter={handleDocumentDragEnter}
				onDragOver={handleDocumentDragOver}
				onDragLeave={handleDocumentDragLeave}
				onDrop={handleDocumentDrop}
			>
				<input
					ref={openDocumentInputRef}
					type="file"
					accept=".md,.markdown,.pdf,text/markdown,application/pdf,image/*,audio/*,video/*,.svg"
					multiple
					className="hidden"
					onChange={(event) => {
						const files = Array.from(event.currentTarget.files || []);
						if (files.length > 0) void openDocumentFiles(files);
						event.currentTarget.value = '';
					}}
				/>
				<input
					ref={assetFileInputRef}
					type="file"
					accept="image/*,audio/*,video/*,.svg"
					multiple
					className="hidden"
					onChange={(event) => {
						void attachAssetsToActiveProject(Array.from(event.currentTarget.files || []));
						event.currentTarget.value = '';
					}}
				/>
				<input
					ref={assetFolderInputRef}
					type="file"
					multiple
					{...{webkitdirectory: ''}}
					className="hidden"
					onChange={(event) => {
						void attachAssetsToActiveProject(Array.from(event.currentTarget.files || []));
						event.currentTarget.value = '';
					}}
				/>
				{assetTaskProgress ? (
					<div className="pointer-events-none absolute bottom-4 right-4 z-[120] w-[min(320px,calc(100%-32px))] rounded-xl border border-[#D8D2C4] bg-[#FDFCF9]/98 p-3 shadow-[0_12px_36px_rgba(47,43,37,0.18)] backdrop-blur-sm">
						<div className="flex items-center gap-2">
							<LoaderCircle size={15} className="shrink-0 animate-spin text-[#B9654C]" />
							<div className="min-w-0 flex-1 truncate text-xs font-medium text-[#39352F]">
								{assetTaskProgress.stage === 'uploading' ? '正在上传素材' : '正在整理素材'}
							</div>
							<div className="text-[11px] tabular-nums text-[#7A7469]">{assetProgressPercent}%</div>
						</div>
						<div className="mt-2 h-1 overflow-hidden rounded-full bg-[#E8E3D8]">
							<div className="h-full rounded-full bg-[#CC785C] transition-[width] duration-200" style={{width: `${assetProgressPercent}%`}} />
						</div>
						<div className="mt-1.5 truncate text-[10px] text-[#8A8175]">{assetTaskProgress.label}</div>
					</div>
				) : null}
				{pdfImportProgress ? (
					<div className={`absolute z-[110] grid place-items-center border border-[#D8D2C4] bg-[#FDFCF9]/98 ${
						desktopRuntime ? 'inset-0 rounded-none' : 'inset-2 rounded-lg sm:inset-3 lg:inset-4'
					}`}>
						<div className="flex w-full max-w-sm flex-col items-center px-6 text-center">
							<div className="grid h-12 w-12 place-items-center rounded-full bg-[#F1E3DC] text-[#B9654C]">
								<LoaderCircle size={22} strokeWidth={1.8} className="animate-spin" />
							</div>
							<div className="mt-3 text-base font-semibold text-[#26231F]">正在转换 PDF</div>
							<div className="mt-1 text-sm text-[#7A7469]">{getPdfImportProgressText(pdfImportProgress)}</div>
							<div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[#E8E3D8]">
								<div
									className="h-full rounded-full bg-[#CC785C] transition-[width] duration-200"
									style={{
										width: `${getPdfImportProgressPercent(pdfImportProgress)}%`
									}}
								/>
							</div>
						</div>
					</div>
				) : isDraggingDocument ? (
					<div className={`pointer-events-none absolute z-[100] grid place-items-center border-2 border-dashed border-[#CC785C] bg-[#FDFCF9]/95 ${
						desktopRuntime ? 'inset-0 rounded-none' : 'inset-2 rounded-lg sm:inset-3 lg:inset-4'
					}`}>
						<div className="flex max-w-sm flex-col items-center px-6 text-center">
							<div className="grid h-12 w-12 place-items-center rounded-full bg-[#F1E3DC] text-[#B9654C]">
								<Upload size={22} strokeWidth={1.8} />
							</div>
							<div className="mt-3 text-base font-semibold text-[#26231F]">拖放以打开文档</div>
							<div className="mt-1 text-sm text-[#7A7469]">支持 Markdown 和 PDF 文件</div>
						</div>
					</div>
				) : null}
				<div
					ref={layoutRef}
					className={`grid h-full overflow-hidden border border-[#D8D2C4] bg-[#FDFCF9] shadow-[0_18px_48px_rgba(47,43,37,0.12)] ${
						desktopRuntime ? 'rounded-none' : 'rounded-lg'
					}`}
					style={{
						width: desktopRuntime ? '100%' : `min(100%, ${WORKSPACE_MAX_WIDTH_CSS_PX}px)`,
						marginInline: desktopRuntime ? 0 : 'auto',
					...(isWideLayout
						? isMarketView
							? {
							gridTemplateColumns: `${projectListWidth}px ${RESIZER_SIZE}px minmax(0, 1fr)`,
							gridTemplateRows: 'minmax(0, 1fr)'
						}
							: {
							gridTemplateColumns: `${projectListWidth}px ${RESIZER_SIZE}px ${editorWidth}px ${RESIZER_SIZE}px minmax(0, 1fr)`,
							gridTemplateRows: 'minmax(0, 1fr)'
						}
						: isMarketView
							? {
							gridTemplateColumns: 'minmax(0, 1fr)',
							gridTemplateRows: `${projectListHeight}px ${RESIZER_SIZE}px minmax(0, 1fr)`
						}
							: {
							gridTemplateColumns: 'minmax(0, 1fr)',
							gridTemplateRows: `${projectListHeight}px ${RESIZER_SIZE}px ${editorHeight}px ${RESIZER_SIZE}px minmax(0, 1fr)`
						})
					}}
				>
					<aside className="flex min-w-0 flex-col border-b border-[#D8D2C4] bg-[#F5F3EC] lg:border-b-0 lg:border-r">
							<div className="border-b border-[#E1DED4] px-3 py-3">
								<div className="flex items-center gap-2">
									<LovpenLogo className="h-7 w-7 flex-shrink-0 text-[#D97757]" />
									<div className="min-w-0">
										<div className="truncate text-sm font-semibold text-[#181818]">Lovpen</div>
										<div className="text-[10px] leading-3 text-[#87867F]">v{packageJson.version}</div>
									</div>
								</div>
								<div className="mt-3 grid gap-1.5">
									<button
										type="button"
										disabled={isNewProjectDisabled}
										className="flex h-9 w-full items-center gap-2 rounded-md border border-[#CC785C] bg-[#CC785C] px-2.5 text-left text-sm font-medium text-white shadow-sm hover:bg-[#B9654C] disabled:cursor-not-allowed disabled:border-[#D8D2C4] disabled:bg-[#E5E0D6] disabled:text-[#8A8175] disabled:shadow-none"
										onClick={createBlankProject}
									>
										<Plus size={15} strokeWidth={1.8} />
										<span>新建文档</span>
									</button>
									<button
										type="button"
										disabled={Boolean(pdfImportProgress)}
										className="flex h-9 w-full items-center gap-2 rounded-md border border-[#D8D2C4] bg-white px-2.5 text-left text-sm font-medium text-[#4F4B45] transition-colors hover:bg-[#F2F0EA] disabled:cursor-wait disabled:bg-[#F2F0EA] disabled:text-[#8A8175]"
						onClick={() => void openDocumentPicker()}
									>
										<FolderOpen size={15} strokeWidth={1.8} />
										<span>{pdfImportProgress ? '正在转换 PDF' : '打开文档'}</span>
									</button>
									<button
										type="button"
										className={`flex h-9 w-full items-center gap-2 rounded-md border px-2.5 text-left text-sm font-medium transition-colors ${
											isTemplateMarketView
												? 'border-[#CC785C] bg-white text-[#B9654C]'
												: 'border-[#D8D2C4] bg-white text-[#4F4B45] hover:bg-[#F2F0EA]'
										}`}
										onClick={openTemplateMarket}
									>
										<FileText size={15} strokeWidth={1.8} />
										<span>模板市场</span>
									</button>
									<button
										type="button"
										className={`flex h-9 w-full items-center gap-2 rounded-md border px-2.5 text-left text-sm font-medium transition-colors ${
											isThemeMarketView
												? 'border-[#CC785C] bg-white text-[#B9654C]'
												: 'border-[#D8D2C4] bg-white text-[#4F4B45] hover:bg-[#F2F0EA]'
										}`}
										onClick={openThemeMarket}
									>
										<Palette size={15} strokeWidth={1.8} />
										<span>主题市场</span>
									</button>
									<button
										type="button"
										className="hidden h-9 w-full items-center gap-2 rounded-md border border-[#D8D2C4] bg-white px-2.5 text-left text-sm font-medium text-[#4F4B45] hover:bg-[#F2F0EA] lg:flex"
										onClick={() => setLibraryOpen(true)}
									>
										<Blocks size={15} strokeWidth={1.8}/>
										<span>组件库</span>
									</button>
								</div>
							</div>
						<div className="min-h-0 flex-1 overflow-y-auto p-2">
							{projects.map((project) => {
								const isActive = project.id === activeProjectId;
								const isSynced = isProjectSyncedToLovstudio(project);
								return (
									<div
										key={project.id}
										className={`mb-1 flex items-start gap-1 rounded-md border px-2 py-2 ${
											isActive
												? 'border-[#CC785C] bg-white shadow-sm'
												: 'border-transparent hover:border-[#E1DED4] hover:bg-white/70'
										}`}
									>
										<a
											href={getProjectRoute(project.id)}
											aria-current={isActive ? 'page' : undefined}
											className="min-w-0 flex-1 text-left"
											onClick={(event) => {
												if (
													event.button !== 0 ||
													event.metaKey ||
													event.ctrlKey ||
													event.shiftKey ||
													event.altKey
												) return;
												event.preventDefault();
												openProject(project);
											}}
										>
											<div className="truncate text-sm font-medium text-[#26231F]">
												{project.title}
											</div>
											<div className="mt-1 flex items-center gap-2 text-[11px] text-[#7A7469]">
												<span>{formatProjectTime(project.updatedAt)}</span>
												{project.sourceDocument?.type === 'pdf' ? (
													<span
														title="原 PDF 与图表保存在本机"
														className="rounded bg-[#F1E3DC] px-1.5 py-0.5 font-medium text-[#9A5D49]"
													>
														PDF
													</span>
												) : null}
												{user ? (
															<span className={`inline-flex items-center gap-1 ${isSynced ? 'text-[#5E7C5A]' : 'text-[#9A7358]'}`}>
																<Cloud size={12} strokeWidth={1.8} />
																{isSynced
																	? project.sourceDocument ? '正文已同步' : '已同步'
																	: '待同步'}
													</span>
												) : null}
											</div>
										</a>
										<button
											type="button"
											aria-label={`删除文档 ${project.title}`}
											className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-[#8A8175] hover:bg-[#F1E3DC] hover:text-[#A5482D]"
											onClick={() => deleteProject(project.id)}
										>
											<Trash2 size={14} strokeWidth={1.8} />
										</button>
									</div>
								);
							})}
						</div>
						<div className="border-t border-[#E1DED4] p-3">
							{!user && !authLoading ? (
								<div className="mb-2 rounded-md border border-[#E7C8B7] bg-[#FBF2ED] px-2.5 py-2.5">
									<div className="flex items-start gap-2">
										<CircleAlert size={14} strokeWidth={1.8} className="mt-0.5 shrink-0 text-[#B9654C]" />
										<div className="min-w-0">
											<div className="text-xs font-medium text-[#6E3F31]">访客内容仅保留当前会话</div>
											<div className="mt-1 text-[11px] leading-4 text-[#8B5B4C]">刷新、关闭或登录后将丢失；登录账号之间彼此独立。</div>
										</div>
									</div>
									<button
										type="button"
										className="mt-2 h-7 w-full rounded-md bg-[#CC785C] px-2 text-[11px] font-medium text-white hover:bg-[#B9654C]"
										onClick={requestLogin}
									>
										登录后安全保存
									</button>
								</div>
							) : null}
							<div className="flex items-center gap-2 rounded-md border border-[#E1DED4] bg-white px-2.5 py-2">
								<button
									type="button"
									className="flex min-w-0 flex-1 items-center gap-2 text-left"
									onClick={handleAccountClick}
								>
									{profile?.avatar_url ? (
										<img
											src={profile.avatar_url}
											alt="Lovstudio 头像"
											className="h-8 w-8 flex-shrink-0 rounded-full object-cover"
										/>
									) : (
										<AvatarPreview
											config={user ? undefined : articleInfo.authorAvatar || personalInfo.avatar}
											userName={accountDisplayName}
											size="xs"
											className="flex-shrink-0"
										/>
									)}
									<div className="min-w-0 flex-1">
										<div className="truncate text-sm font-medium text-[#26231F]">
											{authLoading ? '加载账号' : accountDisplayName}
										</div>
										<div className="truncate text-[11px] text-[#7A7469]">
											{accountMeta}
										</div>
									</div>
									{user ? null : (
										<User size={14} strokeWidth={1.8} className="flex-shrink-0 text-[#8A8175]" />
									)}
								</button>
								{user && (
									<button
										type="button"
										aria-label="退出 Lovstudio"
										className="grid h-7 w-7 flex-shrink-0 place-items-center rounded-md text-[#8A8175] hover:bg-[#F1E3DC] hover:text-[#A5482D]"
										onClick={handleSignOut}
									>
										<LogOut size={14} strokeWidth={1.8} />
									</button>
								)}
							</div>
						</div>
						</aside>
						<div
							role="separator"
							aria-label="调整文档列表大小"
							aria-orientation={isWideLayout ? 'vertical' : 'horizontal'}
							className="group relative bg-transparent"
							style={{
								cursor: isWideLayout ? 'col-resize' : 'row-resize',
								touchAction: 'none'
							}}
							onPointerDown={startProjectListResize}
						/>
							{isMarketView ? (
								<main className="min-w-0 overflow-hidden bg-[#FDFCF9]">
									<div className="flex h-full min-h-0 flex-col">
										<div className="flex min-h-14 items-center justify-between gap-3 border-b border-[#E8E3D8] bg-[#FDFCF9] px-4 py-3 lg:px-6">
											<div className="min-w-0">
												<div className="flex items-center gap-2 text-base font-semibold text-[#181818]">
													{isTemplateMarketView ? (
														<FileText size={18} strokeWidth={1.8} className="text-[#CC785C]" />
													) : (
														<Palette size={18} strokeWidth={1.8} className="text-[#CC785C]" />
													)}
													<span>{isTemplateMarketView ? '模板市场' : '主题市场'}</span>
												</div>
												<div className="mt-0.5 truncate text-xs text-[#7A7469]">
													当前文档：{currentDocumentTitle}
												</div>
											</div>
										<button
											type="button"
											className="inline-flex h-8 flex-shrink-0 items-center justify-center gap-1.5 rounded-md border border-[#D8D2C4] bg-white px-2.5 text-xs font-medium text-[#4F4B45] hover:bg-[#F2F0EA]"
											onClick={() => setWorkspaceView('editor')}
										>
											<ArrowLeft size={14} strokeWidth={1.8} />
											<span>返回文档</span>
										</button>
										</div>
										<div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 lg:px-6 lg:py-5">
											<div className="mx-auto max-w-6xl">
												{isTemplateMarketView ? (
													<>
														<div className="mb-4 flex flex-wrap items-end justify-between gap-3">
															<div className="min-w-0">
																<h1 className="text-xl font-semibold tracking-normal text-[#181818]">选择文档模板</h1>
																<p className="mt-1 text-sm leading-6 text-[#6E675D]">
																	从示例文档开始，新建后可直接编辑正文与预览。
																</p>
															</div>
															<div className="rounded-md border border-[#E1DED4] bg-[#F5F3EC] px-3 py-2 text-xs text-[#7A7469]">
																{STANDALONE_DOCUMENT_TEMPLATES.length} 个文档模板
															</div>
														</div>
															<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
																{STANDALONE_DOCUMENT_TEMPLATES.map((template) => (
																		<div
																			key={template.id}
																			className="relative isolate flex min-h-[220px] flex-col rounded-md border border-[#E1DED4] bg-white p-4 shadow-sm transition-colors hover:z-40 hover:border-[#CC785C] focus-within:z-40"
																			onPointerEnter={(event) => moveDocumentTemplatePreview(template.id, event)}
																			onPointerMove={(event) => moveDocumentTemplatePreview(template.id, event)}
																			onPointerLeave={() => setDocumentTemplatePreview(null)}
																			onBlur={() => setDocumentTemplatePreview(null)}
																		>
																			<div className="mb-3 min-w-0">
																				<div className="truncate text-sm font-semibold text-[#26231F]">
																					{template.name}
																			</div>
																			<div className="mt-0.5 text-[11px] text-[#8A8175]">Markdown 示例</div>
																		</div>
																		<p className="line-clamp-3 min-h-[60px] text-xs leading-5 text-[#6E675D]">
																			{template.description}
																		</p>
																		<div className="mt-3 flex flex-wrap gap-1.5">
																			{template.tags.map((tag) => (
																				<span
																					key={tag}
																					className="rounded bg-[#F5F3EC] px-1.5 py-0.5 text-[10px] text-[#7A7469]"
																				>
																					{tag}
																				</span>
																			))}
																		</div>
																		<div className="relative z-20 mt-auto pt-4">
																			<button
																				type="button"
																				disabled={isCreatingProjectWithQuota}
																				className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md border border-[#CC785C] bg-[#CC785C] px-2 text-xs text-white hover:bg-[#B9654C] disabled:cursor-not-allowed disabled:border-[#D8D2C4] disabled:bg-[#E5E0D6] disabled:text-[#8A8175]"
																				onClick={() => createProjectFromDocumentTemplate(template)}
																			>
																				<FilePlus2 size={13} strokeWidth={1.8} />
																				<span>用此模板新建文档</span>
																			</button>
																		</div>
																		</div>
																	))}
																</div>
																{documentTemplatePreview && activeDocumentTemplatePreview ? (
																	<div
																		aria-hidden="true"
																		className="pointer-events-none fixed z-50 hidden flex-col overflow-hidden rounded-md border border-[#D8D2C4] bg-white shadow-[0_18px_48px_rgba(79,75,69,0.24)] lg:flex"
																		style={{
																			left: documentTemplatePreview.left,
																			top: documentTemplatePreview.top,
																			width: documentTemplatePreview.width,
																			height: documentTemplatePreview.height
																		}}
																	>
																		<div className="flex h-7 flex-shrink-0 items-center justify-between border-b border-[#E8E3D8] bg-[#F7F4EE] px-2.5 text-[11px] font-medium text-[#6E675D]">
																			<span>文档预览</span>
																			<span className="text-[#A69D90]">{activeDocumentTemplatePreview.name}</span>
																		</div>
																		<div className="min-h-0 flex-1 overflow-hidden bg-[#FDFCF9]">
																			<iframe
																				title={`${activeDocumentTemplatePreview.name} 文档预览`}
																				tabIndex={-1}
																				aria-hidden="true"
																				sandbox=""
																				srcDoc={documentTemplatePreviews.get(activeDocumentTemplatePreview.id) || ''}
																				className="border-0 bg-[#FDFCF9]"
																				style={{
																					width: documentTemplatePreview.width * 2,
																					height: (documentTemplatePreview.height - 28) * 2,
																					transform: 'scale(0.5)',
																					transformOrigin: 'top left'
																				}}
																			/>
																		</div>
																	</div>
																) : null}
														</>
												) : (
														<>
															<div className="mb-4 flex flex-wrap items-end justify-between gap-3">
																<div className="min-w-0">
																	<h1 className="text-xl font-semibold tracking-normal text-[#181818]">选择排版主题</h1>
																	<p className="mt-1 text-sm leading-6 text-[#6E675D]">
																		安装后可在主题套装中选择，克隆后会生成一份可管理的自定义主题。
																	</p>
																</div>
																<div className="rounded-md border border-[#E1DED4] bg-[#F5F3EC] px-3 py-2 text-xs text-[#7A7469]">
																	{builtInTemplateKits.length} 套内置主题
																</div>
															</div>
																<div className="grid gap-3">
																	<div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
																	{builtInTemplateKits.map((template) => {
																		const isPreviewed = previewThemeTemplate?.id === template.id;

																		return (
																				<div
																					key={template.id}
																					className={`flex min-h-[204px] flex-col rounded-md border bg-white p-4 shadow-sm transition-[border-color,box-shadow] ${
																						isPreviewed
																							? 'border-[#CC785C] shadow-[0_10px_28px_rgba(79,75,69,0.12)]'
																							: 'border-[#E1DED4] hover:border-[#CC785C]/70 hover:shadow-md'
																						}`}
																					>
																				<div className="mb-3 flex items-start justify-between gap-3">
																					<div className="min-w-0">
																						<div className="truncate text-sm font-semibold text-[#26231F]">
																							{template.name}
																						</div>
																						<div className="mt-0.5 text-[11px] text-[#8A8175]">
																							{template.author || 'Lovpen Team'}
																						</div>
																					</div>
																					{template.customThemeColor ? (
																						<span
																							className="h-6 w-6 flex-shrink-0 rounded-full border border-black/10"
																							style={{backgroundColor: template.customThemeColor}}
																						/>
																					) : null}
																				</div>
																				<p className="line-clamp-3 min-h-[60px] text-xs leading-5 text-[#6E675D]">
																					{template.description || '通用排版主题'}
																				</p>
																				<div className="mt-3 flex flex-wrap gap-1.5">
																					{(template.tags || []).slice(0, 4).map((tag) => (
																						<span
																							key={tag}
																							className="rounded bg-[#F5F3EC] px-1.5 py-0.5 text-[10px] text-[#7A7469]"
																						>
																							{tag}
																						</span>
																					))}
																				</div>
																					<div className="mt-auto grid grid-cols-3 gap-2 pt-4">
																							<button
																								type="button"
																								data-theme-preview-trigger="true"
																								className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-[#D8D2C4] bg-white px-2 text-xs text-[#4F4B45] hover:bg-[#F2F0EA]"
																								onClick={(event) => openThemeTemplatePreview(template.id, event)}
																							>
																							<Eye size={13} strokeWidth={1.8} />
																							<span>预览</span>
																						</button>
																						<button
																							type="button"
																							className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-[#CC785C] bg-[#CC785C] px-2 text-xs text-white hover:bg-[#B9654C]"
																						onClick={() => installThemeFromMarket(template)}
																					>
																						<Download size={13} strokeWidth={1.8} />
																						<span>安装主题</span>
																					</button>
																					<button
																						type="button"
																						className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-[#D8D2C4] bg-white px-2 text-xs text-[#4F4B45] hover:bg-[#F2F0EA]"
																						onClick={() => cloneThemeFromMarket(template)}
																					>
																						<CopyPlus size={13} strokeWidth={1.8} />
																						<span>克隆主题</span>
																					</button>
																				</div>
																			</div>
																		);
																	})}
																</div>
																	{themeTemplatePreview && previewThemeTemplate ? (
																		<div
																			ref={themePreviewPanelRef}
																			tabIndex={-1}
																			className="fixed z-50 hidden flex-col overflow-hidden rounded-md border border-[#D8D2C4] bg-white shadow-[0_18px_48px_rgba(79,75,69,0.24)] outline-none lg:flex"
																			onBlur={closeThemePreviewOnFocusLeave}
																			onKeyDown={handleThemePreviewKeyDown}
																			style={{
																				left: themeTemplatePreview.left,
																				top: themeTemplatePreview.top,
																				width: themeTemplatePreview.width,
																				height: themeTemplatePreview.height
																			}}
																		>
																			<div className="flex h-12 flex-shrink-0 items-center justify-between gap-3 border-b border-[#E8E3D8] bg-[#F7F4EE] px-3">
																				<div className="min-w-0">
																					<div className="truncate text-xs font-semibold text-[#26231F]">
																						{previewThemeTemplate.name}
																					</div>
																					<div className="mt-0.5 flex gap-1.5 overflow-hidden">
																						{[
																							{key: 'theme', value: previewThemeTemplate.theme},
																							{key: 'highlight', value: previewThemeTemplate.codeHighlight}
																						]
																							.filter((item) => Boolean(item.value))
																							.map((item) => (
																								<span
																									key={item.key}
																									className="rounded bg-white px-1.5 py-0.5 text-[10px] text-[#7A7469]"
																								>
																									{item.value}
																								</span>
																							))}
																					</div>
																				</div>
																				<span className="flex-shrink-0 text-[11px] font-medium text-[#6E675D]">主题预览</span>
																			</div>
																			<div className="min-h-0 flex-1 overflow-hidden bg-[#FDFCF9]">
																				<iframe
																					ref={themePreviewFrameRef}
																					title={`${previewThemeTemplate.name} 主题预览`}
																					tabIndex={-1}
																					sandbox="allow-same-origin"
																					srcDoc={themePreviewSrcDoc}
																					className="h-full w-full border-0 bg-[#FDFCF9]"
																					onLoad={handleThemePreviewFrameLoad}
																				/>
																			</div>
																		</div>
																	) : null}
															</div>
														</>
												)}
											</div>
										</div>
									</div>
								</main>
						) : (
								<>
										<aside className="flex min-w-0 flex-col border-b border-[#D8D2C4] bg-[#F9F9F7] lg:border-b-0 lg:border-r">
											<div className="flex h-12 items-center gap-2 border-b border-[#E8E6DC] px-4">
												<input
													type="text"
													aria-label="文档标题"
													value={documentTitleDraft}
													onChange={(event) => setDocumentTitleDraft(event.target.value)}
													onBlur={() => commitDocumentTitle(documentTitleDraft)}
													onKeyDown={(event) => {
														if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
															event.currentTarget.blur();
														}
														if (event.key === 'Escape') {
															setDocumentTitleDraft(currentDocumentTitle);
															event.currentTarget.blur();
														}
													}}
													className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-[#181818] outline-none hover:border-[#E1DED4] hover:bg-white focus:border-[#CC785C] focus:bg-white"
												/>
											<button type="button" aria-label="打开组件库" aria-haspopup="dialog"
												className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-[#D8D2C4] bg-white px-2.5 text-xs font-medium text-[#5F594F] hover:border-[#CC785C] hover:text-[#A75C45]"
												onClick={() => setLibraryOpen(true)}>
												<Blocks size={14} strokeWidth={1.8}/>组件库
											</button>
											{activeSourceDocument ? (
													<button
														type="button"
														className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-[#D8D2C4] bg-white px-2.5 text-xs font-medium text-[#5F594F] hover:border-[#CC785C] hover:text-[#A75C45]"
														onClick={() => setIsSourcePdfOpen(true)}
													>
														<FileSearch size={14} strokeWidth={1.8} />
														<span>原 PDF</span>
													</button>
											) : null}
											<button
												type="button"
												aria-label="管理文档素材"
												className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
													missingLocalAssetReferences.length > 0
														? 'border-[#E7C8B7] bg-[#FBF2ED] text-[#A75C45] hover:border-[#CC785C]'
														: 'border-[#D8D2C4] bg-white text-[#5F594F] hover:border-[#CC785C] hover:text-[#A75C45]'
												}`}
												onClick={() => setAssetMenuOpen(true)}
											>
												<Images size={14} strokeWidth={1.8} />
												<span>素材</span>
												{localAssetReferences.length > 0 ? (
													<span className="min-w-4 rounded-full bg-[#F1E3DC] px-1 text-center text-[10px] tabular-nums text-[#9B5A46]">
														{missingLocalAssetReferences.length || localAssetReferences.length}
													</span>
												) : null}
											</button>
										</div>
									<textarea
										ref={editorRef}
										value={markdown}
										onChange={(event) => setMarkdown(event.target.value)}
										onPaste={handleEditorPaste}
										spellCheck={false}
										className="min-h-0 flex-1 resize-none border-0 bg-[#FDFCF9] p-4 font-mono text-sm leading-6 text-[#2A2926] outline-none"
									/>
								</aside>
								<div
									role="separator"
									aria-label="调整 Markdown 编辑区大小"
									aria-orientation={isWideLayout ? 'vertical' : 'horizontal'}
									className="group relative bg-transparent"
									style={{
										cursor: isWideLayout ? 'col-resize' : 'row-resize',
										touchAction: 'none'
									}}
									onPointerDown={startEditorResize}
								/>
								<main className="min-w-0">
									<LovpenReactBridge
										settings={settings}
										articleHTML={articleHTML}
										cssContent={cssContent}
										plugins={[]}
										onRefresh={() => new webAdapter.Notice('预览已刷新')}
										onCopy={copyArticle}
										onDistribute={() => new webAdapter.Notice('Web 模式暂未接入分发')}
										onTemplateChange={(template) => updateSettings({
											defaultTemplate: template,
											useTemplate: Boolean(template)
										})}
										onThemeChange={(theme) => updateSettings({defaultStyle: theme})}
										onHighlightChange={(highlight) => updateSettings({defaultHighlight: highlight})}
										onThemeColorToggle={(enabled) => updateSettings({enableThemeColor: enabled})}
										onThemeColorChange={(color) => updateSettings({themeColor: color})}
										onRenderArticle={() => new webAdapter.Notice('文章已渲染')}
										onSaveSettings={() => {
											new webAdapter.Notice('设置已保存');
										}}
										onUpdateCSSVariables={() => undefined}
										onExpandedSectionsChange={(sections) => updateSettings({expandedAccordionSections: sections})}
										onArticleInfoChange={(info) => {
											setArticleInfo(info);
										}}
										onPersonalInfoChange={(info) => {
											setPersonalInfo(info);
											updateSettings({personalInfo: info});
										}}
										onSettingsChange={updateSettings}
										showAppIdentity={false}
									/>
								</main>
							</>
						)}
					</div>
				</div>
				</>
			);
		};

import React, {useCallback, useEffect, useLayoutEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {LovpenReactProps} from "../types";
import {NAV_SECTIONS, Toolbar, TOOLBAR_SECTION_STORAGE_KEY, type NavSection} from "./toolbar/Toolbar";
import {useSetAtom, useAtomValue} from "jotai";
import {initializeSettingsAtom, settingsAtom, articleInfoAtom} from "../store/atoms";
import {articleHTMLAtom, cssContentAtom} from "../store/contentAtoms";
import {HMRTest} from "./HMRTest";
import {ArticleRenderer} from "./ArticleRenderer";
import {ScrollContainer} from "./ScrollContainer";
import {domUpdater} from "../utils/domUpdater";
import {CopySplitButton, CopySplitButtonOption, CopyOption} from "./ui/copy-split-button";
import {AvatarPreview} from "./ui/AvatarPreview";
import {LovpenLogo} from "./ui/LovpenLogo";
import {TemplateKitSelector} from "./toolbar/TemplateKitSelector";
import {Switch} from "./ui/switch";
import {useSettings} from "../hooks/useSettings";
import {useShadowRoot} from "../providers/ShadowRootProvider";
import {
	applyCodeBlockScale,
	findScreenshotElement,
	normalizePreviewRenderPlugins,
	type HeadingNumberStyle,
	type PreviewRenderPluginId,
	type PreviewRenderPluginSetting,
	type TocInsertionPosition
} from "@lovpen/shared";
import {ArrowDown, ArrowUp, BookOpen, Bot, ChevronDown, ChevronRight, Cloud, CodeXml, Eye, FileDown, FileText, GraduationCap, Heading1, Image, ImagePlus, LayoutTemplate, Link2, ListOrdered, ListTree, MessageCircle, MoreHorizontal, Palette, Plug, ScrollText, SlidersHorizontal, User, X} from "lucide-react";
import packageJson from "../../package.json";

import {logger} from "../../../shared/src/logger";

const primaryHeaderNavItems: {key: NavSection; label: string; icon: React.ElementType}[] = [
	{key: 'preview', label: '预览', icon: Eye},
	{key: 'article', label: '文章信息', icon: FileText},
	{key: 'cover', label: '封面设计', icon: Palette},
];

const secondaryHeaderNavItems: {key: NavSection; label: string; icon: React.ElementType}[] = [
	{key: 'plugins', label: '插件管理', icon: Plug},
	{key: 'playground', label: '实验室', icon: ImagePlus},
	{key: 'logs', label: 'AI 日志', icon: FileText},
	{key: 'cloud', label: '云存储', icon: Cloud},
	{key: 'personal', label: '个人信息', icon: User},
	{key: 'ai', label: 'AI 设置', icon: Bot},
];

const copyOptions = {
	wechat: {
		id: 'wechat',
		name: '微信公众号',
		description: '复制为适合微信公众号的格式',
		icon: MessageCircle,
	},
	html: {
		id: 'html',
		name: 'HTML格式',
		description: '复制为标准HTML格式',
		icon: CodeXml,
	},
	image: {
		id: 'image',
		name: '图片',
		description: '生成并复制为图片',
		icon: Image,
	},
	zhihu: {
		id: 'zhihu',
		name: '知乎',
		description: '复制为适合知乎的格式',
		icon: GraduationCap,
	},
	xiaohongshu: {
		id: 'xiaohongshu',
		name: '小红书',
		description: '复制为适合小红书的格式',
		icon: BookOpen,
	},
	pdf: {
		id: 'pdf',
		name: 'PDF',
		description: '导出为 PDF 文件',
		icon: FileDown,
	},
	arxiv: {
		id: 'arxiv',
		name: 'arXiv',
		description: '导出单个 PDF，便于提交到 arXiv',
		icon: ScrollText,
	},
} satisfies Record<string, CopyOption>;

const FLOATING_PANEL_MARGIN = 12;

const clampNumber = (value: number, min: number, max: number) =>
	Math.min(Math.max(value, min), Math.max(min, max));

const tocRenderModeOptions = [
	{value: 'link', label: '超链接'},
	{value: 'text', label: '纯文本'},
] as const;

const tocMarkerStyleOptions = [
	{value: 'bullet', label: 'Bullet'},
	{value: 'number', label: '数字'},
] as const;

const tocInsertionPositionOptions: {value: TocInsertionPosition; label: string}[] = [
	{value: 'document-start', label: '文首'},
	{value: 'before-first-heading', label: '首个章节前'},
];

const tocLevelOptions = [1, 2, 3, 4, 5, 6];
const tocTitlePresetOptions = [
	'目录',
	'本文目录',
	'本文较长，目录如下：',
	'快速导航'
];

const headingNumberStyleOptions: {value: HeadingNumberStyle; label: string; example: string}[] = [
	{value: 'decimal', label: '数字', example: '1. 章节标题'},
	{value: 'decimal-leading-zero', label: '两位数字', example: '01 章节标题'},
	{value: 'chinese', label: '中文数字', example: '一、章节标题'},
	{value: 'chinese-chapter', label: '章节格式', example: '第一章 章节标题'},
];

const previewRenderPluginMeta: Record<PreviewRenderPluginId, {
	label: string;
	description: string;
	icon: React.ElementType;
	color: string;
}> = {
	'code-block-scale': {
		label: '代码块自动缩放',
		description: '复制图片时自动适配',
		icon: Image,
		color: '#629A90'
	},
	cover: {
		label: '显示封面',
		description: '在文章开头显示封面图',
		icon: Image,
		color: '#B49FD8'
	},
	'image-manager': {
		label: '图片管理',
		description: '处理图片展示与说明',
		icon: Image,
		color: '#6E9BB8'
	},
	'hide-first-heading': {
		label: '隐藏一级标题',
		description: '渲染时移除首个 H1',
		icon: Heading1,
		color: '#8B7CB8'
	},
	'heading-numbering': {
		label: '章节标题编号',
		description: '为章节标题自动添加序号',
		icon: ListOrdered,
		color: '#C17B52'
	},
	toc: {
		label: '生成 TOC',
		description: '按标题生成目录',
		icon: ListTree,
		color: '#7A8F4B'
	},
	'link-footnotes': {
		label: '超链接转尾注',
		description: '将链接集中到文末',
		icon: Link2,
		color: '#3C82A4'
	}
};

export const LovpenReact: React.FC<LovpenReactProps> = (props) => {
	const {
		settings,
		plugins,
		articleHTML: propsArticleHTML,
		cssContent: propsCssContent,
		onRefresh,
		onCopy,
		onDistribute,
		onTemplateChange,
		onThemeChange,
		onHighlightChange,
		onThemeColorToggle,
		onThemeColorChange,
		onRenderArticle,
		onSaveSettings,
		onUpdateCSSVariables,
		onPluginToggle,
		onPluginConfigChange,
		onExpandedSectionsChange,
		onArticleInfoChange,
		onPersonalInfoChange,
		onSettingsChange,
		onWidthChange,
		showAppIdentity = true
	} = props;
	
	// 从atom读取频繁变化的数据，如果atom为空则使用props的值
	const atomArticleHTML = useAtomValue(articleHTMLAtom);
	const atomCssContent = useAtomValue(cssContentAtom);
	const atomSettings = useAtomValue(settingsAtom);
	const articleInfo = useAtomValue(articleInfoAtom);

	// 使用atom值或props值作为fallback
	const articleHTML = atomArticleHTML || propsArticleHTML;
	const cssContent = atomCssContent || propsCssContent;
	
	const initializeSettings = useSetAtom(initializeSettingsAtom);
	const isInitializedRef = useRef(false);
	const {updateSettings, saveSettings} = useSettings(onSaveSettings, onPersonalInfoChange, onSettingsChange);
	const {portalContainer} = useShadowRoot();

	const containerRef = useRef<HTMLDivElement>(null);
	const templateManagerRef = useRef<HTMLDivElement>(null);
	const templateManagerPanelRef = useRef<HTMLDivElement>(null);
	const previewSettingsRef = useRef<HTMLDivElement>(null);
	const previewSettingsPanelRef = useRef<HTMLDivElement>(null);
	const moreMenuRef = useRef<HTMLDivElement>(null);

	const [activeSection, setActiveSection] = useState<NavSection>(() => {
		try {
			const saved = localStorage.getItem(TOOLBAR_SECTION_STORAGE_KEY);
			if (NAV_SECTIONS.includes(saved as NavSection)) return saved as NavSection;
		} catch {
			// ignore localStorage access errors
		}
		return 'preview';
	});
	const [templateManagerOpen, setTemplateManagerOpen] = useState(false);
	const [previewSettingsOpen, setPreviewSettingsOpen] = useState(false);
	const [moreMenuOpen, setMoreMenuOpen] = useState(false);
	const [expandedPreviewPluginIds, setExpandedPreviewPluginIds] = useState<PreviewRenderPluginId[]>([]);
	const floatingPanelContainer = portalContainer ?? containerRef.current?.ownerDocument.body ?? null;
	const renderFloatingPanel = (panel: React.ReactElement) =>
		floatingPanelContainer ? createPortal(panel, floatingPanelContainer) : panel;
	const getFloatingPanelStyle = (
		anchorRef: React.RefObject<HTMLElement | null>,
		preferredWidth: number
	): React.CSSProperties => {
		const viewportWidth = window.innerWidth;
		const availableWidth = Math.max(240, viewportWidth - FLOATING_PANEL_MARGIN * 2);
		const width = Math.min(preferredWidth, availableWidth);
		const anchorRect = anchorRef.current?.getBoundingClientRect();
		const maxTop = Math.max(FLOATING_PANEL_MARGIN, window.innerHeight - FLOATING_PANEL_MARGIN - 96);
		const left = anchorRect
			? clampNumber(
				anchorRect.right - width,
				FLOATING_PANEL_MARGIN,
				Math.max(FLOATING_PANEL_MARGIN, viewportWidth - width - FLOATING_PANEL_MARGIN)
			)
			: Math.max(FLOATING_PANEL_MARGIN, viewportWidth - width - FLOATING_PANEL_MARGIN);
		const top = anchorRect
			? clampNumber(anchorRect.bottom + 8, FLOATING_PANEL_MARGIN, maxTop)
			: FLOATING_PANEL_MARGIN;

		return {
			position: 'fixed',
			top,
			left,
			width,
			maxHeight: `calc(100vh - ${Math.round(top + FLOATING_PANEL_MARGIN)}px)`
		};
	};
	const previewRenderPlugins = normalizePreviewRenderPlugins(
		atomSettings.previewRenderPlugins ?? settings.previewRenderPlugins,
		{
			scaleCodeBlockInImage: atomSettings.scaleCodeBlockInImage ?? settings.scaleCodeBlockInImage,
			showCoverInArticle: atomSettings.showCoverInArticle ?? settings.showCoverInArticle,
			hideFirstHeading: atomSettings.hideFirstHeading ?? settings.hideFirstHeading,
			enableHeadingNumber: atomSettings.enableHeadingNumber ?? settings.enableHeadingNumber,
			enableToc: atomSettings.enableToc ?? settings.enableToc,
			enableLinkFootnotes: atomSettings.enableLinkFootnotes ?? settings.enableLinkFootnotes,
		}
	);
	const previewCodeBlockScaleEnabled = previewRenderPlugins.find((plugin) => plugin.id === 'code-block-scale')?.enabled ?? true;
	const tocEnabled = previewRenderPlugins.find((plugin) => plugin.id === 'toc')?.enabled ?? false;
	const headingNumberStyle = atomSettings.headingNumberStyle ?? settings.headingNumberStyle ?? 'decimal';
	const headingNumberLevel = clampNumber(atomSettings.headingNumberLevel ?? settings.headingNumberLevel ?? 2, 1, 6);
	const tocRenderMode = atomSettings.tocRenderMode ?? settings.tocRenderMode ?? 'link';
	const tocMarkerStyle = atomSettings.tocMarkerStyle ?? settings.tocMarkerStyle ?? 'bullet';
	const tocMinLevel = atomSettings.tocMinLevel ?? settings.tocMinLevel ?? 2;
	const tocMaxLevel = atomSettings.tocMaxLevel ?? settings.tocMaxLevel ?? 4;
	const tocTitle = atomSettings.tocTitle ?? settings.tocTitle ?? '目录';
	const tocInsertionPosition = atomSettings.tocInsertionPosition ?? settings.tocInsertionPosition ?? 'document-start';
	const enableImageCaption = atomSettings.enableImageCaption ?? settings.enableImageCaption ?? true;
	const linkFootnotesSkipInternalAnchors = atomSettings.linkFootnotesSkipInternalAnchors ?? settings.linkFootnotesSkipInternalAnchors ?? true;

	// 代码块缩放预览的恢复函数
	const codeBlockScaleRestoreRef = useRef<(() => void) | null>(null);
	// 内容容器的 ref
	const contentContainerRef = useRef<HTMLDivElement>(null);

	// 初始化Jotai状态 - 只初始化一次
	useEffect(() => {
		if (!isInitializedRef.current && settings) {
			const personalInfo = settings.personalInfo || {
				name: '',
				avatar: { type: 'default' },
				bio: '',
				email: '',
				website: ''
			};

			initializeSettings({
				settings,
				personalInfo
			});


			isInitializedRef.current = true;
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []); // 只在组件挂载时执行

	const recalculateCodeBlockScale = useCallback((shouldScale: boolean) => {
		const container = contentContainerRef.current;

		if (!container) return;

		if (codeBlockScaleRestoreRef.current) {
			codeBlockScaleRestoreRef.current();
			codeBlockScaleRestoreRef.current = null;
		}

		if (!articleHTML) return;

		if (shouldScale) {
			const result = findScreenshotElement(container);
			if (result) {
				const { restore } = applyCodeBlockScale(result.element);
				codeBlockScaleRestoreRef.current = restore;
				logger.debug('[LovpenReact] 已应用代码块缩放预览');
			}
		} else {
			logger.debug('[LovpenReact] 已关闭代码块缩放预览');
		}

		requestAnimationFrame(() => {
			domUpdater.refreshEnhancements();
		});
	}, [articleHTML]);

	// 监听代码块缩放设置变化，实时应用/恢复缩放效果
	useLayoutEffect(() => {
		if (activeSection !== 'preview') {
			if (codeBlockScaleRestoreRef.current) {
				codeBlockScaleRestoreRef.current();
				codeBlockScaleRestoreRef.current = null;
			}
			return;
		}

		// 使用 requestAnimationFrame 确保 CSS 已经应用后再执行缩放检测
		// 这解决了初始化时 CSS 可能还没完全应用的问题
		const rafId = requestAnimationFrame(() => {
			recalculateCodeBlockScale(previewCodeBlockScaleEnabled);
		});

		// 组件卸载时恢复
		return () => {
			cancelAnimationFrame(rafId);
			if (codeBlockScaleRestoreRef.current) {
				codeBlockScaleRestoreRef.current();
				codeBlockScaleRestoreRef.current = null;
			}
		};
	}, [activeSection, previewCodeBlockScaleEnabled, recalculateCodeBlockScale]); // 当设置或文章内容变化时重新计算

	// 监听容器宽度变化，用于通知宽度改变
	useEffect(() => {
		const container = containerRef.current;
		if (!container || !onWidthChange) return;

		let widthChangeTimer: NodeJS.Timeout | null = null;

		const resizeObserver = new ResizeObserver((entries) => {
			for (const entry of entries) {
				const containerWidth = entry.contentRect.width;
				if (widthChangeTimer) clearTimeout(widthChangeTimer);
				widthChangeTimer = setTimeout(() => {
					onWidthChange(containerWidth);
				}, 200);
			}
		});

		resizeObserver.observe(container);

		return () => {
			if (widthChangeTimer) clearTimeout(widthChangeTimer);
			resizeObserver.disconnect();
		};
	}, [onWidthChange]);

	useEffect(() => {
		if (!templateManagerOpen) return;
		const rafId = requestAnimationFrame(() => {
			templateManagerRef.current?.focus();
		});

		return () => cancelAnimationFrame(rafId);
	}, [templateManagerOpen]);

	useEffect(() => {
		if (!previewSettingsOpen) return;
		const rafId = requestAnimationFrame(() => {
			previewSettingsRef.current?.focus();
		});

		return () => cancelAnimationFrame(rafId);
	}, [previewSettingsOpen]);

	useEffect(() => {
		if (!templateManagerOpen && !previewSettingsOpen) return;

		const handlePointerDown = (event: PointerEvent) => {
			const target = event.target as Node | null;
			if (!target) return;
			if (templateManagerRef.current?.contains(target)) return;
			if (templateManagerPanelRef.current?.contains(target)) return;
			if (previewSettingsRef.current?.contains(target)) return;
			if (previewSettingsPanelRef.current?.contains(target)) return;

			setTemplateManagerOpen(false);
			setPreviewSettingsOpen(false);
		};

		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			setTemplateManagerOpen(false);
			setPreviewSettingsOpen(false);
		};

		document.addEventListener('pointerdown', handlePointerDown, true);
		window.addEventListener('keydown', handleKeyDown);

		return () => {
			document.removeEventListener('pointerdown', handlePointerDown, true);
			window.removeEventListener('keydown', handleKeyDown);
		};
	}, [templateManagerOpen, previewSettingsOpen]);

	useEffect(() => {
		if (!moreMenuOpen) return;
		const rafId = requestAnimationFrame(() => {
			moreMenuRef.current?.focus();
		});

		return () => cancelAnimationFrame(rafId);
	}, [moreMenuOpen]);

	const handleSectionChange = useCallback((section: NavSection) => {
		setActiveSection(section);
		setTemplateManagerOpen(false);
		setPreviewSettingsOpen(false);
		setMoreMenuOpen(false);
		try {
			localStorage.setItem(TOOLBAR_SECTION_STORAGE_KEY, section);
		} catch {
			// ignore localStorage access errors
		}
	}, []);

	useEffect(() => {
		const handleOpenSection = (event: Event) => {
			const section = (event as CustomEvent<{section?: string}>).detail?.section;
			if (section === 'template-manager') {
				handleSectionChange('preview');
				setPreviewSettingsOpen(false);
				setMoreMenuOpen(false);
				setTemplateManagerOpen(true);
				return;
			}
			if (NAV_SECTIONS.includes(section as NavSection)) {
				handleSectionChange(section as NavSection);
			}
		};

		window.addEventListener('lovpen-open-section', handleOpenSection);
		return () => window.removeEventListener('lovpen-open-section', handleOpenSection);
	}, [handleSectionChange]);

	const handleMoreMenuBlur = (event: React.FocusEvent<HTMLDivElement>) => {
		const nextTarget = event.relatedTarget;
		if (!nextTarget || !event.currentTarget.contains(nextTarget as Node)) {
			setMoreMenuOpen(false);
		}
	};

	const handlePreviewSettingChange = (settingsUpdate: Parameters<typeof updateSettings>[0], shouldRender = false) => {
		updateSettings(settingsUpdate);
		saveSettings();
		if (shouldRender) onRenderArticle?.();
	};

	const getLegacyPluginSettings = (plugins: PreviewRenderPluginSetting[]) => ({
		scaleCodeBlockInImage: plugins.find((plugin) => plugin.id === 'code-block-scale')?.enabled ?? true,
		showCoverInArticle: plugins.find((plugin) => plugin.id === 'cover')?.enabled ?? true,
		hideFirstHeading: plugins.find((plugin) => plugin.id === 'hide-first-heading')?.enabled ?? false,
		enableHeadingNumber: plugins.find((plugin) => plugin.id === 'heading-numbering')?.enabled ?? false,
		enableToc: plugins.find((plugin) => plugin.id === 'toc')?.enabled ?? false,
		enableLinkFootnotes: plugins.find((plugin) => plugin.id === 'link-footnotes')?.enabled ?? true,
	});

	const handlePreviewPluginsChange = (plugins: PreviewRenderPluginSetting[]) => {
		const normalizedPlugins = plugins.map((plugin, index) => ({...plugin, order: index}));
		handlePreviewSettingChange({
			previewRenderPlugins: normalizedPlugins,
			...getLegacyPluginSettings(normalizedPlugins),
		}, true);
	};

	const handlePreviewPluginToggle = (id: PreviewRenderPluginId, enabled: boolean) => {
		handlePreviewPluginsChange(
			previewRenderPlugins.map((plugin) => plugin.id === id ? {...plugin, enabled} : plugin)
		);
	};

	const handlePreviewPluginMove = (id: PreviewRenderPluginId, direction: -1 | 1) => {
		const currentIndex = previewRenderPlugins.findIndex((plugin) => plugin.id === id);
		const targetIndex = currentIndex + direction;
		if (currentIndex < 0 || targetIndex < 0 || targetIndex >= previewRenderPlugins.length) return;

		const nextPlugins = [...previewRenderPlugins];
		[nextPlugins[currentIndex], nextPlugins[targetIndex]] = [nextPlugins[targetIndex], nextPlugins[currentIndex]];
		handlePreviewPluginsChange(nextPlugins);
	};

	const togglePreviewPluginExpanded = (id: PreviewRenderPluginId) => {
		setExpandedPreviewPluginIds((current) =>
			current.includes(id)
				? current.filter((pluginId) => pluginId !== id)
				: [...current, id]
		);
	};

	const handleTocMinLevelChange = (value: string) => {
		const level = Number(value);
		handlePreviewSettingChange({
			tocMinLevel: level,
			tocMaxLevel: Math.max(level, tocMaxLevel)
		}, true);
	};

	const handleTocMaxLevelChange = (value: string) => {
		const level = Number(value);
		handlePreviewSettingChange({
			tocMinLevel: Math.min(tocMinLevel, level),
			tocMaxLevel: level
		}, true);
	};

	const previewToolbarActions = (
		<>
			<div
				ref={templateManagerRef}
				tabIndex={-1}
				className="relative outline-none"
			>
				<button
					type="button"
					onClick={() => {
						setPreviewSettingsOpen(false);
						setTemplateManagerOpen(open => !open);
					}}
					title="模板管理"
					aria-label="模板管理"
					className={`h-8 w-8 inline-flex items-center justify-center rounded-md border text-xs transition-colors ${
						templateManagerOpen
							? 'border-[#D97757] bg-[#D97757] text-white'
							: 'border-[#E8E6DC] bg-white text-[#3d3d3d] hover:border-[#D97757]'
					}`}
				>
					<LayoutTemplate className="size-4"/>
				</button>
				{templateManagerOpen && renderFloatingPanel(
					<div
						ref={templateManagerPanelRef}
						className="z-[10000] overflow-y-auto rounded-lg border border-[#E8E6DC] bg-[#F9F9F7] shadow-xl"
						style={getFloatingPanelStyle(templateManagerRef, 380)}
						onClick={(event) => event.stopPropagation()}
					>
						<div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#E8E6DC] bg-[#F9F9F7] px-3 py-2">
							<span className="text-sm font-semibold text-[#181818]">模板管理</span>
							<button
								type="button"
								onClick={() => setTemplateManagerOpen(false)}
								title="关闭"
								className="p-1 rounded-md text-[#87867F] hover:bg-[#E8E6DC] hover:text-[#181818]"
							>
								<X className="h-4 w-4"/>
							</button>
						</div>
						<div className="p-3">
							<TemplateKitSelector
								settings={settings}
								onSettingsChange={onSettingsChange}
								onTemplateChange={onTemplateChange}
								onThemeChange={onThemeChange}
								onHighlightChange={onHighlightChange}
								onThemeColorToggle={onThemeColorToggle}
								onThemeColorChange={onThemeColorChange}
							/>
						</div>
					</div>
				)}
			</div>
				<div
					ref={previewSettingsRef}
					tabIndex={-1}
					className="relative outline-none"
				>
				<button
					type="button"
					onClick={() => {
						setTemplateManagerOpen(false);
						setPreviewSettingsOpen(open => !open);
					}}
					title="预览设置"
					aria-label="预览设置"
					className={`h-8 w-8 inline-flex items-center justify-center rounded-md border text-xs transition-colors ${
						previewSettingsOpen
							? 'border-[#D97757] bg-[#D97757] text-white'
							: 'border-[#E8E6DC] bg-white text-[#3d3d3d] hover:border-[#D97757]'
					}`}
					>
						<SlidersHorizontal className="size-4"/>
					</button>
					{previewSettingsOpen && renderFloatingPanel(
						<div
							ref={previewSettingsPanelRef}
							className="z-[10000] overflow-y-auto rounded-lg border border-[#E8E6DC] bg-[#F9F9F7] shadow-xl"
							style={getFloatingPanelStyle(previewSettingsRef, 320)}
						>
							<div className="flex items-center justify-between border-b border-[#E8E6DC] px-3 py-2">
								<span className="text-sm font-semibold text-[#181818]">渲染相关插件配置</span>
								<button
									type="button"
									onClick={() => setPreviewSettingsOpen(false)}
								title="关闭"
								className="p-1 rounded-md text-[#87867F] hover:bg-[#E8E6DC] hover:text-[#181818]"
							>
								<X className="h-4 w-4"/>
								</button>
							</div>
							<div className="divide-y divide-[#E8E6DC]">
								<div className="space-y-2 px-3 py-3">
									<div className="space-y-2">
										{previewRenderPlugins.map((plugin, index) => {
											const meta = previewRenderPluginMeta[plugin.id];
											const Icon = meta.icon;
											const isFirst = index === 0;
											const isLast = index === previewRenderPlugins.length - 1;
											const expanded = expandedPreviewPluginIds.includes(plugin.id);
											const hasDetails = plugin.id === 'image-manager' || plugin.id === 'heading-numbering' || plugin.id === 'toc' || plugin.id === 'link-footnotes';
										return (
											<div key={plugin.id} className="rounded-md border border-[#E8E6DC] bg-white">
												<div className="flex items-center gap-2 p-2">
													<div className="flex flex-col gap-0.5">
														<button
															type="button"
															disabled={isFirst}
															onClick={() => handlePreviewPluginMove(plugin.id, -1)}
															title="上移"
															className="flex h-5 w-5 items-center justify-center rounded text-[#87867F] hover:bg-[#F2F0EA] hover:text-[#181818] disabled:cursor-not-allowed disabled:opacity-35"
														>
															<ArrowUp className="h-3 w-3"/>
														</button>
														<button
															type="button"
															disabled={isLast}
															onClick={() => handlePreviewPluginMove(plugin.id, 1)}
															title="下移"
															className="flex h-5 w-5 items-center justify-center rounded text-[#87867F] hover:bg-[#F2F0EA] hover:text-[#181818] disabled:cursor-not-allowed disabled:opacity-35"
														>
															<ArrowDown className="h-3 w-3"/>
														</button>
													</div>
													<div className="w-7 h-7 rounded-md flex shrink-0 items-center justify-center text-white" style={{backgroundColor: meta.color}}>
														<Icon className="h-4 w-4"/>
													</div>
													<button
														type="button"
														onClick={() => hasDetails && togglePreviewPluginExpanded(plugin.id)}
														disabled={!hasDetails}
														className="min-w-0 flex-1 text-left disabled:cursor-default"
													>
														<span className="block truncate text-sm text-[#181818]">{meta.label}</span>
														<span className="block truncate text-xs text-[#87867F]">{meta.description}</span>
													</button>
													{hasDetails && (
														<button
															type="button"
															onClick={() => togglePreviewPluginExpanded(plugin.id)}
															title={expanded ? '收起' : '展开'}
															className="flex h-7 w-7 items-center justify-center rounded text-[#87867F] hover:bg-[#F2F0EA] hover:text-[#181818]"
														>
															{expanded ? <ChevronDown className="h-3.5 w-3.5"/> : <ChevronRight className="h-3.5 w-3.5"/>}
														</button>
													)}
													<Switch
														checked={plugin.enabled}
														onCheckedChange={(checked) => handlePreviewPluginToggle(plugin.id, checked)}
													/>
												</div>
												{plugin.id === 'toc' && plugin.enabled && expanded && (
													<div className="space-y-3 border-t border-[#E8E6DC] bg-[#F9F9F7] px-2 py-3">
														<div className="grid grid-cols-[72px_1fr] items-start gap-2">
															<span className="pt-1.5 text-xs text-[#87867F]">开头内容</span>
															<div className="space-y-2">
																<input
																	value={tocTitle}
																	onChange={(event) => handlePreviewSettingChange({tocTitle: event.target.value}, true)}
																	className="h-7 w-full rounded-md border border-[#E8E6DC] bg-white px-2 text-xs text-[#181818] outline-none focus:border-[#D97757]"
																/>
																<div className="flex flex-wrap gap-1">
																	{tocTitlePresetOptions.map((preset) => {
																		const active = tocTitle === preset;
																		return (
																			<button
																				key={preset}
																				type="button"
																				onClick={() => handlePreviewSettingChange({tocTitle: preset}, true)}
																				className={`min-h-6 rounded-md border px-2 py-1 text-left text-[11px] leading-tight transition-colors ${
																					active
																						? 'border-[#D97757] bg-white text-[#181818]'
																						: 'border-[#E8E6DC] bg-white text-[#87867F] hover:border-[#D97757] hover:text-[#181818]'
																				}`}
																			>
																				{preset}
																			</button>
																		);
																	})}
																</div>
															</div>
														</div>
														<div className="grid grid-cols-[72px_1fr] items-center gap-2">
															<span className="text-xs text-[#87867F]">插入位置</span>
															<div className="grid grid-cols-2 gap-0.5 rounded-md border border-[#E8E6DC] bg-[#F2F0EA] p-0.5">
																{tocInsertionPositionOptions.map((option) => {
																	const active = tocInsertionPosition === option.value;
																	return (
																		<button
																			key={option.value}
																			type="button"
																			aria-pressed={active}
																			onClick={() => handlePreviewSettingChange({tocInsertionPosition: option.value}, true)}
																			className={`h-7 rounded-[5px] text-xs transition-colors ${
																				active
																					? 'bg-white text-[#181818] shadow-sm'
																					: 'text-[#87867F] hover:text-[#181818]'
																			}`}
																		>
																			{option.label}
																		</button>
																	);
																})}
															</div>
														</div>
														<div className="grid grid-cols-[72px_1fr] items-center gap-2">
															<span className="text-xs text-[#87867F]">渲染形式</span>
															<div className="grid grid-cols-2 gap-0.5 rounded-md border border-[#E8E6DC] bg-[#F2F0EA] p-0.5">
																{tocRenderModeOptions.map((option) => {
																	const active = tocRenderMode === option.value;
																	return (
																		<button
																			key={option.value}
																			type="button"
																			onClick={() => handlePreviewSettingChange({tocRenderMode: option.value}, true)}
																			className={`h-7 rounded-[5px] text-xs transition-colors ${
																				active
																					? 'bg-white text-[#181818] shadow-sm'
																					: 'text-[#87867F] hover:text-[#181818]'
																			}`}
																		>
																			{option.label}
																		</button>
																	);
																})}
															</div>
														</div>
														<div className="grid grid-cols-[72px_1fr] items-center gap-2">
															<span className="text-xs text-[#87867F]">序号形式</span>
															<div className="grid grid-cols-2 gap-0.5 rounded-md border border-[#E8E6DC] bg-[#F2F0EA] p-0.5">
																{tocMarkerStyleOptions.map((option) => {
																	const active = tocMarkerStyle === option.value;
																	return (
																		<button
																			key={option.value}
																			type="button"
																			onClick={() => handlePreviewSettingChange({tocMarkerStyle: option.value}, true)}
																			className={`h-7 rounded-[5px] text-xs transition-colors ${
																				active
																					? 'bg-white text-[#181818] shadow-sm'
																					: 'text-[#87867F] hover:text-[#181818]'
																			}`}
																		>
																			{option.label}
																		</button>
																	);
																})}
															</div>
														</div>
														<div className="grid grid-cols-[72px_1fr] items-center gap-2">
															<span className="text-xs text-[#87867F]">级别</span>
															<div className="flex items-center gap-2">
																<select
																	value={tocMinLevel}
																	onChange={(event) => handleTocMinLevelChange(event.target.value)}
																	className="h-7 flex-1 rounded-md border border-[#E8E6DC] bg-white px-2 text-xs text-[#181818] outline-none focus:border-[#D97757]"
																>
																	{tocLevelOptions.map((level) => (
																		<option key={level} value={level}>H{level}</option>
																	))}
																</select>
																<span className="text-xs text-[#87867F]">到</span>
																<select
																	value={tocMaxLevel}
																	onChange={(event) => handleTocMaxLevelChange(event.target.value)}
																	className="h-7 flex-1 rounded-md border border-[#E8E6DC] bg-white px-2 text-xs text-[#181818] outline-none focus:border-[#D97757]"
																>
																	{tocLevelOptions.map((level) => (
																		<option key={level} value={level}>H{level}</option>
																	))}
																</select>
															</div>
														</div>
													</div>
												)}
												{plugin.id === 'heading-numbering' && plugin.enabled && expanded && (
													<div className="space-y-3 border-t border-[#E8E6DC] bg-[#F9F9F7] px-2 py-3">
														<div className="grid grid-cols-[72px_1fr] items-start gap-2">
															<span className="pt-2 text-xs text-[#87867F]">编号样式</span>
															<div className="grid grid-cols-2 gap-1">
																{headingNumberStyleOptions.map((option) => {
																	const active = headingNumberStyle === option.value;
																	return (
																		<button
																			key={option.value}
																			type="button"
																			aria-pressed={active}
																			onClick={() => handlePreviewSettingChange({headingNumberStyle: option.value}, true)}
																			className={`rounded-md border px-2 py-1.5 text-left transition-colors ${
																				active
																					? 'border-[#D97757] bg-white text-[#181818] shadow-sm'
																					: 'border-[#E8E6DC] bg-white text-[#87867F] hover:border-[#D97757] hover:text-[#181818]'
																			}`}
																		>
																			<span className="block text-xs font-medium">{option.label}</span>
																			<span className="mt-0.5 block truncate text-[10px]">{option.example}</span>
																		</button>
																	);
																})}
															</div>
														</div>
														<div className="grid grid-cols-[72px_1fr] items-center gap-2">
															<span className="text-xs text-[#87867F]">应用于</span>
															<select
																value={headingNumberLevel}
																onChange={(event) => handlePreviewSettingChange({headingNumberLevel: Number(event.target.value)}, true)}
																className="h-7 w-full rounded-md border border-[#E8E6DC] bg-white px-2 text-xs text-[#181818] outline-none focus:border-[#D97757]"
															>
																{tocLevelOptions.map((level) => (
																	<option key={level} value={level}>H{level} 标题</option>
																))}
															</select>
														</div>
														<p className="text-[11px] leading-relaxed text-[#87867F]">
															只调整最终排版，不修改 Markdown 原文。
														</p>
													</div>
												)}
												{plugin.id === 'image-manager' && plugin.enabled && expanded && (
													<div className="border-t border-[#E8E6DC] bg-[#F9F9F7] px-2 py-3">
														<div className="flex items-center justify-between gap-3">
															<div className="min-w-0">
																<div className="text-xs text-[#181818]">启用 caption</div>
																<div className="mt-0.5 truncate text-[11px] text-[#87867F]">使用图片 alt 生成说明</div>
															</div>
															<Switch
																checked={enableImageCaption}
																onCheckedChange={(checked) => handlePreviewSettingChange({enableImageCaption: checked}, true)}
															/>
														</div>
													</div>
												)}
												{plugin.id === 'link-footnotes' && plugin.enabled && expanded && (
													<div className="border-t border-[#E8E6DC] bg-[#F9F9F7] px-2 py-3">
														<div className="flex items-center justify-between gap-3">
															<div className="min-w-0">
																<div className="text-xs text-[#181818]">跳过站内锚点</div>
																<div className="mt-0.5 truncate text-[11px] text-[#87867F]">保留 href="#..." 的链接</div>
															</div>
															<Switch
																checked={linkFootnotesSkipInternalAnchors}
																onCheckedChange={(checked) => handlePreviewSettingChange({linkFootnotesSkipInternalAnchors: checked}, true)}
															/>
														</div>
													</div>
												)}
											</div>
										);
									})}
								</div>
							</div>
						</div>
					</div>
				)}
			</div>
			<CopySplitButton
				iconOnly
				onCopy={(option: CopyOption) => {
					console.log('🎯 [LovpenReact] onCopy called with option:', option, 'id:', option.id);
					onCopy(option.id);
				}}
			>
				<CopySplitButtonOption option={copyOptions.wechat}/>
				<CopySplitButtonOption option={copyOptions.html}/>
				<CopySplitButtonOption option={copyOptions.image}/>
				<CopySplitButtonOption option={copyOptions.zhihu}/>
				<CopySplitButtonOption option={copyOptions.xiaohongshu}/>
				<CopySplitButtonOption option={copyOptions.pdf}/>
				<CopySplitButtonOption option={copyOptions.arxiv}/>
			</CopySplitButton>
		</>
	);

	const previewContent = (
		<div className="h-full w-full min-w-0 flex flex-col bg-[#F9F9F7]">
			<ScrollContainer
				className="lovpen-renderer"
				style={{
					WebkitUserSelect: "text",
					userSelect: "text",
					flex: "1 1 0%",
					minHeight: 0,
					width: "100%",
					overflow: "auto",
					scrollbarGutter: "stable",
					position: "relative",
					display: "flex",
					flexDirection: "column"
				}}
			>
				<div ref={contentContainerRef} className="lovpen-content-container" style={{ position: "relative", minHeight: "100%" }}>
					<style
						title="lovpen-style"
						ref={(el) => {
							if (el) {
								domUpdater.setStyleElement(el);
							}
						}}
					>
						{cssContent}
					</style>
					<ArticleRenderer html={articleHTML} />
				</div>
			</ScrollContainer>
		</div>
	);

	const isSecondarySectionActive = secondaryHeaderNavItems.some(item => item.key === activeSection);
	const activeSecondaryHeaderNavItem = secondaryHeaderNavItems.find(item => item.key === activeSection);

	const appHeader = (
		<header className="relative z-40 flex min-h-12 shrink-0 flex-wrap items-center gap-x-1.5 gap-y-1 border-b border-[#E8E6DC] bg-[#F9F9F7]/95 px-1.5 py-1 backdrop-blur-xl">
			{/* The split pane can be narrow even in a wide window. Measure the space left by the actions. */}
			<div className="@container/nav flex min-w-36 flex-1 items-center gap-1.5">
				{showAppIdentity && (
					<>
						<div className="hidden shrink-0 items-center gap-2 pr-1 @[32rem]/nav:flex">
							<LovpenLogo className="h-6 w-6 text-[#D97757]"/>
							<div className="min-w-0">
								<div className="flex items-baseline gap-1.5">
									<span className="text-sm font-semibold text-[#181818]">Lovpen</span>
									<span className="text-[10px] text-[#87867F]">v{packageJson.version}</span>
								</div>
							</div>
						</div>
						<div className="hidden h-5 w-px shrink-0 bg-[#E8E6DC] @[32rem]/nav:block"/>
					</>
				)}
				<nav
					aria-label="主视图"
					className="flex flex-shrink-0 items-center gap-0.5 rounded-lg border border-[#E8E6DC] bg-white/80 p-0.5"
				>
					{primaryHeaderNavItems.map(({key, label, icon: Icon}) => {
						const isActive = activeSection === key;
						return (
							<button
								key={key}
								type="button"
								onClick={() => handleSectionChange(key)}
								title={label}
								aria-label={label}
								aria-current={isActive ? 'page' : undefined}
								className={`relative inline-flex h-8 min-w-8 flex-shrink-0 items-center justify-center gap-1.5 rounded-md px-1.5 text-xs font-medium transition-colors @[14rem]/nav:px-2 ${
									isActive
										? 'bg-[#CC785C] text-white shadow-sm'
										: 'text-[#3d3d3d] hover:bg-[#F2F0EA]'
								}`}
							>
								<Icon className="size-3.5 @[13rem]/nav:hidden @[18rem]/nav:block"/>
								<span className="hidden whitespace-nowrap @[13rem]/nav:inline">{label}</span>
							</button>
						);
					})}
				</nav>
				<div
					ref={moreMenuRef}
					tabIndex={-1}
					onBlur={handleMoreMenuBlur}
					className="relative flex-shrink-0 outline-none"
				>
					<button
						type="button"
						onClick={() => {
							setTemplateManagerOpen(false);
							setPreviewSettingsOpen(false);
							setMoreMenuOpen(open => !open);
						}}
						title={activeSecondaryHeaderNavItem?.label || '更多'}
						aria-label="更多"
						aria-expanded={moreMenuOpen}
						className={`flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-md border text-xs font-medium transition-colors @[22rem]/nav:px-2 ${
							moreMenuOpen || isSecondarySectionActive
								? 'border-[#CC785C] bg-[#CC785C] text-white shadow-sm'
								: 'border-[#E8E6DC] bg-white/80 text-[#3d3d3d] hover:bg-white'
						}`}
					>
						<MoreHorizontal className="size-4"/>
						<span className="hidden whitespace-nowrap @[22rem]/nav:inline">
							{activeSecondaryHeaderNavItem?.label || '更多'}
						</span>
					</button>
					{moreMenuOpen && (
						<div
							className="absolute -right-8 top-10 z-50 w-44 rounded-lg border border-[#E8E6DC] bg-[#F9F9F7] p-1.5 shadow-xl @[13rem]/nav:right-0"
							onClick={(event) => event.stopPropagation()}
						>
							{secondaryHeaderNavItems.map(({key, label, icon: Icon}) => {
								const isActive = activeSection === key;
								return (
									<button
										key={key}
										type="button"
										onClick={() => handleSectionChange(key)}
										className={`flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors ${
											isActive
												? 'bg-[#CC785C] text-white'
												: 'text-[#3d3d3d] hover:bg-[#E8E6DC]/80'
										}`}
									>
										<Icon className="h-3.5 w-3.5 flex-shrink-0"/>
										<span className="min-w-0 flex-1 truncate">{label}</span>
										{key === 'plugins' && plugins.length > 0 && (
											<span className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
												isActive ? 'bg-white/25 text-white' : 'bg-[#E8E6DC] text-[#87867F]'
											}`}>
												{plugins.length}
											</span>
										)}
									</button>
								);
							})}
						</div>
					)}
				</div>
			</div>
			<div className="ml-auto flex shrink-0 items-center gap-1.5">
				{/* Reserve four 8-unit buttons and two 1.5-unit gaps so switching views never shifts the tabs. */}
				<div className="flex items-center gap-1.5 empty:w-35">
					{activeSection === 'preview' && previewToolbarActions}
				</div>
				{showAppIdentity && (
					<button
						type="button"
						onClick={() => handleSectionChange('personal')}
						title="个人信息"
						aria-label="个人信息"
						className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent transition-colors hover:border-[#E8E6DC] hover:bg-white"
					>
						<AvatarPreview
							config={articleInfo.authorAvatar}
							userName={articleInfo.author || settings?.personalInfo?.name}
							size="xs"
						/>
					</button>
				)}
			</div>
		</header>
	);

	// 提取 Toolbar props，避免重复代码
	const toolbarProps = {
		settings,
		plugins,
		articleHTML,
		onRefresh,
		onCopy,
		onDistribute,
		onTemplateChange,
		onThemeChange,
		onHighlightChange,
		onThemeColorToggle,
		onThemeColorChange,
		onRenderArticle,
		onSaveSettings,
		onPluginToggle,
		onPluginConfigChange,
		onExpandedSectionsChange,
		onArticleInfoChange,
		onPersonalInfoChange,
		onSettingsChange,
		activeSection,
		onSectionChange: handleSectionChange,
		previewContent,
	};

	return (
		<div
			ref={containerRef}
			className="note-preview"
			style={{
				display: "flex",
				flexDirection: "column",
				height: "100%",
				width: "100%",
				overflow: "hidden",
				position: "relative",
				isolation: "isolate",
				color: "#1a1a1a",
			}}
		>
			{appHeader}
			<div className="min-h-0 flex-1" data-lovpen-wechat-copy-root="true">
				<Toolbar {...toolbarProps} />
			</div>

			{/* HMR 测试指示器 - 仅在开发模式显示 */}
			{(window as any).__LOVPEN_HMR_MODE__ && <HMRTest />}
		</div>
	);
};

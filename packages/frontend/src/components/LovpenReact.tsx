import React, {useCallback, useEffect, useLayoutEffect, useRef, useState} from "react";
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
import {Popover, PopoverContent, PopoverTrigger} from "./ui/popover";
import {
	applyCodeBlockScale,
	findScreenshotElement,
	normalizePreviewRenderPlugins,
	type HeadingNumberStyle,
	type PreviewRenderPluginId,
	type PreviewRenderPluginSetting,
	type TocInsertionPosition
} from "@lovpen/shared";
import {ArrowDown, ArrowUp, BookOpen, Bot, ChevronDown, ChevronLeft, ChevronRight, Cloud, CodeXml, FileDown, FileText, GraduationCap, Heading1, Image, ImagePlus, LayoutTemplate, Link2, ListOrdered, ListTree, MessageCircle, MoreHorizontal, Plug, ScrollText, SlidersHorizontal, User, X} from "lucide-react";
import packageJson from "../../package.json";

import {logger} from "../../../shared/src/logger";

const primaryHeaderNavItems: {key: NavSection; label: string; shortLabel: string}[] = [
	{key: 'preview', label: '预览', shortLabel: '预览'},
	{key: 'article', label: '文章信息', shortLabel: '信息'},
	{key: 'cover', label: '封面设计', shortLabel: '封面'},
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

type HeaderPanel = 'more' | 'templates' | 'settings';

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

	const containerRef = useRef<HTMLDivElement>(null);

	const [activeSection, setActiveSection] = useState<NavSection>(() => {
		try {
			const saved = localStorage.getItem(TOOLBAR_SECTION_STORAGE_KEY);
			if (NAV_SECTIONS.includes(saved as NavSection)) return saved as NavSection;
		} catch {
			// ignore localStorage access errors
		}
		return 'preview';
	});
	const [panel, setPanel] = useState<HeaderPanel | null>(null);
	const [expandedPreviewPluginIds, setExpandedPreviewPluginIds] = useState<PreviewRenderPluginId[]>([]);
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

	const handleSectionChange = useCallback((section: NavSection) => {
		setActiveSection(section);
		setPanel(null);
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
				setPanel('templates');
				return;
			}
			if (NAV_SECTIONS.includes(section as NavSection)) {
				handleSectionChange(section as NavSection);
			}
		};

		window.addEventListener('lovpen-open-section', handleOpenSection);
		return () => window.removeEventListener('lovpen-open-section', handleOpenSection);
	}, [handleSectionChange]);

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

	const templates = panel === 'templates' && (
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
	);

	const previewSettings = panel === 'settings' && (
		<div className="space-y-2 p-3">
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
	);

	const copyButton = (
		<CopySplitButton onCopy={option => onCopy(option.id)}>
			{Object.values(copyOptions).map(option => (
				<CopySplitButtonOption key={option.id} option={option}/>
			))}
		</CopySplitButton>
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

	const panelTitle = panel === 'templates' ? '模板管理' : panel === 'settings' ? '预览设置' : '更多';
	const menuButton = 'flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] hover:bg-accent focus-visible:bg-accent focus-visible:outline-none aria-[current=page]:bg-primary/10';
	const moreMenu = (
		<div className="p-1">
			{activeSection === 'preview' && (
				<>
					<button type="button" className={menuButton} onClick={() => setPanel('templates')}>
						<LayoutTemplate className="size-4 text-muted-foreground"/>模板管理
					</button>
					<button type="button" className={menuButton} onClick={() => setPanel('settings')}>
						<SlidersHorizontal className="size-4 text-muted-foreground"/>预览设置
					</button>
					<hr className="my-1 border-border"/>
				</>
			)}
			{secondaryHeaderNavItems.map(({key, label, icon: Icon}) => (
				<button key={key} type="button" className={menuButton}
					aria-current={activeSection === key ? 'page' : undefined}
					onClick={() => handleSectionChange(key)}>
					<Icon className="size-4 text-muted-foreground"/>
					{label}
					{key === 'plugins' && plugins.length > 0 && (
						<span className="ml-auto text-xs text-muted-foreground">{plugins.length}</span>
					)}
				</button>
			))}
		</div>
	);
	const activeSecondaryHeaderNavItem = secondaryHeaderNavItems.find(item => item.key === activeSection);

	const appHeader = (
		<header className="relative z-40 flex min-h-12 shrink-0 flex-wrap items-center gap-x-2 border-b border-[#E8E6DC] bg-[#F9F9F7] px-2">
			<div className="@container/nav flex min-w-28 flex-1 items-center gap-3">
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
				<nav aria-label="主视图" className="flex items-center gap-1 @[12rem]/nav:gap-3">
					{primaryHeaderNavItems.map(({key, label, shortLabel}) => (
						<button
							key={key}
							type="button"
							onClick={() => handleSectionChange(key)}
							aria-label={label}
							aria-current={activeSection === key ? 'page' : undefined}
							className="relative inline-flex h-11 min-w-8 items-center justify-center whitespace-nowrap rounded-sm px-1 text-[13px] text-foreground/60 transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:font-medium aria-[current=page]:text-foreground aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-1 aria-[current=page]:after:-bottom-px aria-[current=page]:after:h-0.5 aria-[current=page]:after:bg-primary"
						>
							<span className="hidden @[10.5rem]/nav:inline">{label}</span>
							<span className="@[10.5rem]/nav:hidden">{shortLabel}</span>
						</button>
					))}
				</nav>
			</div>
			<div className="ml-auto flex shrink-0 items-center gap-1">
				<div className="flex w-19 justify-end">
					{activeSection === 'preview' ? copyButton : activeSecondaryHeaderNavItem && (
						<span className="text-xs font-medium text-foreground">{activeSecondaryHeaderNavItem.label}</span>
					)}
				</div>
				<Popover open={panel !== null} onOpenChange={open => setPanel(open ? 'more' : null)}>
					<PopoverTrigger asChild>
						<button type="button" aria-label="更多" title="更多"
							className="inline-flex size-8 items-center justify-center rounded-md text-foreground/65 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent">
							<MoreHorizontal className="size-4.5"/>
						</button>
					</PopoverTrigger>
					<PopoverContent
						align="end"
						sideOffset={8}
						collisionPadding={10}
						aria-label={panelTitle}
						className="z-[10000] max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-20px)] overflow-y-auto rounded-lg p-0"
						style={{width: panel === 'templates' ? 380 : panel === 'settings' ? 320 : 184}}
					>
						{panel === 'more' ? moreMenu : panel && (
							<>
								<div className="sticky top-0 z-10 flex items-center gap-1 border-b bg-popover p-2">
									<button type="button" aria-label="返回更多" autoFocus onClick={() => setPanel('more')}
										className="rounded-md p-1.5 hover:bg-accent">
										<ChevronLeft className="size-4"/>
									</button>
									<span className="flex-1 text-sm font-medium">{panelTitle}</span>
									<button type="button" aria-label="关闭" title="关闭" onClick={() => setPanel(null)}
										className="rounded-md p-1.5 text-muted-foreground hover:bg-accent">
										<X className="size-4"/>
									</button>
								</div>
								{panel === 'templates' ? templates : previewSettings}
							</>
						)}
					</PopoverContent>
				</Popover>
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

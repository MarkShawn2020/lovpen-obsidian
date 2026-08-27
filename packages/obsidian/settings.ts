import {wxKeyInfo} from './weixin-api';
import type {HeadingNumberStyle, PreviewRenderPluginSetting, TocInsertionPosition} from '@lovpen/shared';


import {logger} from "../shared/src/logger";

export enum LinkFootnoteMode {
	None = 'none',
	All = 'all',
	NonWx = 'non-wx'
}

export enum LinkDescriptionMode {
	Empty = 'empty',
	Raw = 'raw'
}

// 接口定义所有设置项，方便类型检查
interface SettingsData {
	// ===== 样式和UI基础设置 =====
	/** 默认样式 */
	defaultStyle?: string;
	/** 默认高亮样式 */
	defaultHighlight?: string;
	/** 是否显示样式UI */
	showStyleUI?: boolean;
	/** 是否使用自定义CSS */
	useCustomCss?: boolean;
	/** 是否显示行号 */
	lineNumber?: boolean;
	/** 是否启用微信代码格式化 */
	enableWeixinCodeFormat?: boolean;

	// ===== 链接相关设置 =====
	/** 链接样式 */
	linkStyle?: string;
	/** 链接描述模式 */
	linkDescriptionMode?: LinkDescriptionMode;
	/** 是否将超链接转换为尾注 */
	enableLinkFootnotes?: boolean;
	/** 是否使用图片 alt 生成 caption */
	enableImageCaption?: boolean;
	/** 超链接转尾注时是否跳过站内锚点 */
	linkFootnotesSkipInternalAnchors?: boolean;
	/** 嵌入样式 */
	embedStyle?: string;

	// ===== 数学公式相关 =====
	/** 数学公式渲染方式 */
	math?: string;

	// ===== 模板相关设置 =====
	/** 是否使用模板 */
	useTemplate?: boolean;
	/** 默认模板 */
	defaultTemplate?: string;

	// ===== 主题相关设置 =====
	/** 主题颜色 */
	themeColor?: string;
	/** 是否启用自定义主题色 */
	enableThemeColor?: boolean;

	// ===== 标题设置 =====
	/** 是否启用标题编号 */
	enableHeadingNumber?: boolean;
	/** 标题编号样式 */
	headingNumberStyle?: HeadingNumberStyle;
	/** 应用编号的标题级别 */
	headingNumberLevel?: number;
	/** 是否启用标题分隔符自动换行 */
	enableHeadingDelimiterBreak?: boolean;
	/** 是否生成文章目录 */
	enableToc?: boolean;
	/** 预览渲染插件顺序 */
	previewRenderPlugins?: PreviewRenderPluginSetting[];
	/** 目录渲染形式 */
	tocRenderMode?: 'text' | 'link';
	/** 目录序号形式 */
	tocMarkerStyle?: 'bullet' | 'number';
	/** 目录起始标题级别 */
	tocMinLevel?: number;
	/** 目录结束标题级别 */
	tocMaxLevel?: number;
	/** 目录开头内容 */
	tocTitle?: string;
	/** 目录插入位置 */
	tocInsertionPosition?: TocInsertionPosition;

	// ===== 认证和外部服务 =====
	/** 认证密钥 */
	authKey?: string;
	/** 微信公众号配置信息 */
	wxInfo?: { name: string, appid: string, secret: string }[];
	/** 分发服务配置 */
	distributionConfig?: DistributionConfig | null;

	// ===== 插件配置 =====
	/** 插件配置存储 */
	pluginsConfig?: Record<string, Record<string, any>>;

	// ===== 个人信息设置 =====
	/** 个人信息 */
	personalInfo?: {
		name: string;
		avatar?: {
			type: 'default' | 'uploaded' | 'initials';
			data?: string;
			initials?: string;
			backgroundColor?: string;
		};
		bio: string;
		email?: string;
		website?: string;
		socialLinks?: {
			twitter?: string;
			github?: string;
			zhihu?: string;
			xiaohongshu?: string;
			weibo?: string;
			wechat?: string;
			linkedin?: string;
		};
	};

	// ===== AI设置 =====
	/** AI提示词模板 */
	aiPromptTemplate?: string;
	/** AI模型选择 */
	aiModel?: string;

	// ===== 图片导出设置 =====
	/** 复制为图片时是否缩放溢出的代码块 */
	scaleCodeBlockInImage?: boolean;

	// ===== 标题显示设置 =====
	/** 是否隐藏一级标题 */
	hideFirstHeading?: boolean;

	// ===== 封面显示设置 =====
	/** 封面（若有）是否显示在文章开头 */
	showCoverInArticle?: boolean;

	// ===== 工具栏设置 =====
	/** 工具栏位置 */
	toolbarPosition?: 'left' | 'right';

	// ===== 云存储设置 =====
	/** 云存储配置 */
	cloudStorage?: CloudStorageSettings;
}

// 云存储设置类型
export interface CloudStorageSettings {
	enabled: boolean;
	provider: 'qiniu' | 'local';
	qiniu: {
		accessKey: string;
		secretKey: string;
		bucket: string;
		domain: string;
		region: 'z0' | 'z1' | 'z2' | 'na0' | 'as0';
	};
}

// 定义分发服务配置类型
interface DistributionConfig {
	[platform: string]: {
		enabled?: boolean;
		[key: string]: unknown;
	};
}

export class NMPSettings implements SettingsData {
	// 单例实例
	private static instance: NMPSettings;
	// interface SettingsData  
	defaultStyle: string = 'wabi-sabi';
	defaultHighlight: string = '默认';
	showStyleUI: boolean = true;
	linkDescriptionMode: LinkDescriptionMode = LinkDescriptionMode.Raw;
	enableLinkFootnotes: boolean = true;
	enableImageCaption: boolean = true;
	linkFootnotesSkipInternalAnchors: boolean = true;
	embedStyle: string = 'quote';
	lineNumber: boolean = true;
	enableWeixinCodeFormat: boolean = false;
	authKey: string = '';
	useCustomCss: boolean = false;
	wxInfo: { name: string, appid: string, secret: string }[] = [];
	math: string = 'latex';
	useTemplate: boolean = false;
	defaultTemplate: string = 'default';
	themeColor: string = '#5B7083';
	enableThemeColor: boolean = false;
	distributionConfig: DistributionConfig | null = null;
	enableHeadingNumber: boolean = false;
	headingNumberStyle: HeadingNumberStyle = 'decimal';
	headingNumberLevel: number = 2;
	enableHeadingDelimiterBreak: boolean = true;
	enableToc: boolean = false;
	previewRenderPlugins?: PreviewRenderPluginSetting[];
	tocRenderMode: 'text' | 'link' = 'link';
	tocMarkerStyle: 'bullet' | 'number' = 'bullet';
	tocMinLevel: number = 2;
	tocMaxLevel: number = 4;
	tocTitle: string = '目录';
	tocInsertionPosition: TocInsertionPosition = 'document-start';
	expandedAccordionSections: string[] = [];
	lastSelectedPlatform: string = "";
	lastSelectedTemplate: string = "";
	expireat: Date | null = null;
	pluginsConfig: Record<string, Record<string, any>> = {};
	personalInfo: SettingsData['personalInfo'] = {
		name: '',
		avatar: undefined,
		bio: '',
		email: '',
		website: '',
		socialLinks: undefined
	};
	aiPromptTemplate: string = '';
	aiModel: string = 'claude-3-5-haiku-latest';
	scaleCodeBlockInImage: boolean = true;
	hideFirstHeading: boolean = false;
	showCoverInArticle: boolean = true;
	toolbarPosition: 'left' | 'right' = 'right';
	cloudStorage: CloudStorageSettings = {
		enabled: false,
		provider: 'local',
		qiniu: {
			accessKey: '',
			secretKey: '',
			bucket: '',
			domain: '',
			region: 'z0'
		}
	};

	// 私有构造函数 - 所有默认值已通过属性初始化
	private constructor() {
	}

	// 获取单例实例
	public static getInstance(): NMPSettings {
		if (!NMPSettings.instance) {
			logger.info("创建NMPSettings实例");
			NMPSettings.instance = new NMPSettings();
		}
		logger.info("返回NMPSettings实例");
		return NMPSettings.instance;
	}

	// 静态方法用于加载设置（保持向后兼容性）
	public static loadSettings(data: SettingsData): NMPSettings {
		return NMPSettings.getInstance().loadSettings(data);
	}

	// 静态方法获取所有设置（保持向后兼容性）
	public static allSettings(): Record<string, unknown> {
		return NMPSettings.getInstance().getAllSettings();
	}

	// 重置样式和高亮设置
	resetStyelAndHighlight(): void {
		this.defaultStyle = 'wabi-sabi';
		this.defaultHighlight = '默认';
	}

	// 加载设置（改为实例方法）
	loadSettings(data: SettingsData): NMPSettings {
		logger.info("加载设置: ", data);
		if (!data) return this;

		// 使用更简洁的方式加载设置
		Object.entries(data).forEach(([key, value]) => {
			// 只更新非undefined的值
			if (value !== undefined && key in this) {
				(this as Record<string, unknown>)[key] = value;
			}
		});

		this.getExpiredDate();
		logger.info("返回设置: ", this);
		return this;
	}

	// 获取所有设置
	getAllSettings(): Record<string, unknown> {
		// 创建一个设置对象的浅拷贝，排除内部使用的属性
		const settingsObj: Record<string, unknown> = {};
		Object.entries(this).forEach(([key, value]) => {
			// 排除某些不需要导出的属性
			if (!['instance', 'expireat'].includes(key)) {
				settingsObj[key] = value;
			}
		});
		return settingsObj;
	}

	// 获取过期日期
	getExpiredDate(): void {
		if (this.authKey.length === 0) return;
		wxKeyInfo(this.authKey).then((res) => {
			if (res.status === 200) {
				this.expireat = new Date(res.json.expireat);
			}
		})
	}

	isAuthKeyVaild() {
		if (this.authKey.length == 0) return false;
		if (this.expireat == null) return false;
		return this.expireat > new Date();
	}
}

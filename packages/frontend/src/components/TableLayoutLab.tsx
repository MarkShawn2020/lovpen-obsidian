import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {domToPng} from 'modern-screenshot';
import {
	Check,
	Code2,
	Copy,
	Download,
	Gauge,
	GripVertical,
	LoaderCircle,
	Image as ImageIcon,
	MoreHorizontal,
	Pencil,
	Plus,
	RotateCcw,
	Save,
	ShieldCheck,
	Table2,
	Trash2,
	Upload,
	X,
	WrapText
} from 'lucide-react';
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
import {Button} from './ui/button';
import {Checkbox} from './ui/checkbox';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from './ui/dialog';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger
} from './ui/dropdown-menu';
import {Input} from './ui/input';
import {Label} from './ui/label';
import {Popover, PopoverContent, PopoverTrigger} from './ui/popover';
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from './ui/select';
import {Slider} from './ui/slider';
import {Switch} from './ui/switch';
import {Tabs, TabsContent, TabsList, TabsTrigger} from './ui/tabs';
import {Textarea} from './ui/textarea';
import {useAuth} from '../hooks/useAuth';
import {
	createMableProfileApiCurl,
	deleteMableLayoutProfile,
	listMableLayoutProfiles,
	mergeMableLayoutProfiles,
	upsertMableLayoutProfile
} from '../services/mableProfileSync';
import type {MableLayoutProfile, MableProfileDecoration} from '../services/mableProfileSync';
import {
	analyzeTableLayoutTradeoff,
	DEFAULT_TABLE_LAYOUT_OBJECTIVES,
	getTableStylePreset,
	getPlainCellText,
	measureMarkdownTable,
	parseMarkdownTable,
	solveWeightedTableLayout,
	TABLE_STYLE_PRESETS
} from '../services/tableLayoutOptimizer';
import type {
	MeasuredTableLayout,
	ParsedMarkdownTable,
	StrictTableLayoutResult,
	TableLayoutTradeoffSummary,
	TableLayoutObjectives,
	TableLayoutSettings,
	TableStylePresetId
} from '../services/tableLayoutOptimizer';

const SAMPLE_MARKDOWN = `| 方案 | 最适合的场景 | 主要优势 | 需要注意的限制 |
| --- | --- | --- | --- |
| 浏览器默认布局 | 内容简单、只需要快速展示 | 无需额外计算，渲染速度最快 | 长文本容易让列宽失衡，整体高度通常不是最小值 |
| 浏览器自动布局 | 内容宽度差异明显 | 无需额外代码，浏览器按内在尺寸分配列宽 | 目标是满足 CSS 表格规则，不保证整表高度最小 |
| 严格最小高度 | 截图、报告、品牌化数据卡片 | 在给定宽度和换行规则下证明整表高度全局最小 | 搜索复杂度随列数和候选断点增加，需要完整测量浏览器排版 |`;

const DEFAULT_SETTINGS: TableLayoutSettings = {
	stylePreset: 'classic',
	targetWidth: 760,
	fontSize: 15,
	minFontScale: 100,
	lineHeight: 1.5,
	cellPaddingX: 14,
	cellPaddingY: 10,
	minColumnWidth: 72,
	allowWrap: true
};

const TABLE_LAYOUT_MODEL_PARAM = 'm';
const TABLE_DECORATION_MODEL_PARAM = 'd';
const TABLE_LAYOUT_PROFILE_PARAM = 'profile';
const TABLE_LAYOUT_MODEL_VERSION = 1;
const TABLE_LAYOUT_MODEL_BYTE_LENGTH = 8;
const MABLE_API_DOCS_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname)
	? 'http://127.0.0.1:8000/docs?app=Mable'
	: 'https://api.lovstudio.ai/docs?app=Mable';

interface TableLayoutModelState {
	settings: TableLayoutSettings;
	objectives: TableLayoutObjectives;
}

const clampInteger = (value: number, minimum: number, maximum: number): number =>
	Math.min(maximum, Math.max(minimum, Math.round(value)));

const encodeTableLayoutModel = ({settings, objectives}: TableLayoutModelState): string => {
	const flags = (settings.allowWrap ? 1 : 0)
		| (objectives.height.enabled ? 2 : 0)
		| (objectives.density.enabled ? 4 : 0);
	const normalizedHeightWeight = objectives.height.enabled
		? objectives.density.enabled ? clampInteger(objectives.height.weight, 0, 100) : 100
		: 0;
	const stylePresetIndex = Math.max(0, TABLE_STYLE_PRESETS.findIndex((preset) => preset.id === settings.stylePreset));
	const fields: Array<[number, number]> = [
		[stylePresetIndex, 4],
		[TABLE_LAYOUT_MODEL_VERSION, 3],
		[clampInteger(settings.targetWidth, 360, 1200) - 360, 10],
		[clampInteger(settings.fontSize * 10, 120, 220) - 120, 7],
		[clampInteger(settings.minFontScale, 70, 100) - 70, 5],
		[clampInteger(settings.lineHeight * 100, 110, 200) - 110, 7],
		[clampInteger(settings.cellPaddingX, 4, 28) - 4, 5],
		[clampInteger(settings.cellPaddingY, 0, 31), 5],
		[clampInteger(settings.minColumnWidth, 40, 180) - 40, 8],
		[flags, 3],
		[normalizedHeightWeight, 7]
	];
	let packed = 0n;
	for (const [value, bitCount] of fields) {
		packed = (packed << BigInt(bitCount)) | BigInt(value);
	}
	const bytes = new Uint8Array(TABLE_LAYOUT_MODEL_BYTE_LENGTH);
	for (let index = bytes.length - 1; index >= 0; index -= 1) {
		bytes[index] = Number(packed & 0xffn);
		packed >>= 8n;
	}
	return btoa(String.fromCharCode(...bytes))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/g, '');
};

const decodeTableLayoutModel = (encoded: string): TableLayoutModelState | null => {
	if (!/^[A-Za-z0-9_-]{11}$/.test(encoded)) return null;
	try {
		const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/') + '=';
		const binary = atob(base64);
		if (binary.length !== TABLE_LAYOUT_MODEL_BYTE_LENGTH) return null;
		let packed = 0n;
		for (let index = 0; index < binary.length; index += 1) {
			packed = (packed << 8n) | BigInt(binary.charCodeAt(index));
		}
		const take = (bitCount: number): number => {
			const mask = (1n << BigInt(bitCount)) - 1n;
			const value = Number(packed & mask);
			packed >>= BigInt(bitCount);
			return value;
		};
		const heightWeight = take(7);
		const flags = take(3);
		const minColumnWidth = take(8) + 40;
		const cellPaddingY = take(5);
		const cellPaddingX = take(5) + 4;
		const lineHeight = (take(7) + 110) / 100;
		const minFontScale = take(5) + 70;
		const fontSize = (take(7) + 120) / 10;
		const targetWidth = take(10) + 360;
		const version = take(3);
		const stylePresetIndex = take(4);
		const heightEnabled = (flags & 2) !== 0;
		const densityEnabled = (flags & 4) !== 0;
		if (
			version !== TABLE_LAYOUT_MODEL_VERSION
			|| packed !== 0n
			|| stylePresetIndex >= TABLE_STYLE_PRESETS.length
			|| (!heightEnabled && !densityEnabled)
			|| heightWeight > 100
			|| targetWidth > 1200
			|| fontSize > 22
			|| minFontScale > 100
			|| lineHeight > 2
			|| cellPaddingX > 28
			|| minColumnWidth > 180
		) return null;
		const normalizedHeightWeight = heightEnabled ? densityEnabled ? heightWeight : 100 : 0;
		return {
			settings: {
				stylePreset: TABLE_STYLE_PRESETS[stylePresetIndex].id,
				targetWidth,
				fontSize,
				minFontScale,
				lineHeight,
				cellPaddingX,
				cellPaddingY,
				minColumnWidth,
				allowWrap: (flags & 1) !== 0
			},
			objectives: {
				height: {enabled: heightEnabled, weight: normalizedHeightWeight},
				density: {
					enabled: densityEnabled,
					weight: densityEnabled ? heightEnabled ? 100 - normalizedHeightWeight : 100 : 0
				}
			}
		};
	} catch {
		return null;
	}
};

const readEncodedTableLayoutModel = (): TableLayoutModelState | null => {
	const encoded = new URLSearchParams(window.location.search).get(TABLE_LAYOUT_MODEL_PARAM);
	return encoded ? decodeTableLayoutModel(encoded) : null;
};

type TableLayoutProfile = MableLayoutProfile;

const TABLE_LAYOUT_PROFILES_STORAGE_KEY = 'mable.table-layout-profiles.v1';
const LEGACY_TABLE_LAYOUT_PROFILES_STORAGE_KEY = 'lovpen.table-layout-profiles.v1';
const TABLE_LAYOUT_PROFILE_USER_STORAGE_PREFIX = 'mable.table-layout-profiles.v2:';
const TABLE_LAYOUT_PROFILE_SYNC_PREFIX = 'mable.table-layout-profiles.last-sync.v1:';
const TABLE_LAYOUT_PROFILE_DELETIONS_PREFIX = 'mable.table-layout-profiles.deletions.v1:';

const readTableLayoutProfiles = (): TableLayoutProfile[] => {
	try {
		const serialized = window.localStorage.getItem(TABLE_LAYOUT_PROFILES_STORAGE_KEY)
			?? window.localStorage.getItem(LEGACY_TABLE_LAYOUT_PROFILES_STORAGE_KEY);
		if (!serialized) return [];
		const profiles = JSON.parse(serialized) as unknown;
		if (!Array.isArray(profiles)) return [];
		return profiles.filter((profile): profile is TableLayoutProfile => {
			if (!profile || typeof profile !== 'object') return false;
			const value = profile as Partial<TableLayoutProfile>;
			const decorationIsValid = value.decoration === undefined || (
				(value.decoration?.enabled === undefined || typeof value.decoration.enabled === 'boolean')
				&& typeof value.decoration?.caption === 'string'
				&& typeof value.decoration?.logoUrl === 'string'
			);
			return typeof value.id === 'string'
				&& typeof value.name === 'string'
				&& value.name.trim().length > 0
				&& typeof value.model === 'string'
				&& decodeTableLayoutModel(value.model) !== null
				&& decorationIsValid
				&& Number.isFinite(value.createdAt)
				&& Number.isFinite(value.updatedAt);
		});
	} catch {
		return [];
	}
};

const readStoredProfiles = (storageKey: string): TableLayoutProfile[] => {
	try {
		const serialized = window.localStorage.getItem(storageKey);
		if (!serialized) return [];
		const profiles = JSON.parse(serialized) as unknown;
		if (!Array.isArray(profiles)) return [];
		return profiles.filter((profile): profile is TableLayoutProfile => {
			if (!profile || typeof profile !== 'object') return false;
			const value = profile as Partial<TableLayoutProfile>;
			return typeof value.id === 'string'
				&& typeof value.name === 'string'
				&& value.name.trim().length > 0
				&& typeof value.model === 'string'
				&& decodeTableLayoutModel(value.model) !== null
				&& (value.decoration === undefined || (
					(value.decoration.enabled === undefined || typeof value.decoration.enabled === 'boolean')
					&& typeof value.decoration.caption === 'string'
					&& typeof value.decoration.logoUrl === 'string'
				))
				&& Number.isFinite(value.createdAt)
				&& Number.isFinite(value.updatedAt);
		});
	} catch {
		return [];
	}
};

const getUserProfileStorageKey = (userId: string): string => `${TABLE_LAYOUT_PROFILE_USER_STORAGE_PREFIX}${userId}`;
const getProfileSyncStorageKey = (userId: string): string => `${TABLE_LAYOUT_PROFILE_SYNC_PREFIX}${userId}`;
const getProfileDeletionsStorageKey = (userId: string): string => `${TABLE_LAYOUT_PROFILE_DELETIONS_PREFIX}${userId}`;

const readUserProfiles = (userId: string): TableLayoutProfile[] => {
	const userProfiles = readStoredProfiles(getUserProfileStorageKey(userId));
	return userProfiles.length > 0 || window.localStorage.getItem(getUserProfileStorageKey(userId)) !== null
		? userProfiles
		: readTableLayoutProfiles();
};

const readLastProfileSync = (userId: string): number => {
	const value = Number(window.localStorage.getItem(getProfileSyncStorageKey(userId)));
	return Number.isFinite(value) && value > 0 ? value : 0;
};

const readProfileDeletions = (userId: string): string[] => {
	try {
		const value = JSON.parse(window.localStorage.getItem(getProfileDeletionsStorageKey(userId)) ?? '[]') as unknown;
		return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
	} catch {
		return [];
	}
};

const writeProfileDeletions = (userId: string, ids: string[]): void => {
	window.localStorage.setItem(getProfileDeletionsStorageKey(userId), JSON.stringify([...new Set(ids)]));
};

const readTableLayoutModel = (): TableLayoutModelState | null => {
	const profileName = new URLSearchParams(window.location.search).get(TABLE_LAYOUT_PROFILE_PARAM);
	if (profileName) {
		const profile = readTableLayoutProfiles().find((candidate) => candidate.name === profileName);
		const profileModel = profile ? decodeTableLayoutModel(profile.model) : null;
		if (profileModel) return profileModel;
	}
	return readEncodedTableLayoutModel();
};

const TABLE_LAYOUT_STORAGE_KEY = 'mable.table-layout-lab.v1';
const LEGACY_TABLE_LAYOUT_STORAGE_KEY = 'lovpen.table-layout-lab.v1';

interface PersistedTableLayoutState {
	markdown: string;
	settings: TableLayoutSettings;
	objectives: TableLayoutObjectives;
	inputPaneWidth: number;
}

interface TableDecorationState extends MableProfileDecoration {
	enabled: boolean;
}

const TABLE_DECORATION_STORAGE_KEY = 'mable.table-layout-decoration.v2';
const LEGACY_TABLE_DECORATION_STORAGE_KEYS = [
	'lovpen.table-layout-decoration.v2',
	'lovpen.table-layout-decoration.v1'
];
const TABLE_DECORATION_DEFAULT_MIGRATION_KEY = 'mable.table-layout-decoration.default-caption.v1';
const DEFAULT_TABLE_DECORATION: TableDecorationState = {
	enabled: true,
	caption: 'powered by mable.lovstudio.ai （移动端自适应表格）',
	logoUrl: ''
};

const normalizeTableDecoration = (value: MableProfileDecoration): TableDecorationState => ({
	enabled: value.enabled !== false,
	caption: value.caption,
	logoUrl: value.logoUrl
});

const encodeTableDecorationModel = (value: MableProfileDecoration): string => {
	const {enabled, caption, logoUrl} = normalizeTableDecoration(value);
	const source = JSON.stringify(enabled ? [caption, logoUrl] : [false, caption, logoUrl]);
	let hash = 14695981039346656037n;
	for (let index = 0; index < source.length; index += 1) {
		hash ^= BigInt(source.charCodeAt(index));
		hash = BigInt.asUintN(64, hash * 1099511628211n);
	}
	return hash.toString(36).padStart(13, '0');
};

const readTableDecoration = (): TableDecorationState => {
	try {
		const currentSerialized = window.localStorage.getItem(TABLE_DECORATION_STORAGE_KEY)
			?? window.localStorage.getItem(LEGACY_TABLE_DECORATION_STORAGE_KEYS[0]);
		const serialized = currentSerialized
			?? window.localStorage.getItem(LEGACY_TABLE_DECORATION_STORAGE_KEYS[1]);
		if (!serialized) return DEFAULT_TABLE_DECORATION;
		const value = JSON.parse(serialized) as Partial<TableDecorationState>;
		return {
			enabled: value.enabled !== false,
			caption: typeof value.caption === 'string'
				? currentSerialized || value.caption.trim() ? value.caption.slice(0, 160) : DEFAULT_TABLE_DECORATION.caption
				: DEFAULT_TABLE_DECORATION.caption,
			logoUrl: typeof value.logoUrl === 'string' && value.logoUrl.startsWith('data:image/') ? value.logoUrl : ''
		};
	} catch {
		return DEFAULT_TABLE_DECORATION;
	}
};

const readInitialTableDecoration = (): TableDecorationState => {
	const params = new URLSearchParams(window.location.search);
	const decorationModel = params.get(TABLE_DECORATION_MODEL_PARAM);
	if (!decorationModel) return readTableDecoration();
	const profileName = params.get(TABLE_LAYOUT_PROFILE_PARAM);
	const profiles = readTableLayoutProfiles();
	const candidates = profileName
		? [profiles.find((profile) => profile.name === profileName), ...profiles]
		: profiles;
	for (const profile of candidates) {
		if (profile?.decoration && encodeTableDecorationModel(profile.decoration) === decorationModel) {
			return normalizeTableDecoration(profile.decoration);
		}
	}
	const persisted = readTableDecoration();
	return encodeTableDecorationModel(persisted) === decorationModel
		? persisted
		: DEFAULT_TABLE_DECORATION;
};

const readPersistedTableLayoutState = (): PersistedTableLayoutState | null => {
	try {
		const serialized = window.localStorage.getItem(TABLE_LAYOUT_STORAGE_KEY)
			?? window.localStorage.getItem(LEGACY_TABLE_LAYOUT_STORAGE_KEY);
		if (!serialized) return null;
		const value = JSON.parse(serialized) as Partial<PersistedTableLayoutState>;
		const settings = value.settings ? {...DEFAULT_SETTINGS, ...value.settings} : null;
		if (
			typeof value.markdown !== 'string'
			|| !settings
			|| !TABLE_STYLE_PRESETS.some((preset) => preset.id === settings.stylePreset)
			|| typeof settings.allowWrap !== 'boolean'
			|| !Number.isFinite(value.inputPaneWidth)
			|| Object.entries(DEFAULT_SETTINGS).some(([key, defaultValue]) =>
				key !== 'allowWrap'
					&& typeof defaultValue === 'number'
					&& !Number.isFinite(settings[key as keyof TableLayoutSettings])
			)
		) return null;
		const objectives = value.objectives;
		const hasValidObjectives = objectives
			&& ['height', 'density'].every((key) => {
				const objective = objectives[key as keyof TableLayoutObjectives];
				return typeof objective?.enabled === 'boolean' && Number.isFinite(objective.weight);
			});
		return {
			...(value as Omit<PersistedTableLayoutState, 'objectives'>),
			settings,
			objectives: hasValidObjectives ? objectives : DEFAULT_TABLE_LAYOUT_OBJECTIVES
		};
	} catch {
		return null;
	}
};

const formatPixels = (value: number): string => String(Math.round(value * 100) / 100);
const formatPercent = (value: number): string => String(Math.round(value * 1000) / 10);

const fitColumnWidths = (widths: number[], targetWidth: number): number[] => {
	const sourceWidth = widths.reduce((sum, width) => sum + width, 0);
	if (sourceWidth === targetWidth) return widths;
	const fitted = widths.map((width) => Math.floor(width / sourceWidth * targetWidth));
	let remaining = targetWidth - fitted.reduce((sum, width) => sum + width, 0);
	for (let index = 0; remaining > 0; index = (index + 1) % fitted.length) {
		fitted[index] += 1;
		remaining -= 1;
	}
	return fitted;
};

interface TableStyleVisualDefinition {
	wrapperClassName: string;
	tableClassName: string;
	headerRowClassName: string;
	bodyRowClassName: (rowIndex: number) => string;
	cellClassName: string;
	headerCellClassName: string;
	footerClassName: string;
}

const TABLE_STYLE_VISUALS: Record<TableStylePresetId, TableStyleVisualDefinition> = {
	classic: {
		wrapperClassName: 'rounded-xl bg-card ring-1 ring-inset ring-border',
		tableClassName: 'text-foreground',
		headerRowClassName: 'bg-muted/50 text-foreground',
		bodyRowClassName: () => 'bg-card text-foreground',
		cellClassName: 'border-r border-b border-border',
		headerCellClassName: '',
		footerClassName: 'bg-foreground text-background'
	},
	swiss: {
		wrapperClassName: 'rounded-none bg-background ring-2 ring-inset ring-foreground',
		tableClassName: 'text-foreground',
		headerRowClassName: 'bg-foreground text-background',
		bodyRowClassName: (rowIndex) => rowIndex % 2 === 0 ? 'bg-muted/30 text-foreground' : 'bg-background text-foreground',
		cellClassName: 'border-r border-b border-foreground/35',
		headerCellClassName: 'border-background/35',
		footerClassName: 'bg-foreground text-background border-t border-background/30'
	},
	editorial: {
		wrapperClassName: 'rounded-none border-y-2 border-foreground bg-card',
		tableClassName: 'text-foreground',
		headerRowClassName: 'bg-card text-foreground',
		bodyRowClassName: () => 'bg-card text-foreground',
		cellClassName: 'border-r border-transparent border-b border-border',
		headerCellClassName: 'border-b-2 border-b-foreground',
		footerClassName: 'border-t-2 border-foreground bg-card text-foreground'
	},
	ledger: {
		wrapperClassName: 'rounded-sm bg-card ring-1 ring-inset ring-border',
		tableClassName: 'text-foreground tabular-nums',
		headerRowClassName: 'bg-muted text-foreground',
		bodyRowClassName: (rowIndex) => rowIndex % 2 === 0 ? 'bg-muted/35 text-foreground' : 'bg-card text-foreground',
		cellClassName: 'border-r border-b border-border',
		headerCellClassName: '',
		footerClassName: 'bg-foreground text-background'
	},
	terminal: {
		wrapperClassName: 'rounded-lg bg-foreground ring-1 ring-inset ring-foreground',
		tableClassName: 'text-background tabular-nums',
		headerRowClassName: 'bg-background/15 text-background',
		bodyRowClassName: (rowIndex) => rowIndex % 2 === 0 ? 'bg-background/5 text-background' : 'bg-foreground text-background',
		cellClassName: 'border-r border-b border-background/20',
		headerCellClassName: 'border-background/30',
		footerClassName: 'border-t border-background/25 bg-foreground text-background'
	},
	soft: {
		wrapperClassName: 'rounded-2xl bg-card shadow-sm ring-1 ring-inset ring-border',
		tableClassName: 'text-foreground',
		headerRowClassName: 'bg-primary/10 text-foreground',
		bodyRowClassName: (rowIndex) => rowIndex % 2 === 0 ? 'bg-muted/20 text-foreground' : 'bg-card text-foreground',
		cellClassName: 'border-r border-b border-border/70',
		headerCellClassName: '',
		footerClassName: 'border-t border-border bg-muted/50 text-foreground'
	},
	report: {
		wrapperClassName: 'rounded-none border-t-4 border-primary bg-card ring-1 ring-inset ring-border',
		tableClassName: 'text-foreground',
		headerRowClassName: 'bg-primary text-primary-foreground',
		bodyRowClassName: (rowIndex) => rowIndex % 2 === 0 ? 'bg-muted/30 text-foreground' : 'bg-card text-foreground',
		cellClassName: 'border-r border-b border-border',
		headerCellClassName: 'border-primary-foreground/25',
		footerClassName: 'bg-foreground text-background'
	},
	gallery: {
		wrapperClassName: 'rounded-none bg-background',
		tableClassName: 'text-foreground',
		headerRowClassName: 'bg-background text-foreground',
		bodyRowClassName: () => 'bg-background text-foreground',
		cellClassName: 'border-r border-transparent border-b border-border/70',
		headerCellClassName: 'border-b-2 border-b-foreground',
		footerClassName: 'border-t border-foreground bg-background text-foreground'
	}
};

interface TablePreviewProps {
	table: ParsedMarkdownTable;
	settings: TableLayoutSettings;
	columnWidths: number[];
	cellFontScales?: number[][];
	layout?: 'fixed' | 'auto';
	caption?: string;
	logoUrl?: string;
}

const TablePreview: React.FC<TablePreviewProps> = ({
	table,
	settings,
	columnWidths,
	cellFontScales,
	layout = 'fixed',
	caption = '',
	logoUrl = ''
}) => {
	const rows = [table.headers, ...table.rows];
	const stylePreset = getTableStylePreset(settings.stylePreset);
	const styleVisual = TABLE_STYLE_VISUALS[stylePreset.id];
	const captureRef = useRef<HTMLDivElement>(null);
	const [copyState, setCopyState] = useState<'idle' | 'copying' | 'success' | 'error'>('idle');
	const tableLabel = layout === 'auto' ? '浏览器自动布局表格' : '加权综合最优布局表格';
	const normalizedCaption = caption.trim();

	const handleCopyImage = async () => {
		if (!captureRef.current) return;
		setCopyState('copying');
		try {
			const backgroundColor = getComputedStyle(captureRef.current).backgroundColor;
			const dataUrl = await domToPng(captureRef.current, {scale: 2, quality: 1, backgroundColor});
			const blob = await fetch(dataUrl).then((response) => response.blob());
			await navigator.clipboard.write([new ClipboardItem({'image/png': blob})]);
			setCopyState('success');
		} catch {
			setCopyState('error');
		}
	};

	return (
		<div
			className="group relative"
			style={{width: settings.targetWidth}}
			onMouseLeave={() => setCopyState('idle')}
		>
				<div ref={captureRef} className={`overflow-hidden ${styleVisual.wrapperClassName}`}>
						<table
							aria-label={tableLabel}
							className={`${layout === 'auto' ? 'table-auto' : 'table-fixed'} w-full border-separate border-spacing-0 ${styleVisual.tableClassName}`}
							style={{fontFamily: stylePreset.fontFamily}}
					>
						{layout === 'fixed' && (
							<colgroup>
								{columnWidths.map((width, index) => <col key={index} style={{width}} />)}
							</colgroup>
						)}
						<tbody>
							{rows.map((row, rowIndex) => (
								<tr key={rowIndex} className={rowIndex === 0 ? styleVisual.headerRowClassName : styleVisual.bodyRowClassName(rowIndex)}>
										{row.map((cell, columnIndex) => {
											const alignment = table.alignments[columnIndex];
											const fontScale = layout === 'auto' ? 1 : cellFontScales?.[rowIndex]?.[columnIndex] ?? 1;
										const alignmentClass = alignment === 'center'
											? 'text-center'
											: alignment === 'right'
												? 'text-right'
												: 'text-left';
										return (
											<td
												key={columnIndex}
											className={`box-border ${styleVisual.cellClassName} ${rowIndex === 0 ? styleVisual.headerCellClassName : ''} ${alignmentClass} ${
												settings.allowWrap ? 'whitespace-pre-wrap' : 'truncate whitespace-nowrap'
											}`}
											style={{
												padding: `${settings.cellPaddingY}px ${settings.cellPaddingX}px`,
												fontSize: settings.fontSize * fontScale,
												fontWeight: rowIndex === 0 ? stylePreset.headerFontWeight : stylePreset.bodyFontWeight,
													lineHeight: settings.lineHeight,
													overflowWrap: settings.allowWrap ? 'anywhere' : 'normal',
													wordBreak: 'normal',
													minWidth: layout === 'auto' ? settings.minColumnWidth : undefined
												}}
											>
												{getPlainCellText(cell)}
											</td>
										);
									})}
								</tr>
							))}
						</tbody>
						</table>
						{(normalizedCaption || logoUrl) && (
								<div className={`flex min-h-10 items-center gap-3 px-4 py-2 ${styleVisual.footerClassName}`}>
									{normalizedCaption && (
										<p className="min-w-0 flex-1 whitespace-pre-wrap text-xs font-normal italic leading-4 opacity-60">{normalizedCaption}</p>
									)}
									{logoUrl && (
										<img src={logoUrl} alt="表格 Logo" className="ml-auto max-h-5 max-w-20 shrink-0 object-contain opacity-70" />
								)}
							</div>
						)}
				</div>
			<Button
					type="button"
					variant="secondary"
					size="sm"
					className="absolute right-2 top-2 z-10 gap-1.5 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
					onClick={() => void handleCopyImage()}
					disabled={copyState === 'copying'}
					aria-label={`复制${tableLabel}为图片`}
				>
					{copyState === 'copying' ? <LoaderCircle className="animate-spin" /> : copyState === 'success' ? <Check /> : <Copy />}
					{copyState === 'copying' ? '复制中' : copyState === 'success' ? '已复制' : copyState === 'error' ? '复制失败' : '复制图片'}
			</Button>
		</div>
	);
};

interface SplitPaneDividerProps {
	value: number;
	min: number;
	max: number;
	onChange: (width: number) => void;
}

const SplitPaneDivider: React.FC<SplitPaneDividerProps> = ({value, min, max, onChange}) => {
	const clamp = useCallback((width: number) => Math.min(max, Math.max(min, Math.round(width))), [max, min]);
	const beginMouseDrag = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
		event.preventDefault();
		const startX = event.clientX;
		const startWidth = value;
		const handleMove = (moveEvent: MouseEvent) => {
			onChange(clamp(startWidth + moveEvent.clientX - startX));
		};
		const handleUp = () => {
			window.removeEventListener('mousemove', handleMove);
			window.removeEventListener('mouseup', handleUp);
		};
		window.addEventListener('mousemove', handleMove);
		window.addEventListener('mouseup', handleUp);
	}, [clamp, onChange, value]);
	const beginTouchDrag = useCallback((event: React.TouchEvent<HTMLDivElement>) => {
		const touch = event.touches[0];
		if (!touch) return;
		const startX = touch.clientX;
		const startWidth = value;
		const handleMove = (moveEvent: TouchEvent) => {
			const nextTouch = moveEvent.touches[0];
			if (!nextTouch) return;
			moveEvent.preventDefault();
			onChange(clamp(startWidth + nextTouch.clientX - startX));
		};
		const handleEnd = () => {
			window.removeEventListener('touchmove', handleMove);
			window.removeEventListener('touchend', handleEnd);
			window.removeEventListener('touchcancel', handleEnd);
		};
		window.addEventListener('touchmove', handleMove, {passive: false});
		window.addEventListener('touchend', handleEnd);
		window.addEventListener('touchcancel', handleEnd);
	}, [clamp, onChange, value]);

	return (
		<div
			role="separator"
			tabIndex={0}
			aria-label="调整左右区域宽度"
			aria-orientation="vertical"
			aria-valuemin={min}
			aria-valuemax={max}
			aria-valuenow={value}
			className="group relative hidden min-h-full w-5 touch-none select-none cursor-col-resize items-start justify-center outline-none before:absolute before:inset-y-0 before:left-1/2 before:w-px before:bg-border lg:flex"
			onMouseDown={beginMouseDrag}
			onTouchStart={beginTouchDrag}
			onKeyDown={(event) => {
				if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
				event.preventDefault();
				const direction = event.key === 'ArrowRight' ? 1 : -1;
				onChange(clamp(value + direction * (event.shiftKey ? 10 : 1)));
			}}
		>
			<span className="sticky top-24 z-10 mt-32 flex h-12 w-3 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-sm transition-colors group-hover:border-primary group-hover:text-primary group-focus:border-primary group-focus:text-primary">
				<GripVertical className="size-3" />
			</span>
		</div>
	);
};

const ToolbarMetric: React.FC<{label: string; value: string; detail: string}> = ({label, value, detail}) => (
	<span className="flex min-w-0 items-baseline gap-1.5 px-2.5 py-1" title={detail}>
		<span className="text-[10px] text-muted-foreground">{label}</span>
		<span className="font-mono text-xs font-medium tabular-nums text-foreground">{value}</span>
	</span>
);

interface ObjectiveControlProps {
	id: string;
	title: string;
	description: string;
	checked: boolean;
	weight: number;
	disableToggle: boolean;
	weightLocked: boolean;
	onCheckedChange: (checked: boolean) => void;
	onWeightChange: (weight: number) => void;
}

const ObjectiveControl: React.FC<ObjectiveControlProps> = ({
	id,
	title,
	description,
	checked,
	weight,
	disableToggle,
	weightLocked,
	onCheckedChange,
	onWeightChange
}) => (
	<div className={`rounded-lg border p-3 ${checked ? 'border-primary/30 bg-primary/5' : 'border-border bg-muted/20'}`}>
		<div className="flex items-center gap-2.5">
			<Checkbox
				id={id}
				checked={checked}
				disabled={disableToggle}
				onCheckedChange={(value) => onCheckedChange(value === true)}
			/>
			<Label htmlFor={id} className="min-w-0 flex-1 cursor-pointer text-sm font-medium">{title}</Label>
			<span className="shrink-0 font-mono text-xs tabular-nums text-foreground">{weight}%</span>
		</div>
		<p className="ml-6 mt-2 text-xs leading-5 text-muted-foreground">{description}</p>
		<Slider
			value={[weight]}
			min={0}
			max={100}
			step={5}
			disabled={!checked || weightLocked}
			onValueChange={([value]) => onWeightChange(value)}
			className="mt-3"
			aria-label={`${title}权重百分比`}
		/>
	</div>
);

const TABLE_STYLE_THUMBNAILS: Record<TableStylePresetId, {frame: string; header: string; row: string}> = {
	classic: {
		frame: 'rounded-md bg-card ring-1 ring-inset ring-border',
		header: 'bg-muted',
		row: 'border-t border-border bg-card'
	},
	swiss: {
		frame: 'rounded-none bg-background ring-2 ring-inset ring-foreground',
		header: 'bg-foreground',
		row: 'border-t border-foreground/40 bg-background'
	},
	editorial: {
		frame: 'rounded-none border-y-2 border-foreground bg-card',
		header: 'border-b-2 border-foreground bg-card',
		row: 'border-t border-border bg-card'
	},
	ledger: {
		frame: 'rounded-sm bg-card ring-1 ring-inset ring-border',
		header: 'bg-muted',
		row: 'border-t border-border bg-muted/50'
	},
	terminal: {
		frame: 'rounded-md bg-foreground ring-1 ring-inset ring-foreground',
		header: 'bg-background/25',
		row: 'border-t border-background/20 bg-background/10'
	},
	soft: {
		frame: 'rounded-lg bg-card shadow-sm ring-1 ring-inset ring-border',
		header: 'bg-primary/15',
		row: 'border-t border-border/70 bg-muted/20'
	},
	report: {
		frame: 'rounded-none border-t-4 border-primary bg-card ring-1 ring-inset ring-border',
		header: 'bg-primary',
		row: 'border-t border-border bg-card'
	},
	gallery: {
		frame: 'rounded-none bg-background',
		header: 'border-b-2 border-foreground bg-background',
		row: 'border-t border-border/70 bg-background'
	}
};

const TableStylePicker: React.FC<{
	value: TableStylePresetId;
	onChange: (value: TableStylePresetId) => void;
}> = ({value, onChange}) => (
	<div className="col-span-2 space-y-2.5">
		<div className="flex items-center justify-between gap-3">
			<Label>经典设计风格</Label>
			<span className="text-[11px] text-muted-foreground">参与测量与 Profile</span>
		</div>
		<div className="grid grid-cols-2 gap-2">
			{TABLE_STYLE_PRESETS.map((preset) => {
				const selected = value === preset.id;
				const thumbnail = TABLE_STYLE_THUMBNAILS[preset.id];
				return (
					<button
						key={preset.id}
						type="button"
						aria-pressed={selected}
						onClick={() => onChange(preset.id)}
						className={`flex min-w-0 items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${
							selected ? 'border-primary bg-primary/5' : 'border-border bg-background hover:bg-muted/50'
						}`}
					>
						<span className={`grid h-9 w-11 shrink-0 grid-rows-[10px_1fr_1fr] overflow-hidden ${thumbnail.frame}`} aria-hidden="true">
							<span className={thumbnail.header} />
							<span className={thumbnail.row} />
							<span className={thumbnail.row} />
						</span>
						<span className="min-w-0">
							<span className="block truncate text-xs font-medium text-foreground">{preset.label}</span>
							<span className="mt-0.5 block line-clamp-2 text-[10px] leading-3.5 text-muted-foreground">{preset.description}</span>
						</span>
					</button>
				);
			})}
		</div>
	</div>
);

interface TableDecorationControlsProps {
	value: TableDecorationState;
	error: string | null;
	onChange: (value: TableDecorationState) => void;
	onLogoFileChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
}

const TableDecorationControls: React.FC<TableDecorationControlsProps> = ({value, error, onChange, onLogoFileChange}) => (
	<div className="col-span-2 space-y-2.5 rounded-lg border border-border bg-muted/20 p-3">
		<div className="flex items-start justify-between gap-3">
			<div>
				<Label htmlFor="table-decoration-enabled">Caption 与 Logo</Label>
				<p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">关闭时保留配置，但不进入预览、PNG 或 API 输出。</p>
			</div>
			<div className="flex items-center gap-2">
				<ImageIcon className="size-4 shrink-0 text-muted-foreground" />
				<Switch
					id="table-decoration-enabled"
					checked={value.enabled}
					onCheckedChange={(enabled) => onChange({...value, enabled})}
					aria-label="启用 Caption 与 Logo"
				/>
			</div>
		</div>
		<Input
			id="table-caption"
			value={value.caption}
			disabled={!value.enabled}
			maxLength={160}
			placeholder="可选，例如：数据来源：LovStudio"
			onChange={(event) => onChange({...value, caption: event.target.value})}
		/>
		<div className="flex min-h-9 items-center gap-2">
			<input
				id="table-logo-upload"
				type="file"
				accept="image/png,image/jpeg,image/webp,image/svg+xml"
				className="sr-only"
				disabled={!value.enabled}
				onChange={onLogoFileChange}
			/>
			<Button type="button" variant="outline" size="sm" asChild>
				<label
					htmlFor="table-logo-upload"
					className={value.enabled ? 'cursor-pointer' : 'pointer-events-none cursor-not-allowed opacity-50'}
					aria-disabled={!value.enabled}
				>
					<Upload /> {value.logoUrl ? '更换 Logo' : '选择 Logo'}
				</label>
			</Button>
			{value.logoUrl && (
				<>
					<span className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-border bg-background px-2 py-1">
						<img src={value.logoUrl} alt="已配置 Logo" className="h-6 max-w-24 object-contain" />
						<span className="truncate text-[11px] text-muted-foreground">已存于本机</span>
					</span>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className="size-8 shrink-0"
						disabled={!value.enabled}
						onClick={() => onChange({...value, logoUrl: ''})}
						aria-label="移除 Logo"
					>
						<X />
					</Button>
				</>
			)}
		</div>
		{error && <p role="alert" className="text-[11px] text-destructive">{error}</p>}
	</div>
);

interface TableLayoutProfileManagerProps {
	currentModel: string;
	currentDecorationModel: string;
	settings: TableLayoutSettings;
	objectives: TableLayoutObjectives;
	decoration: TableDecorationState;
	onApplyModel: (model: TableLayoutModelState, decoration?: TableDecorationState) => void;
}

const TableLayoutProfileManager: React.FC<TableLayoutProfileManagerProps> = ({
	currentModel,
	currentDecorationModel,
	settings,
	objectives,
	decoration,
	onApplyModel
}) => {
	const {user, isLoading: authLoading} = useAuth();
	const [profiles, setProfiles] = useState(readTableLayoutProfiles);
	const [selectedProfileId, setSelectedProfileId] = useState('');
	const [dialogMode, setDialogMode] = useState<'create' | 'rename' | null>(null);
	const [profileName, setProfileName] = useState('');
	const [profileNameError, setProfileNameError] = useState<string | null>(null);
	const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
	const [syncState, setSyncState] = useState<'local' | 'syncing' | 'synced' | 'error'>('local');
	const [syncError, setSyncError] = useState<string | null>(null);
	const [apiCopyState, setApiCopyState] = useState<'idle' | 'copying' | 'success' | 'error'>('idle');
	const profilesRef = useRef(profiles);
	const syncInFlightRef = useRef(false);
	const profileOwnerRef = useRef<string | null>(null);
	const selectedProfile = profiles.find((profile) => profile.id === selectedProfileId) ?? null;
	const profileIsDirty = Boolean(selectedProfile && (
		selectedProfile.model !== currentModel
		|| !selectedProfile.decoration
		|| encodeTableDecorationModel(selectedProfile.decoration) !== currentDecorationModel
	));

	useEffect(() => {
		profilesRef.current = profiles;
		if (authLoading) return;
		const owner = user?.id ?? 'guest';
		if (profileOwnerRef.current !== owner) return;
		const storageKey = user ? getUserProfileStorageKey(user.id) : TABLE_LAYOUT_PROFILES_STORAGE_KEY;
		window.localStorage.setItem(storageKey, JSON.stringify(profiles));
	}, [authLoading, profiles, user]);

	const syncProfilesFromCloud = useCallback(async () => {
		if (!user || syncInFlightRef.current) return;
		syncInFlightRef.current = true;
		setSyncState('syncing');
		setSyncError(null);
		try {
			const pendingDeletions = readProfileDeletions(user.id);
			await Promise.all(pendingDeletions.map((profileId) => deleteMableLayoutProfile(user.id, profileId)));
			const remoteProfiles = await listMableLayoutProfiles(user.id);
			const merged = mergeMableLayoutProfiles(profilesRef.current, remoteProfiles, readLastProfileSync(user.id));
			const uploaded = await Promise.all(merged.toUpsert.map((profile) => upsertMableLayoutProfile(user.id, profile)));
			const uploadedById = new Map(uploaded.map((profile) => [profile.id, profile]));
			const finalProfiles = merged.profiles
				.map((profile) => uploadedById.get(profile.id) ?? profile)
				.sort((a, b) => b.updatedAt - a.updatedAt);
			profilesRef.current = finalProfiles;
			setProfiles(finalProfiles);
			writeProfileDeletions(user.id, []);
			window.localStorage.setItem(getProfileSyncStorageKey(user.id), String(Date.now()));
			setSyncState('synced');
		} catch (error) {
			setSyncState('error');
			setSyncError(error instanceof Error ? error.message : '云同步失败');
		} finally {
			syncInFlightRef.current = false;
		}
	}, [user]);

	useEffect(() => {
		if (authLoading) return;
		if (!user) {
			const localProfiles = readTableLayoutProfiles();
			profileOwnerRef.current = 'guest';
			profilesRef.current = localProfiles;
			setProfiles(localProfiles);
			setSelectedProfileId('');
			window.localStorage.setItem(TABLE_LAYOUT_PROFILES_STORAGE_KEY, JSON.stringify(localProfiles));
			setSyncState('local');
			setSyncError(null);
			return;
		}

		const cachedProfiles = readUserProfiles(user.id);
		profileOwnerRef.current = user.id;
		profilesRef.current = cachedProfiles;
		setProfiles(cachedProfiles);
		setSelectedProfileId('');
		window.localStorage.setItem(getUserProfileStorageKey(user.id), JSON.stringify(cachedProfiles));
		void syncProfilesFromCloud();
	}, [authLoading, syncProfilesFromCloud, user]);

	useEffect(() => {
		if (!user) return;
		const handleFocus = () => void syncProfilesFromCloud();
		window.addEventListener('focus', handleFocus);
		return () => window.removeEventListener('focus', handleFocus);
	}, [syncProfilesFromCloud, user]);

	const syncProfileChange = useCallback(async (profile: TableLayoutProfile) => {
		if (!user) return;
		setSyncState('syncing');
		setSyncError(null);
		try {
			const synced = await upsertMableLayoutProfile(user.id, profile);
			setProfiles((current) => current.map((candidate) => candidate.id === profile.id ? synced : candidate));
			window.localStorage.setItem(getProfileSyncStorageKey(user.id), String(Date.now()));
			setSyncState('synced');
		} catch (error) {
			setSyncState('error');
			setSyncError(error instanceof Error ? error.message : '云同步失败');
		}
	}, [user]);

	useEffect(() => {
		if (selectedProfileId) return;
		const requestedProfileName = new URLSearchParams(window.location.search).get(TABLE_LAYOUT_PROFILE_PARAM);
		const requestedProfile = requestedProfileName
			? profiles.find((profile) => profile.name === requestedProfileName)
			: null;
		if (requestedProfile) {
			const requestedModel = decodeTableLayoutModel(requestedProfile.model);
			if (requestedModel) {
				setSelectedProfileId(requestedProfile.id);
				if (
					requestedProfile.model !== currentModel
					|| !requestedProfile.decoration
					|| encodeTableDecorationModel(requestedProfile.decoration) !== currentDecorationModel
				) onApplyModel(
					requestedModel,
					requestedProfile.decoration ? normalizeTableDecoration(requestedProfile.decoration) : undefined
				);
				return;
			}
		}
		const matchingProfile = profiles.find((profile) =>
			profile.name === requestedProfileName
			&& profile.model === currentModel
			&& profile.decoration
			&& encodeTableDecorationModel(profile.decoration) === currentDecorationModel
		) ?? profiles.find((profile) =>
			profile.model === currentModel
			&& profile.decoration
			&& encodeTableDecorationModel(profile.decoration) === currentDecorationModel
		);
		if (matchingProfile) setSelectedProfileId(matchingProfile.id);
	}, [currentDecorationModel, currentModel, onApplyModel, profiles, selectedProfileId]);

	useEffect(() => {
		const profileName = selectedProfile && !profileIsDirty ? selectedProfile.name : null;
		const url = new URL(window.location.href);
		if (
			url.searchParams.get(TABLE_LAYOUT_PROFILE_PARAM) === profileName
			&& url.searchParams.get(TABLE_LAYOUT_MODEL_PARAM) === currentModel
			&& url.searchParams.get(TABLE_DECORATION_MODEL_PARAM) === currentDecorationModel
		) return;
		url.searchParams.delete(TABLE_LAYOUT_PROFILE_PARAM);
		url.searchParams.delete(TABLE_LAYOUT_MODEL_PARAM);
		url.searchParams.delete(TABLE_DECORATION_MODEL_PARAM);
		if (profileName) url.searchParams.set(TABLE_LAYOUT_PROFILE_PARAM, profileName);
		url.searchParams.set(TABLE_LAYOUT_MODEL_PARAM, currentModel);
		url.searchParams.set(TABLE_DECORATION_MODEL_PARAM, currentDecorationModel);
		window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
	}, [currentDecorationModel, currentModel, profileIsDirty, selectedProfile]);

	const openProfileDialog = (mode: 'create' | 'rename') => {
		setDialogMode(mode);
		setProfileName(mode === 'rename' && selectedProfile ? selectedProfile.name : `排版 ${profiles.length + 1}`);
		setProfileNameError(null);
	};

	const handleProfileDialogSubmit = (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const name = profileName.trim();
		if (!name) {
			setProfileNameError('请输入 Profile 名称。');
			return;
		}
		const duplicate = profiles.some((profile) =>
			profile.name.toLocaleLowerCase() === name.toLocaleLowerCase()
			&& (dialogMode !== 'rename' || profile.id !== selectedProfileId)
		);
		if (duplicate) {
			setProfileNameError('已存在同名 Profile。');
			return;
		}
		const now = Date.now();
		if (dialogMode === 'rename' && selectedProfile) {
			const renamedProfile = {...selectedProfile, name, updatedAt: now};
			setApiCopyState('idle');
			setProfiles((current) => current.map((profile) =>
				profile.id === selectedProfile.id ? renamedProfile : profile
			));
			void syncProfileChange(renamedProfile);
		} else {
			const profile: TableLayoutProfile = {
				id: crypto.randomUUID(),
				name,
				model: currentModel,
				decoration,
				createdAt: now,
				updatedAt: now
			};
			setProfiles((current) => [...current, profile]);
			setSelectedProfileId(profile.id);
			setApiCopyState('idle');
			void syncProfileChange(profile);
		}
		setDialogMode(null);
	};

	const handleSaveProfile = () => {
		if (!selectedProfile) {
			openProfileDialog('create');
			return;
		}
		const updatedProfile = {...selectedProfile, model: currentModel, decoration, updatedAt: Date.now()};
		setApiCopyState('idle');
		setProfiles((current) => current.map((profile) =>
			profile.id === selectedProfile.id
				? updatedProfile
				: profile
		));
		void syncProfileChange(updatedProfile);
	};

	const handleSelectProfile = (profileId: string) => {
		const profile = profiles.find((candidate) => candidate.id === profileId);
		if (!profile) return;
		const model = decodeTableLayoutModel(profile.model);
		if (!model) return;
		setApiCopyState('idle');
		setSelectedProfileId(profile.id);
		onApplyModel(model, profile.decoration ? normalizeTableDecoration(profile.decoration) : undefined);
	};

	const handleCopyProfileApi = async () => {
		if (!selectedProfile) return;
		setApiCopyState('copying');
		try {
			await navigator.clipboard.writeText(createMableProfileApiCurl(selectedProfile));
			setApiCopyState('success');
		} catch {
			setApiCopyState('error');
		}
	};

	const handleDeleteProfile = () => {
		if (!selectedProfile) return;
		const profileId = selectedProfile.id;
		setProfiles((current) => current.filter((profile) => profile.id !== selectedProfile.id));
		setSelectedProfileId('');
		setApiCopyState('idle');
		setDeleteDialogOpen(false);
		if (!user) return;
		writeProfileDeletions(user.id, [...readProfileDeletions(user.id), profileId]);
		setSyncState('syncing');
		setSyncError(null);
		void deleteMableLayoutProfile(user.id, profileId)
			.then(() => {
				writeProfileDeletions(user.id, readProfileDeletions(user.id).filter((id) => id !== profileId));
				window.localStorage.setItem(getProfileSyncStorageKey(user.id), String(Date.now()));
				setSyncState('synced');
			})
			.catch((error: unknown) => {
				setSyncState('error');
				setSyncError(error instanceof Error ? error.message : '云同步失败');
			});
	};

	const objectiveLabel = objectives.height.enabled && objectives.density.enabled
		? `高度 ${objectives.height.weight}% · 密度 ${objectives.density.weight}%`
		: objectives.height.enabled ? '仅高度' : '仅密度';
	const parameterItems = [
		['风格', getTableStylePreset(settings.stylePreset).label],
		['宽度', `${formatPixels(settings.targetWidth)}px`],
		['字号', `${formatPixels(settings.fontSize)}px`],
		['局部下限', `${formatPixels(settings.minFontScale)}%`],
		['行高', formatPixels(settings.lineHeight)],
		['内边距', `${formatPixels(settings.cellPaddingX)}×${formatPixels(settings.cellPaddingY)}px`],
		['最小列宽', `${formatPixels(settings.minColumnWidth)}px`],
		['换行', settings.allowWrap ? '允许' : '单行省略'],
		['目标', objectiveLabel],
		['Caption', !decoration.enabled ? '已停用' : decoration.caption.trim() ? decoration.caption : '隐藏'],
		['Logo', !decoration.enabled ? '已停用' : decoration.logoUrl ? '已配置' : '未配置']
	];

	return (
		<>
			<div className="space-y-3 border-b border-border bg-muted/20 px-4 py-3.5">
				<div className="flex items-start justify-between gap-3">
					<div>
						<div className="flex items-center gap-2">
							<p className="text-sm font-medium">排版 Profile</p>
							<span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
								profileIsDirty ? 'bg-primary/10 text-primary' : selectedProfile ? 'bg-muted text-foreground' : 'bg-muted text-muted-foreground'
							}`}>
								{profileIsDirty ? '有未保存修改' : selectedProfile ? '已保存' : '未保存'}
							</span>
						</div>
						<p className="mt-1 font-mono text-[11px] text-muted-foreground">
							{selectedProfile && !profileIsDirty ? `profile=${selectedProfile.name} · ` : ''}m={currentModel} · d={currentDecorationModel}
						</p>
					</div>
					<div className="text-right text-[11px] text-muted-foreground">
						<p>{profiles.length} 个 Profile</p>
						{authLoading ? (
							<p>正在检查账号</p>
						) : user ? (
							syncState === 'error' ? (
								<button
									type="button"
									className="text-destructive underline-offset-2 hover:underline"
									title={syncError ?? undefined}
									onClick={() => void syncProfilesFromCloud()}
								>
									同步失败，重试
								</button>
							) : (
								<p>{syncState === 'syncing' ? '正在同步' : syncState === 'local' ? '等待同步' : '云端已同步'}</p>
							)
						) : (
							<a
								className="text-primary underline-offset-2 hover:underline"
								href={`/auth?redirect=${encodeURIComponent(`${window.location.pathname}${window.location.search}`)}`}
							>
								登录后云同步
							</a>
						)}
					</div>
				</div>

				<div className="flex items-center gap-2">
					<Select value={profileIsDirty ? undefined : selectedProfileId || undefined} onValueChange={handleSelectProfile}>
						<SelectTrigger size="sm" className="min-w-0 flex-1 bg-background" aria-label="切换排版 Profile">
							<SelectValue placeholder={profileIsDirty && selectedProfile ? `${selectedProfile.name}（已修改）` : '选择已保存的 Profile'} />
						</SelectTrigger>
						<SelectContent align="start">
							{profiles.map((profile) => (
								<SelectItem key={profile.id} value={profile.id}>{profile.name}</SelectItem>
							))}
						</SelectContent>
					</Select>
					<Button size="sm" onClick={handleSaveProfile}>
						<Save /> {selectedProfile ? '保存' : '保存为 Profile'}
					</Button>
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button variant="outline" size="icon-sm" aria-label="管理排版 Profile">
								<MoreHorizontal />
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							<DropdownMenuItem disabled={!selectedProfile || apiCopyState === 'copying'} onSelect={() => void handleCopyProfileApi()}>
								{apiCopyState === 'copying' ? <LoaderCircle className="animate-spin" /> : apiCopyState === 'success' ? <Check /> : <Code2 />}
								{apiCopyState === 'success' ? 'API 已复制' : apiCopyState === 'error' ? '复制失败，重试' : '复制为 API'}
							</DropdownMenuItem>
							<DropdownMenuSeparator />
							<DropdownMenuItem onSelect={() => openProfileDialog('create')}>
								<Plus /> 另存为新 Profile
							</DropdownMenuItem>
							<DropdownMenuItem disabled={!selectedProfile} onSelect={() => openProfileDialog('rename')}>
								<Pencil /> 重命名
							</DropdownMenuItem>
							<DropdownMenuSeparator />
							<DropdownMenuItem variant="destructive" disabled={!selectedProfile} onSelect={() => setDeleteDialogOpen(true)}>
								<Trash2 /> 删除
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				</div>

				<div className="flex flex-wrap gap-x-3 gap-y-1.5 rounded-lg border border-border/70 bg-background/70 px-3 py-2">
					{parameterItems.map(([label, value]) => (
						<span key={label} className="text-[11px] leading-4 text-muted-foreground">
							<span className="mr-1 text-foreground">{label}</span>{value}
						</span>
					))}
				</div>
			</div>

			<Dialog open={dialogMode !== null} onOpenChange={(open) => !open && setDialogMode(null)}>
				<DialogContent>
					<form onSubmit={handleProfileDialogSubmit} className="space-y-4">
						<DialogHeader>
							<DialogTitle>{dialogMode === 'rename' ? '重命名 Profile' : '保存为新 Profile'}</DialogTitle>
							<DialogDescription>
								Profile 保存排版参数、优化目标、Caption 与 Logo；登录后自动云同步，不包含 Markdown 表格内容。
							</DialogDescription>
						</DialogHeader>
						<div className="space-y-2">
							<Label htmlFor="table-layout-profile-name">Profile 名称</Label>
							<Input
								id="table-layout-profile-name"
								value={profileName}
								onChange={(event) => {
									setProfileName(event.target.value);
									setProfileNameError(null);
								}}
								maxLength={40}
								autoFocus
								aria-invalid={Boolean(profileNameError)}
							/>
							{profileNameError && <p className="text-xs text-destructive">{profileNameError}</p>}
						</div>
						<DialogFooter>
							<Button type="button" variant="outline" onClick={() => setDialogMode(null)}>取消</Button>
							<Button type="submit">{dialogMode === 'rename' ? '保存名称' : '创建 Profile'}</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>

			<AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>删除“{selectedProfile?.name}”？</AlertDialogTitle>
						<AlertDialogDescription>
							Profile 将从{user ? '本机与云端' : '本机'}移除，当前页面参数不会改变。
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>取消</AlertDialogCancel>
						<AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={handleDeleteProfile}>删除</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
};

export const TableLayoutLab: React.FC = () => {
	const [persistedInitialState] = useState(readPersistedTableLayoutState);
	const [initialModel] = useState(readTableLayoutModel);
	const [markdown, setMarkdown] = useState(persistedInitialState?.markdown ?? SAMPLE_MARKDOWN);
	const [settings, setSettings] = useState(initialModel?.settings ?? persistedInitialState?.settings ?? DEFAULT_SETTINGS);
	const [objectives, setObjectives] = useState(initialModel?.objectives ?? persistedInitialState?.objectives ?? DEFAULT_TABLE_LAYOUT_OBJECTIVES);
	const [previewMode, setPreviewMode] = useState<'weighted' | 'auto'>('weighted');
	const [result, setResult] = useState<StrictTableLayoutResult | null>(null);
	const [tradeoffSummary, setTradeoffSummary] = useState<TableLayoutTradeoffSummary | null>(null);
	const [resultKey, setResultKey] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [isOptimizing, setIsOptimizing] = useState(false);
	const [isExporting, setIsExporting] = useState(false);
	const [exportNotice, setExportNotice] = useState<string | null>(null);
	const [inputPaneWidth, setInputPaneWidth] = useState(persistedInitialState?.inputPaneWidth ?? 390);
	const [inputPaneMaxWidth, setInputPaneMaxWidth] = useState(760);
	const [targetWidthInput, setTargetWidthInput] = useState(String(settings.targetWidth));
	const [decoration, setDecoration] = useState(readInitialTableDecoration);
	const [decorationError, setDecorationError] = useState<string | null>(null);
	const exportRef = useRef<HTMLDivElement>(null);
	const autoExportRef = useRef<HTMLDivElement>(null);
	const mainGridRef = useRef<HTMLDivElement>(null);
	const latestOptimizationKey = useRef('');
	const latestMeasurementKey = useRef('');
	const currentModel = useMemo(() => encodeTableLayoutModel({settings, objectives}), [objectives, settings]);
	const currentDecorationModel = useMemo(() => encodeTableDecorationModel(decoration), [decoration]);
	const measurementCache = useRef<{
		key: string;
		measured: MeasuredTableLayout;
		tradeoff: TableLayoutTradeoffSummary;
	} | null>(null);

	useEffect(() => {
		const previousTitle = document.title;
		document.title = 'Mable · 移动端自适应表格';
		return () => {
			document.title = previousTitle;
		};
	}, []);

	useEffect(() => {
		if (Number.isFinite(settings.minFontScale)) return;
		setSettings((current) => ({...current, minFontScale: DEFAULT_SETTINGS.minFontScale}));
	}, [settings.minFontScale]);

	useEffect(() => {
		if (TABLE_STYLE_PRESETS.some((preset) => preset.id === settings.stylePreset)) return;
		setSettings((current) => ({...current, stylePreset: DEFAULT_SETTINGS.stylePreset}));
	}, [settings.stylePreset]);

	useEffect(() => {
		const state: PersistedTableLayoutState = {markdown, settings, objectives, inputPaneWidth};
		window.localStorage.setItem(TABLE_LAYOUT_STORAGE_KEY, JSON.stringify(state));
	}, [inputPaneWidth, markdown, objectives, settings]);

	useEffect(() => {
		if (window.localStorage.getItem(TABLE_DECORATION_DEFAULT_MIGRATION_KEY)) return;
		setDecoration((current) => current.caption.trim()
			? current
			: {...current, caption: DEFAULT_TABLE_DECORATION.caption});
		window.localStorage.setItem(TABLE_DECORATION_DEFAULT_MIGRATION_KEY, '1');
	}, []);

	useEffect(() => {
		window.localStorage.setItem(TABLE_DECORATION_STORAGE_KEY, JSON.stringify(decoration));
	}, [decoration]);

	const parsedState = useMemo(() => {
		try {
			return {table: parseMarkdownTable(markdown), error: null};
		} catch (parseError) {
			return {
				table: null,
				error: parseError instanceof Error ? parseError.message : 'Markdown 表格解析失败。'
			};
		}
	}, [markdown]);

	const measurementKey = useMemo(() => JSON.stringify({markdown, settings}), [markdown, settings]);
	const optimizationKey = useMemo(() => JSON.stringify({measurementKey, objectives}), [measurementKey, objectives]);
	latestOptimizationKey.current = optimizationKey;
	latestMeasurementKey.current = measurementKey;
	const resultIsCurrent = result !== null && resultKey === optimizationKey;
	const minimumTargetWidth = Math.max(
		360,
		(parsedState.table?.headers.length ?? 1) * settings.minColumnWidth
	);

	const updateSetting = useCallback(<Key extends keyof TableLayoutSettings>(
		key: Key,
		value: TableLayoutSettings[Key]
	) => {
		setSettings((current) => ({...current, [key]: value}));
		setError(null);
		setExportNotice(null);
	}, []);
	const updateDecoration = useCallback((value: TableDecorationState) => {
		setDecoration(value);
		setDecorationError(null);
		setExportNotice(null);
	}, []);
	const handleLogoFileChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		event.target.value = '';
		if (!file) return;
		const supportedTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);
		if (!supportedTypes.has(file.type)) {
			setDecorationError('请选择 PNG、JPEG、WebP 或 SVG 图片。');
			return;
		}
		if (file.size > 1024 * 1024) {
			setDecorationError('Logo 请控制在 1 MB 以内。');
			return;
		}
		const reader = new FileReader();
		reader.onload = () => {
			if (typeof reader.result !== 'string') return;
			setDecoration((current) => ({...current, logoUrl: reader.result as string}));
			setDecorationError(null);
			setExportNotice(null);
		};
		reader.onerror = () => setDecorationError('Logo 读取失败，请重新选择。');
		reader.readAsDataURL(file);
	}, []);
	const applyTableLayoutModel = useCallback((model: TableLayoutModelState, modelDecoration?: TableDecorationState) => {
		setSettings(model.settings);
		setObjectives(model.objectives);
		if (modelDecoration) setDecoration(modelDecoration);
		setError(null);
		setExportNotice(null);
	}, []);
	const updateObjectiveEnabled = useCallback((key: keyof TableLayoutObjectives, enabled: boolean) => {
		setObjectives((current) => {
			if (current[key].enabled === enabled) return current;
			const otherKey = key === 'height' ? 'density' : 'height';
			if (!enabled) {
				if (!current[otherKey].enabled) return current;
				return {
					...current,
					[key]: {...current[key], enabled: false, weight: 0},
					[otherKey]: {...current[otherKey], weight: 100}
				};
			}
			return {
				...current,
				[key]: {...current[key], enabled: true, weight: 50},
				[otherKey]: {...current[otherKey], weight: 50}
			};
		});
		setError(null);
		setExportNotice(null);
	}, []);
	const updateObjectiveWeight = useCallback((key: keyof TableLayoutObjectives, requestedWeight: number) => {
		if (!Number.isFinite(requestedWeight)) return;
		setObjectives((current) => {
			const otherKey = key === 'height' ? 'density' : 'height';
			if (!current[key].enabled || !current[otherKey].enabled) return current;
			const weight = Math.round(Math.min(100, Math.max(0, requestedWeight)));
			return {
				...current,
				[key]: {...current[key], weight},
				[otherKey]: {...current[otherKey], weight: 100 - weight}
			};
		});
		setError(null);
		setExportNotice(null);
	}, []);

	useEffect(() => {
		const grid = mainGridRef.current;
		if (!grid) return;

		const measureSplitPane = () => {
			const isDesktop = window.matchMedia('(min-width: 1024px)').matches;
			const gridStyle = getComputedStyle(grid);
			const gridWidth = Math.floor(
				grid.getBoundingClientRect().width
				- (Number.parseFloat(gridStyle.paddingLeft) || 0)
				- (Number.parseFloat(gridStyle.paddingRight) || 0)
			);
			if (isDesktop) {
				const maximumInputWidth = Math.max(300, Math.floor(gridWidth - 20 - 420));
				setInputPaneMaxWidth(maximumInputWidth);
				setInputPaneWidth((current) => Math.min(current, maximumInputWidth));
			}
		};

		const observer = new ResizeObserver(measureSplitPane);
		observer.observe(grid);
		measureSplitPane();
		return () => observer.disconnect();
	}, []);

	const resizeInputPane = useCallback((requestedWidth: number) => {
		setInputPaneWidth(Math.min(inputPaneMaxWidth, Math.max(300, requestedWidth)));
	}, [inputPaneMaxWidth]);

	const resizeTargetWidth = useCallback((requestedWidth: number) => {
		updateSetting('targetWidth', Math.min(1200, Math.max(minimumTargetWidth, requestedWidth)));
	}, [minimumTargetWidth, updateSetting]);

	useEffect(() => {
		setTargetWidthInput(String(settings.targetWidth));
	}, [settings.targetWidth]);

	const commitTargetWidthInput = useCallback(() => {
		const requestedWidth = Number(targetWidthInput);
		if (!Number.isFinite(requestedWidth)) {
			setTargetWidthInput(String(settings.targetWidth));
			return;
		}
		const nextWidth = Math.round(Math.min(1200, Math.max(minimumTargetWidth, requestedWidth)));
		resizeTargetWidth(nextWidth);
		setTargetWidthInput(String(nextWidth));
	}, [minimumTargetWidth, resizeTargetWidth, settings.targetWidth, targetWidthInput]);

	const runOptimization = useCallback(async () => {
		if (!parsedState.table) {
			setError(parsedState.error);
			return;
		}
		const runKey = optimizationKey;
		const runMeasurementKey = measurementKey;
		const tableSnapshot = parsedState.table;
		const settingsSnapshot = settings;
		const objectivesSnapshot = objectives;
		setIsOptimizing(true);
		setError(null);
		try {
			const cachedMeasurement = measurementCache.current?.key === runMeasurementKey
				? measurementCache.current
				: null;
			let measured = cachedMeasurement?.measured ?? null;
			let tradeoff = cachedMeasurement?.tradeoff ?? null;
			if (!measured) {
				measured = await measureMarkdownTable(tableSnapshot, settingsSnapshot);
				if (latestMeasurementKey.current !== runMeasurementKey) return;
				tradeoff = analyzeTableLayoutTradeoff(measured, settingsSnapshot.targetWidth);
				measurementCache.current = {key: runMeasurementKey, measured, tradeoff};
			}
			if (!tradeoff) return;
			const nextResult = solveWeightedTableLayout(measured, settingsSnapshot.targetWidth, objectivesSnapshot);
			if (latestOptimizationKey.current !== runKey) return;
			setResult(nextResult);
			setTradeoffSummary(tradeoff);
			setResultKey(runKey);
		} catch (optimizationError) {
			if (latestOptimizationKey.current !== runKey) return;
			setResult(null);
			setTradeoffSummary(null);
			setResultKey(null);
			setError(optimizationError instanceof Error ? optimizationError.message : '多目标布局求解失败。');
		} finally {
			if (latestOptimizationKey.current === runKey) setIsOptimizing(false);
		}
	}, [measurementKey, objectives, optimizationKey, parsedState, settings]);

	useEffect(() => {
		if (!parsedState.table) return;
		if (resultKey === optimizationKey) return;
		const timer = window.setTimeout(() => void runOptimization(), result ? 140 : 0);
		return () => window.clearTimeout(timer);
	}, [optimizationKey, parsedState.table, result, resultKey, runOptimization]);

	const handleMarkdownChange = (value: string) => {
		setMarkdown(value);
		setResult(null);
		setTradeoffSummary(null);
		setResultKey(null);
		setError(null);
		setExportNotice(null);
	};

	const renderCurrentResultPng = async (): Promise<Blob | null> => {
		const currentExportElement = previewMode === 'weighted' ? exportRef.current : autoExportRef.current;
		if (!currentExportElement || !result || !resultIsCurrent) return null;
		const backgroundColor = getComputedStyle(currentExportElement).backgroundColor;
		const dataUrl = await domToPng(currentExportElement, {scale: 2, quality: 1, backgroundColor});
		return fetch(dataUrl).then((response) => response.blob());
	};

	const handleExport = async () => {
		setIsExporting(true);
		setExportNotice(null);
		try {
			const blob = await renderCurrentResultPng();
			if (!blob) return;
			const objectUrl = URL.createObjectURL(blob);
			const anchor = document.createElement('a');
			anchor.href = objectUrl;
			anchor.download = `mable-table-${previewMode}-${settings.targetWidth}px.png`;
			document.body.appendChild(anchor);
			anchor.click();
			anchor.remove();
			requestAnimationFrame(() => URL.revokeObjectURL(objectUrl));
			setExportNotice(`PNG 已生成 · ${Math.max(1, Math.round(blob.size / 1024))} KB`);
		} catch {
			setExportNotice('PNG 生成失败，请重新尝试。');
		} finally {
			setIsExporting(false);
		}
	};

	const candidateTotal = resultIsCurrent ? result.candidateCounts.reduce((sum, count) => sum + count, 0) : 0;
	const previewColumnWidths = result ? fitColumnWidths(result.columnWidths, settings.targetWidth) : [];
	const previewBrowserAutoWidths = result?.browserAutoColumnWidths ?? [];
	const activeTotalHeight = result
		? previewMode === 'weighted' ? result.totalHeight : result.browserAutoTotalHeight
		: 0;
	const activeInformationDensity = result
		? previewMode === 'weighted' ? result.informationDensity : result.browserAutoInformationDensity
		: 0;
	const activeHeightEfficiency = result
		? previewMode === 'weighted' ? result.heightEfficiency : result.browserAutoHeightEfficiency
		: 0;
	const heightDeltaFromAuto = result ? result.totalHeight - result.browserAutoTotalHeight : 0;
	const densityDeltaFromAuto = result ? result.informationDensity - result.browserAutoInformationDensity : 0;
	const weightedHeightComparison = heightDeltaFromAuto === 0
		? '与 Auto 高度相同'
		: `比 Auto ${heightDeltaFromAuto < 0 ? '低' : '高'} ${formatPixels(Math.abs(heightDeltaFromAuto))}px`;
	const weightedDensityComparison = Math.abs(densityDeltaFromAuto) < 0.0005
		? '与 Auto 密度相同'
		: `比 Auto ${densityDeltaFromAuto > 0 ? '高' : '低'} ${formatPercent(Math.abs(densityDeltaFromAuto))} 个百分点`;

	return (
		<main className="min-h-screen bg-background text-foreground lg:fixed lg:inset-0 lg:h-dvh lg:overflow-hidden">
			<header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur lg:h-16">
				<div className="mx-auto flex min-h-16 max-w-[1600px] flex-col items-stretch gap-3 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:py-0 lg:px-8">
					<div className="flex min-w-0 items-center gap-3">
						<div className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
							<Table2 className="size-5" />
						</div>
						<div>
							<div className="flex items-center gap-2">
								<h1 className="font-serif text-lg leading-none">Mable</h1>
							</div>
							<p className="mt-1 text-xs text-muted-foreground">移动端自适应表格</p>
						</div>
					</div>
					<div className="flex items-center justify-end gap-2">
						<Button asChild variant="outline" size="sm">
							<a href={MABLE_API_DOCS_URL} target="_blank" rel="noreferrer">
								<Code2 /> API · 3 Credits / 次
							</a>
						</Button>
					</div>
				</div>
			</header>

			<div className="mx-auto max-w-[1600px] px-5 pt-5 lg:h-[calc(100dvh-4rem)] lg:px-8">
				<div
					ref={mainGridRef}
					className="grid gap-5 lg:h-full lg:min-h-0 lg:grid-cols-[var(--input-pane-width)_20px_minmax(0,1fr)] lg:gap-0"
					style={{'--input-pane-width': `${inputPaneWidth}px`} as React.CSSProperties}
				>
					<aside aria-label="表格输入与约束" className="min-w-0 space-y-5 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-2">
						<section className="rounded-xl border border-border bg-card">
							<div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
								<div className="flex items-center gap-2 text-sm font-medium">
									<Gauge className="size-4 text-primary" /> 优化目标
								</div>
									<span className="text-xs text-muted-foreground">勾选参与计算 · 总权重 100%</span>
								</div>
								<TableLayoutProfileManager
									currentModel={currentModel}
									currentDecorationModel={currentDecorationModel}
									settings={settings}
									objectives={objectives}
									decoration={decoration}
									onApplyModel={applyTableLayoutModel}
								/>
								<div className="space-y-3 p-4">
								<ObjectiveControl
									id="objective-height"
									title="整表高度最小"
									description="整张表格的总行高尽可能小；以理论行高下界 ÷ 当前总高计分。"
									checked={objectives.height.enabled}
									weight={objectives.height.weight}
									disableToggle={!objectives.density.enabled}
									weightLocked={!objectives.density.enabled}
									onCheckedChange={(checked) => updateObjectiveEnabled('height', checked)}
									onWeightChange={(weight) => updateObjectiveWeight('height', weight)}
								/>
								<ObjectiveControl
									id="objective-density"
									title="信息密度最大"
									description="各列实际字符占可容纳字符的比例尽可能高，并按真实字形宽度测量。"
									checked={objectives.density.enabled}
									weight={objectives.density.weight}
									disableToggle={!objectives.height.enabled}
									weightLocked={!objectives.height.enabled}
									onCheckedChange={(checked) => updateObjectiveEnabled('density', checked)}
									onWeightChange={(weight) => updateObjectiveWeight('density', weight)}
								/>
							</div>
								<div className="border-y border-border px-4 py-2 text-xs font-medium text-muted-foreground">布局约束</div>
								<div className="grid grid-cols-2 gap-3 p-4">
										<TableStylePicker
											value={settings.stylePreset}
											onChange={(stylePreset) => updateSetting('stylePreset', stylePreset)}
										/>
										<TableDecorationControls
											value={decoration}
											error={decorationError}
											onChange={updateDecoration}
											onLogoFileChange={handleLogoFileChange}
										/>
									<div className="col-span-2 space-y-2">
									<div className="flex items-center justify-between gap-3">
										<Label htmlFor="table-target-width">目标宽度</Label>
										<div className="flex shrink-0 items-center gap-1.5">
											<Input
												id="table-target-width"
												type="number"
												min={minimumTargetWidth}
												max={1200}
												step={1}
												value={targetWidthInput}
												onChange={(event) => setTargetWidthInput(event.target.value)}
												onBlur={commitTargetWidthInput}
												onKeyDown={(event) => {
													if (event.key === 'Enter') event.currentTarget.blur();
												}}
												className="h-8 w-20 text-right font-mono text-xs"
											/>
											<span className="font-mono text-xs text-muted-foreground">px</span>
										</div>
									</div>
									<Slider value={[settings.targetWidth]} min={minimumTargetWidth} max={1200} step={1} onValueChange={([value]) => resizeTargetWidth(value)} />
								</div>
								<div className="space-y-1.5">
									<Label htmlFor="table-font-size">字号</Label>
									<Input id="table-font-size" type="number" min={12} max={22} value={settings.fontSize} onChange={(event) => updateSetting('fontSize', Number(event.target.value))} />
								</div>
								<div className="space-y-1.5">
									<Label htmlFor="table-line-height">行高</Label>
									<Input id="table-line-height" type="number" min={1.1} max={2} step={0.05} value={settings.lineHeight} onChange={(event) => updateSetting('lineHeight', Number(event.target.value))} />
								</div>
								<div className="col-span-2 space-y-2 rounded-lg bg-muted/40 px-3 py-2.5">
									<div className="flex items-center justify-between gap-3">
										<Label>最小字号比例</Label>
										<span className="font-mono text-xs tabular-nums text-foreground">
											{settings.minFontScale}% · {formatPixels(settings.fontSize * settings.minFontScale / 100)}px
										</span>
									</div>
									<Slider
										value={[settings.minFontScale]}
										min={70}
										max={100}
										step={5}
										onValueChange={([value]) => updateSetting('minFontScale', value)}
										aria-label="最小字号比例"
									/>
									<p className="text-[11px] leading-4 text-muted-foreground">只有会撑高所在行的单元格才会逐级缩小；其余单元格保持 100%。Auto 始终使用基准字号。</p>
								</div>
								<div className="space-y-1.5">
									<Label htmlFor="table-padding-x">横向内边距</Label>
									<Input id="table-padding-x" type="number" min={4} max={28} value={settings.cellPaddingX} onChange={(event) => updateSetting('cellPaddingX', Number(event.target.value))} />
								</div>
								<div className="space-y-1.5">
									<Label htmlFor="table-min-width">最小列宽</Label>
									<Input id="table-min-width" type="number" min={40} max={180} value={settings.minColumnWidth} onChange={(event) => updateSetting('minColumnWidth', Number(event.target.value))} />
								</div>
								<div className="col-span-2 flex min-h-10 items-center justify-between rounded-lg bg-muted/60 px-3 py-2">
									<div className="flex items-center gap-2">
										<WrapText className="size-4 text-muted-foreground" />
										<div>
											<p className="text-sm font-medium">允许换行</p>
											<p className="text-[11px] text-muted-foreground">关闭后单行省略</p>
										</div>
									</div>
									<Switch checked={settings.allowWrap} onCheckedChange={(checked) => updateSetting('allowWrap', checked)} />
								</div>
							</div>
						</section>

						<section className="rounded-xl border border-border bg-card">
							<div className="flex items-center justify-between border-b border-border px-4 py-3">
								<div className="flex items-center gap-2 text-sm font-medium">
									<Table2 className="size-4 text-primary" /> Markdown 输入
								</div>
								<div className="flex items-center gap-2">
									{parsedState.table && (
										<span className="text-xs text-muted-foreground">
											{parsedState.table.rows.length + 1} 行 × {parsedState.table.headers.length} 列
										</span>
									)}
									<Button
										variant="ghost"
										size="sm"
										onClick={() => handleMarkdownChange(SAMPLE_MARKDOWN)}
										disabled={markdown === SAMPLE_MARKDOWN}
									>
										<RotateCcw /> 恢复示例
									</Button>
								</div>
							</div>
							<div className="p-4">
								<Textarea
									value={markdown}
									onChange={(event) => handleMarkdownChange(event.target.value)}
									className="min-h-[460px] resize-y font-mono text-xs leading-5 lg:min-h-[560px]"
									spellCheck={false}
									aria-label="Markdown 表格输入"
								/>
								<p className="mt-3 text-xs leading-5 text-muted-foreground">
									直接粘贴标准 Markdown 表格。支持转义竖线、列对齐和单元格内基础 Markdown 文本。
								</p>
							</div>
						</section>
					</aside>

					<SplitPaneDivider
						value={inputPaneWidth}
						min={300}
						max={inputPaneMaxWidth}
						onChange={resizeInputPane}
					/>

					<section aria-label="表格渲染结果" className="min-w-0 max-w-full space-y-5 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pl-2">
					{(error || parsedState.error) && (
						<div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
							{error || parsedState.error}
						</div>
					)}

					<div className="overflow-hidden rounded-xl border border-border bg-background">
						<Tabs value={previewMode} onValueChange={(value) => setPreviewMode(value as 'weighted' | 'auto')} className="gap-0">
							<div role="toolbar" aria-label="表格预览工具栏" className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/20 px-3 py-2.5">
								<div className="flex min-w-0 items-center gap-2 pr-1">
									<Table2 className="size-4 shrink-0 text-primary" />
									<h2 className="whitespace-nowrap text-sm font-medium">表格预览</h2>
									{resultIsCurrent ? (
										previewMode === 'weighted' ? (
											<span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-primary/10 px-2 py-1 text-[10px] font-medium text-primary">
												<ShieldCheck className="size-3" /> 全局最优
											</span>
										) : (
											<span className="whitespace-nowrap rounded-full bg-background px-2 py-1 text-[10px] font-medium text-muted-foreground">固定基线</span>
										)
									) : result ? (
										<span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-background px-2 py-1 text-[10px] font-medium text-muted-foreground">
											{isOptimizing && <LoaderCircle className="size-3 animate-spin" />} 实时预览
										</span>
									) : null}
								</div>

								<TabsList className="grid h-9 min-w-44 flex-1 grid-cols-2 rounded-lg p-1 sm:flex-none">
									<TabsTrigger value="weighted" className="px-3 text-xs">加权</TabsTrigger>
									<TabsTrigger value="auto" className="px-3 text-xs">Auto</TabsTrigger>
								</TabsList>

								<div className="flex items-center divide-x divide-border rounded-lg border border-border bg-background" aria-label="当前表格指标">
									<ToolbarMetric label="高度" value={resultIsCurrent ? `${formatPixels(activeTotalHeight)}px` : '—'} detail={resultIsCurrent ? previewMode === 'weighted' ? weightedHeightComparison : 'Auto 固定基线' : '等待当前布局'} />
									<ToolbarMetric label="密度" value={resultIsCurrent ? `${formatPercent(activeInformationDensity)}%` : '—'} detail={resultIsCurrent ? previewMode === 'weighted' ? weightedDensityComparison : 'Auto 固定基线' : '等待当前布局'} />
								</div>

								<div className="ml-auto flex items-center gap-2">
									<Popover>
										<PopoverTrigger asChild>
											<Button type="button" variant="outline" size="sm" disabled={!resultIsCurrent}>
												<Gauge /> 布局详情
											</Button>
										</PopoverTrigger>
										{result && <PopoverContent align="end" className="w-[min(26rem,calc(100vw-2rem))] space-y-4 rounded-xl p-4">
											<div>
												<p className="text-sm font-medium">{previewMode === 'weighted' ? '加权布局详情' : 'Auto 对照详情'}</p>
												<p className="mt-1 text-xs leading-5 text-muted-foreground">
													{previewMode === 'weighted' ? '响应高度与密度权重，并在真实浏览器换行断点中求解。' : '使用浏览器 table-layout: auto，仅响应内容与排版约束。'}
												</p>
											</div>
											<div className="grid grid-cols-2 gap-2">
												<div className="rounded-lg bg-muted/50 p-3"><p className="text-[10px] text-muted-foreground">表格高度</p><p className="mt-1 font-mono text-sm font-medium">{formatPixels(activeTotalHeight)}px</p><p className="mt-1 text-[10px] text-muted-foreground">{previewMode === 'weighted' ? weightedHeightComparison : '固定对照值'}</p></div>
												<div className="rounded-lg bg-muted/50 p-3"><p className="text-[10px] text-muted-foreground">信息密度</p><p className="mt-1 font-mono text-sm font-medium">{formatPercent(activeInformationDensity)}%</p><p className="mt-1 text-[10px] text-muted-foreground">{previewMode === 'weighted' ? weightedDensityComparison : '固定对照值'}</p></div>
												<div className="rounded-lg bg-muted/50 p-3"><p className="text-[10px] text-muted-foreground">高度效率</p><p className="mt-1 font-mono text-sm font-medium">{formatPercent(activeHeightEfficiency)}%</p><p className="mt-1 text-[10px] text-muted-foreground">{previewMode === 'weighted' ? `综合得分 ${formatPercent(result.objectiveScore)}%` : '不参与权重搜索'}</p></div>
												<div className="rounded-lg bg-muted/50 p-3"><p className="text-[10px] text-muted-foreground">局部字号</p><p className="mt-1 font-mono text-sm font-medium">{previewMode === 'weighted' ? `${Math.round(result.minAppliedFontScale * 100)}–${Math.round(result.averageFontScale * 100)}%` : '100%'}</p><p className="mt-1 text-[10px] text-muted-foreground">最低–平均</p></div>
											</div>
											{tradeoffSummary && (
												<div className="rounded-lg border border-border px-3 py-2.5">
													<p className="text-xs font-medium">{tradeoffSummary.hasTradeoff ? '当前数据存在真实取舍' : '当前目标落在同一布局'}</p>
													<p className="mt-1 text-[11px] leading-5 text-muted-foreground">
														{tradeoffSummary.hasTradeoff
															? `高度优先端：${formatPixels(tradeoffSummary.heightOptimalTotalHeight)}px / 密度 ${formatPercent(tradeoffSummary.heightOptimalInformationDensity)}%；密度优先端：${formatPixels(tradeoffSummary.densityOptimalTotalHeight)}px / 密度 ${formatPercent(tradeoffSummary.densityOptimalInformationDensity)}%。`
															: `纯高度与纯密度目标都得到 ${formatPixels(tradeoffSummary.heightOptimalTotalHeight)}px / 密度 ${formatPercent(tradeoffSummary.heightOptimalInformationDensity)}%。`}
													</p>
												</div>
											)}
											<p className="border-t border-border pt-3 font-mono text-[10px] leading-4 text-muted-foreground">
												浏览器测量 {result.measurementDurationMs.toFixed(0)}ms · 综合搜索 {result.solveDurationMs.toFixed(1)}ms · {candidateTotal} 断点 · {result.visitedStates.toLocaleString()} 状态
											</p>
										</PopoverContent>}
									</Popover>
									<Button variant="outline" size="sm" onClick={() => void handleExport()} disabled={!resultIsCurrent || isExporting}>
										{isExporting ? <LoaderCircle className="animate-spin" /> : <Download />}
										导出 PNG
									</Button>
								</div>
								{exportNotice && <p className="w-full text-right text-[11px] text-muted-foreground" aria-live="polite">{exportNotice}</p>}
							</div>

							<div className="min-w-0 bg-muted/10 p-5">
								{isOptimizing && !result && (
									<div className="flex min-h-[420px] items-center justify-center rounded-xl border border-dashed border-border bg-background">
										<div className="text-center">
											<LoaderCircle className="mx-auto size-6 animate-spin text-primary" />
											<p className="mt-3 text-sm font-medium">正在定位真实换行断点</p>
										</div>
									</div>
								)}
								{parsedState.table && result && (
									<div className="min-w-0 overflow-x-auto">
										<TabsContent value="weighted" className="mx-auto mt-0 w-max">
											<div ref={exportRef} className="shrink-0 bg-background">
												<TablePreview
													table={parsedState.table}
													settings={settings}
													columnWidths={previewColumnWidths}
													cellFontScales={result.cellFontScales}
													caption={decoration.enabled ? decoration.caption : ''}
													logoUrl={decoration.enabled ? decoration.logoUrl : ''}
												/>
											</div>
										</TabsContent>
										<TabsContent value="auto" className="mx-auto mt-0 w-max">
											<div ref={autoExportRef} className="shrink-0 bg-background">
												<TablePreview
													table={parsedState.table}
													settings={settings}
													columnWidths={previewBrowserAutoWidths}
													layout="auto"
													caption={decoration.enabled ? decoration.caption : ''}
													logoUrl={decoration.enabled ? decoration.logoUrl : ''}
												/>
											</div>
										</TabsContent>
									</div>
								)}
							</div>
						</Tabs>
					</div>

						</section>
				</div>
		</div>
		</main>
	);
};

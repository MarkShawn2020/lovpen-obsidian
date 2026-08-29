export type TableAlignment = 'left' | 'center' | 'right';
export type TableStylePresetId = 'classic' | 'swiss' | 'editorial' | 'ledger' | 'terminal' | 'soft' | 'report' | 'gallery';

export interface TableStylePresetDefinition {
	id: TableStylePresetId;
	label: string;
	description: string;
	fontFamily: string;
	headerFontWeight: number;
	bodyFontWeight: number;
}

export const TABLE_STYLE_PRESETS: TableStylePresetDefinition[] = [
	{
		id: 'classic',
		label: '经典网格',
		description: '均衡、圆角、适合通用说明',
		fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
		headerFontWeight: 600,
		bodyFontWeight: 400
	},
	{
		id: 'swiss',
		label: '瑞士主义',
		description: '黑白强对比与严格网格',
		fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
		headerFontWeight: 700,
		bodyFontWeight: 500
	},
	{
		id: 'editorial',
		label: '编辑部',
		description: '古典衬线与横向节奏',
		fontFamily: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif',
		headerFontWeight: 700,
		bodyFontWeight: 400
	},
	{
		id: 'ledger',
		label: '数据账簿',
		description: '等宽数字与高密度斑马纹',
		fontFamily: '"SFMono-Regular", Consolas, "Liberation Mono", monospace',
		headerFontWeight: 600,
		bodyFontWeight: 400
	},
	{
		id: 'terminal',
		label: '终端',
		description: '深色反转与命令行质感',
		fontFamily: '"SFMono-Regular", Consolas, "Liberation Mono", monospace',
		headerFontWeight: 700,
		bodyFontWeight: 400
	},
	{
		id: 'soft',
		label: '柔和卡片',
		description: '轻盈圆角与柔和层次',
		fontFamily: '"Avenir Next", Avenir, "Segoe UI", sans-serif',
		headerFontWeight: 600,
		bodyFontWeight: 400
	},
	{
		id: 'report',
		label: '年度报告',
		description: '品牌色表头与正式秩序',
		fontFamily: '"Gill Sans", "Avenir Next", Avenir, sans-serif',
		headerFontWeight: 700,
		bodyFontWeight: 400
	},
	{
		id: 'gallery',
		label: '画廊留白',
		description: '无界网格与优雅留白',
		fontFamily: 'Optima, Candara, "Noto Sans", sans-serif',
		headerFontWeight: 600,
		bodyFontWeight: 400
	}
];

export const getTableStylePreset = (id: TableStylePresetId): TableStylePresetDefinition =>
	TABLE_STYLE_PRESETS.find((preset) => preset.id === id) ?? TABLE_STYLE_PRESETS[0];

export interface ParsedMarkdownTable {
	headers: string[];
	rows: string[][];
	alignments: TableAlignment[];
}

export interface TableLayoutSettings {
	stylePreset: TableStylePresetId;
	targetWidth: number;
	fontSize: number;
	minFontScale: number;
	lineHeight: number;
	cellPaddingX: number;
	cellPaddingY: number;
	minColumnWidth: number;
	allowWrap: boolean;
}

export interface TableLayoutObjective {
	enabled: boolean;
	weight: number;
}

export interface TableLayoutObjectives {
	height: TableLayoutObjective;
	density: TableLayoutObjective;
}

export const DEFAULT_TABLE_LAYOUT_OBJECTIVES: TableLayoutObjectives = {
	height: {enabled: true, weight: 50},
	density: {enabled: true, weight: 50}
};

export interface CellLayoutOption {
	fontScale: number;
	height: number;
}

export interface ColumnLayoutCandidate {
	width: number;
	maxWidth: number;
	rowCellHeights: number[];
	rowCellOptions: CellLayoutOption[][];
}

export interface MeasuredTableLayout {
	columns: ColumnLayoutCandidate[][];
	rowCount: number;
	browserAutoColumnWidths: number[];
	browserAutoRowHeights: number[];
	measurementDurationMs: number;
	cellTextUsage: number[][];
	horizontalCellInset: number;
	verticalCellInset: number;
	lineBoxHeight: number;
	theoreticalMinimumHeight: number;
}

export interface StrictTableLayoutResult {
	columnWidths: number[];
	rowHeights: number[];
	totalHeight: number;
	browserAutoColumnWidths: number[];
	browserAutoRowHeights: number[];
	browserAutoTotalHeight: number;
	browserAutoHeightEfficiency: number;
	browserAutoInformationDensity: number;
	candidateCounts: number[];
	visitedStates: number;
	prunedStates: number;
	solveDurationMs: number;
	measurementDurationMs: number;
	heightEfficiency: number;
	informationDensity: number;
	objectiveScore: number;
	objectiveWeights: {height: number; density: number};
	cellFontScales: number[][];
	minAppliedFontScale: number;
	averageFontScale: number;
	proof: 'optimal';
}

export interface TableLayoutTradeoffSummary {
	hasTradeoff: boolean;
	heightOptimalTotalHeight: number;
	heightOptimalInformationDensity: number;
	heightOptimalMinFontScale: number;
	heightOptimalAverageFontScale: number;
	densityOptimalTotalHeight: number;
	densityOptimalInformationDensity: number;
	densityOptimalMinFontScale: number;
	densityOptimalAverageFontScale: number;
}

const SEPARATOR_CELL = /^:?-{3,}:?$/;

const isEscaped = (value: string, index: number): boolean => {
	let slashCount = 0;
	for (let cursor = index - 1; cursor >= 0 && value[cursor] === '\\'; cursor -= 1) {
		slashCount += 1;
	}
	return slashCount % 2 === 1;
};

const splitMarkdownRow = (line: string): string[] => {
	let source = line.trim();
	if (source.startsWith('|')) source = source.slice(1);
	if (source.endsWith('|') && !isEscaped(source, source.length - 1)) source = source.slice(0, -1);

	const cells: string[] = [];
	let current = '';
	let inCode = false;
	let escaped = false;

	for (const character of source) {
		if (escaped) {
			current += character === '|' ? '|' : `\\${character}`;
			escaped = false;
			continue;
		}
		if (character === '\\') {
			escaped = true;
			continue;
		}
		if (character === '`') {
			inCode = !inCode;
			current += character;
			continue;
		}
		if (character === '|' && !inCode) {
			cells.push(current.trim());
			current = '';
			continue;
		}
		current += character;
	}
	if (escaped) current += '\\';
	cells.push(current.trim());
	return cells;
};

const normalizeRowLength = (cells: string[], columnCount: number): string[] =>
	Array.from({length: columnCount}, (_, index) => cells[index] ?? '');

export const parseMarkdownTable = (markdown: string): ParsedMarkdownTable => {
	const lines = markdown.split(/\r?\n/);
	let headerIndex = -1;
	let headers: string[] = [];
	let separator: string[] = [];

	for (let index = 0; index < lines.length - 1; index += 1) {
		const possibleHeaders = splitMarkdownRow(lines[index]);
		const possibleSeparator = splitMarkdownRow(lines[index + 1]);
		if (
			possibleHeaders.length >= 2 &&
			possibleHeaders.length === possibleSeparator.length &&
			possibleSeparator.every((cell) => SEPARATOR_CELL.test(cell.replace(/\s/g, '')))
		) {
			headerIndex = index;
			headers = possibleHeaders;
			separator = possibleSeparator;
			break;
		}
	}

	if (headerIndex < 0) {
		throw new Error('没有找到标准 Markdown 表格。请包含表头和形如 | --- | --- | 的分隔行。');
	}
	if (headers.length > 8) {
		throw new Error('严格搜索体验版目前支持 2–8 列，请先缩减列数。');
	}

	const rows: string[][] = [];
	for (let index = headerIndex + 2; index < lines.length; index += 1) {
		if (!lines[index].trim()) break;
		const cells = splitMarkdownRow(lines[index]);
		if (cells.length < 2) break;
		rows.push(normalizeRowLength(cells, headers.length));
	}
	if (rows.length > 30) {
		throw new Error('严格搜索体验版目前支持最多 30 行数据，请截取一部分表格进行测试。');
	}

	const alignments = separator.map<TableAlignment>((cell) => {
		const normalized = cell.replace(/\s/g, '');
		if (normalized.startsWith(':') && normalized.endsWith(':')) return 'center';
		if (normalized.endsWith(':')) return 'right';
		return 'left';
	});

	return {headers, rows, alignments};
};

export const getPlainCellText = (value: string): string => value
	.replace(/<br\s*\/?\s*>/gi, '\n')
	.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
	.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
	.replace(/`([^`]*)`/g, '$1')
	.replace(/(\*\*|__|~~)/g, '')
	.replace(/(^|[^\\])([*_])(?=\S)/g, '$1')
	.replace(/\\([\\`*_{}\[\]()#+.!-])/g, '$1');

const sameCellOptions = (left: CellLayoutOption[][], right: CellLayoutOption[][]): boolean =>
	left.length === right.length && left.every((options, rowIndex) =>
		options.length === right[rowIndex].length
		&& options.every((option, optionIndex) => option.height === right[rowIndex][optionIndex].height)
	);

const nextFrame = (): Promise<void> => new Promise((resolve) => {
	requestAnimationFrame(() => resolve());
});

export const measureMarkdownTable = async (
	table: ParsedMarkdownTable,
	settings: TableLayoutSettings
): Promise<MeasuredTableLayout> => {
	const startedAt = performance.now();
	const stylePreset = getTableStylePreset(settings.stylePreset);
	const numericSettings = [
		settings.targetWidth,
		settings.fontSize,
		settings.minFontScale,
		settings.lineHeight,
		settings.cellPaddingX,
		settings.cellPaddingY,
		settings.minColumnWidth
	];
	if (numericSettings.some((value) => !Number.isFinite(value)) || settings.targetWidth <= 0 || settings.fontSize <= 0 || settings.minFontScale < 70 || settings.minFontScale > 100 || settings.lineHeight <= 0 || settings.cellPaddingX < 0 || settings.cellPaddingY < 0 || settings.minColumnWidth <= 0) {
		throw new Error('布局参数必须是有效的正数。');
	}
	const columnCount = table.headers.length;
	const minimumRequiredWidth = settings.minColumnWidth * columnCount;
	if (minimumRequiredWidth > settings.targetWidth) {
		throw new Error(`当前最小列宽至少需要 ${minimumRequiredWidth}px，请增大目标宽度或减小最小列宽。`);
	}

	const valuesByColumn = table.headers.map((header, columnIndex) => [
		header,
		...table.rows.map((row) => row[columnIndex])
	]);
	const maximumColumnWidth = settings.targetWidth - settings.minColumnWidth * (columnCount - 1);
	const measurementRoot = document.createElement('div');
	measurementRoot.setAttribute('aria-hidden', 'true');
	Object.assign(measurementRoot.style, {
		position: 'fixed',
		left: '0',
		top: '0',
		width: '0',
		height: '0',
		overflow: 'hidden',
		visibility: 'hidden',
		pointerEvents: 'none',
		contain: 'strict',
		fontFamily: stylePreset.fontFamily
	});

	const fontScaleCandidates = getTableFontScaleCandidates(settings.minFontScale);
	const measuredElements: Array<Array<{fontScale: number; cells: HTMLDivElement[]}>> = [];
	const fragment = document.createDocumentFragment();
	for (let columnIndex = 0; columnIndex < columnCount; columnIndex += 1) {
		const scaleVariants = fontScaleCandidates.map((fontScale) => ({
			fontScale,
			cells: valuesByColumn[columnIndex].map((value, rowIndex) => {
				const element = document.createElement('div');
				element.textContent = getPlainCellText(value);
				Object.assign(element.style, {
					boxSizing: 'border-box',
					width: `${settings.minColumnWidth}px`,
					padding: `${settings.cellPaddingY}px ${settings.cellPaddingX}px`,
					borderRight: '1px solid transparent',
					borderBottom: '1px solid transparent',
					fontSize: `${settings.fontSize * fontScale}px`,
					fontWeight: String(rowIndex === 0 ? stylePreset.headerFontWeight : stylePreset.bodyFontWeight),
					fontFamily: stylePreset.fontFamily,
					lineHeight: String(settings.lineHeight),
					whiteSpace: settings.allowWrap ? 'pre-wrap' : 'nowrap',
					overflowWrap: settings.allowWrap ? 'anywhere' : 'normal',
					wordBreak: 'normal',
					overflow: 'hidden',
					textOverflow: settings.allowWrap ? 'clip' : 'ellipsis'
				});
				fragment.appendChild(element);
				return element;
			})
		}));
		measuredElements.push(scaleVariants);
	}

	measurementRoot.appendChild(fragment);
	const browserAutoTable = document.createElement('table');
	Object.assign(browserAutoTable.style, {
		width: `${settings.targetWidth}px`,
		tableLayout: 'auto',
		borderCollapse: 'separate',
		borderSpacing: '0'
	});
	const browserAutoBody = document.createElement('tbody');
	const browserAutoRows = [table.headers, ...table.rows].map((row, rowIndex) => {
		const tableRow = document.createElement('tr');
		row.forEach((value) => {
			const cell = document.createElement('td');
			cell.textContent = getPlainCellText(value);
			Object.assign(cell.style, {
				boxSizing: 'border-box',
				padding: `${settings.cellPaddingY}px ${settings.cellPaddingX}px`,
				borderRight: '1px solid transparent',
				borderBottom: '1px solid transparent',
				fontSize: `${settings.fontSize}px`,
				fontWeight: String(rowIndex === 0 ? stylePreset.headerFontWeight : stylePreset.bodyFontWeight),
				fontFamily: stylePreset.fontFamily,
				lineHeight: String(settings.lineHeight),
				minWidth: `${settings.minColumnWidth}px`,
				whiteSpace: settings.allowWrap ? 'pre-wrap' : 'nowrap',
				overflowWrap: settings.allowWrap ? 'anywhere' : 'normal',
				wordBreak: 'normal',
				overflow: 'hidden',
				textOverflow: settings.allowWrap ? 'clip' : 'ellipsis'
			});
			tableRow.appendChild(cell);
		});
		browserAutoBody.appendChild(tableRow);
		return tableRow;
	});
	browserAutoTable.appendChild(browserAutoBody);
	measurementRoot.appendChild(browserAutoTable);
	document.body.appendChild(measurementRoot);

	try {
		await document.fonts.ready;
		await nextFrame();
		const textMeasurementContext = document.createElement('canvas').getContext('2d');
		if (!textMeasurementContext) throw new Error('当前浏览器无法测量表格文字。');
		const cellTextUsage = valuesByColumn.map((values) => values.map((value, rowIndex) => {
			textMeasurementContext.font = `${rowIndex === 0 ? stylePreset.headerFontWeight : stylePreset.bodyFontWeight} ${settings.fontSize}px ${stylePreset.fontFamily}`;
			return getPlainCellText(value)
				.split('\n')
				.reduce((cellTotal, line) => cellTotal + textMeasurementContext.measureText(line).width, 0);
		}));

		const columns = measuredElements.map((scaleVariants, columnIndex) => {
			const measurementCache = new Map<number, CellLayoutOption[][]>();
			const measureAtWidth = (width: number): CellLayoutOption[][] => {
				const cached = measurementCache.get(width);
				if (cached) return cached;
				for (const variant of scaleVariants) {
					for (const cell of variant.cells) cell.style.width = `${width}px`;
				}
				const rowCellOptions = valuesByColumn[columnIndex].map((_, rowIndex) =>
					scaleVariants.map(({fontScale, cells}) => ({
						fontScale,
						height: Math.round(cells[rowIndex].getBoundingClientRect().height * 100) / 100
					}))
				);
				measurementCache.set(width, rowCellOptions);
				return rowCellOptions;
			};
			const discoverBreakpoints = (minimumWidth: number, maximumWidth: number) => {
				const minimumOptions = measureAtWidth(minimumWidth);
				const maximumOptions = measureAtWidth(maximumWidth);
				if (sameCellOptions(minimumOptions, maximumOptions) || maximumWidth - minimumWidth <= 1) return;
				const middleWidth = Math.floor((minimumWidth + maximumWidth) / 2);
				discoverBreakpoints(minimumWidth, middleWidth);
				discoverBreakpoints(middleWidth, maximumWidth);
			};

			if (settings.allowWrap) {
				discoverBreakpoints(settings.minColumnWidth, maximumColumnWidth);
			} else {
				measureAtWidth(settings.minColumnWidth);
			}
			const measurements = [...measurementCache.entries()]
				.sort(([leftWidth], [rightWidth]) => leftWidth - rightWidth);
			const candidates: ColumnLayoutCandidate[] = [];
			let previousOptions: CellLayoutOption[][] | null = null;
			for (const [width, rowCellOptions] of measurements) {
				if (!previousOptions || !sameCellOptions(previousOptions, rowCellOptions)) {
					const previousCandidate = candidates[candidates.length - 1];
					if (previousCandidate) previousCandidate.maxWidth = width - 1;
					candidates.push({
						width,
						maxWidth: width,
						rowCellHeights: rowCellOptions.map((options) => options[options.length - 1].height),
						rowCellOptions
					});
					previousOptions = rowCellOptions;
				}
			}
			const finalCandidate = candidates[candidates.length - 1];
			if (finalCandidate) finalCandidate.maxWidth = maximumColumnWidth;
			return candidates;
		});

		const browserAutoColumnWidths = Array.from(browserAutoRows[0].cells).map((cell) =>
			Math.round(cell.getBoundingClientRect().width * 100) / 100
		);
		const browserAutoRowHeights = browserAutoRows.map((row) =>
			Math.round(row.getBoundingClientRect().height * 100) / 100
		);
		const baseSingleLineHeight = settings.cellPaddingY * 2 + 1 + settings.fontSize * settings.lineHeight;
		const theoreticalMinimumRowHeights = Array<number>(table.rows.length + 1).fill(baseSingleLineHeight);
		for (const column of columns) {
			for (let rowIndex = 0; rowIndex < theoreticalMinimumRowHeights.length; rowIndex += 1) {
				theoreticalMinimumRowHeights[rowIndex] = Math.max(
					theoreticalMinimumRowHeights[rowIndex],
					Math.min(...column.map((candidate) => candidate.rowCellHeights[rowIndex]))
				);
			}
		}

		return {
			columns,
			rowCount: table.rows.length + 1,
			browserAutoColumnWidths,
			browserAutoRowHeights,
			measurementDurationMs: performance.now() - startedAt,
			cellTextUsage,
			horizontalCellInset: settings.cellPaddingX * 2 + 1,
			verticalCellInset: settings.cellPaddingY * 2 + 1,
			lineBoxHeight: settings.fontSize * settings.lineHeight,
			theoreticalMinimumHeight: theoreticalMinimumRowHeights.reduce((sum, height) => sum + height, 0)
		};
	} finally {
		measurementRoot.remove();
	}
};

const distributeWidth = (minimumWidths: number[], targetWidth: number): number[] => {
	const widths = [...minimumWidths];
	let remaining = targetWidth - widths.reduce((sum, width) => sum + width, 0);
	if (remaining <= 0) return widths;

	const perColumn = Math.floor(remaining / widths.length);
	for (let index = 0; index < widths.length; index += 1) widths[index] += perColumn;
	remaining -= perColumn * widths.length;
	for (let index = 0; index < remaining; index += 1) widths[index % widths.length] += 1;
	return widths;
};

const getCandidateAtWidth = (
	candidates: ColumnLayoutCandidate[],
	width: number
): ColumnLayoutCandidate => {
	let result = candidates[0];
	for (const candidate of candidates) {
		if (candidate.width > width) break;
		result = candidate;
	}
	return result;
};

const getAdaptiveCellLayout = (
	selectedCandidates: ColumnLayoutCandidate[],
	rowCount: number,
	minimumRowHeight: number
): {rowHeights: number[]; cellFontScales: number[][]} => {
	const rowHeights = Array<number>(rowCount).fill(minimumRowHeight);
	for (const candidate of selectedCandidates) {
		for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
			rowHeights[rowIndex] = Math.max(rowHeights[rowIndex], candidate.rowCellHeights[rowIndex]);
		}
	}

	const cellFontScales = Array.from({length: rowCount}, (_, rowIndex) =>
		selectedCandidates.map((candidate) => {
			const options = candidate.rowCellOptions[rowIndex];
			return options.find((option) => option.height <= rowHeights[rowIndex] + 0.01)?.fontScale
				?? options[options.length - 1].fontScale;
		})
	);
	return {rowHeights, cellFontScales};
};

const normalizeObjectiveWeights = (
	objectives: TableLayoutObjectives
): {height: number; density: number} => {
	const heightWeight = objectives.height.enabled ? Math.max(0, objectives.height.weight) : 0;
	const densityWeight = objectives.density.enabled ? Math.max(0, objectives.density.weight) : 0;
	const totalWeight = heightWeight + densityWeight;
	if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
		throw new Error('请至少启用一个权重大于 0% 的优化目标。');
	}
	return {height: heightWeight / totalWeight, density: densityWeight / totalWeight};
};

const getInformationDensity = (
	measured: MeasuredTableLayout,
	columnWidths: number[],
	rowHeights: number[],
	cellFontScales: number[][]
): number => {
	let densityTotal = 0;
	let cellCount = 0;
	for (let columnIndex = 0; columnIndex < columnWidths.length; columnIndex += 1) {
		const width = columnWidths[columnIndex];
		const contentWidth = Math.max(1, width - measured.horizontalCellInset);
		for (let rowIndex = 0; rowIndex < rowHeights.length; rowIndex += 1) {
			const fontScale = cellFontScales[rowIndex]?.[columnIndex] ?? 1;
			const contentHeight = Math.max(1, rowHeights[rowIndex] - measured.verticalCellInset);
			const occupiedArea = measured.cellTextUsage[columnIndex][rowIndex]
				* measured.lineBoxHeight
				* fontScale * fontScale;
			densityTotal += Math.min(1, occupiedArea / (contentWidth * contentHeight));
			cellCount += 1;
		}
	}
	return cellCount === 0 ? 0 : Math.min(1, Math.max(0, densityTotal / cellCount));
};

const allocateWidthsWithinCandidates = (
	selectedCandidates: ColumnLayoutCandidate[],
	targetWidth: number,
	measured: MeasuredTableLayout,
	rowHeights: number[],
	cellFontScales: number[][]
): number[] => {
	const minimumWidths = selectedCandidates.map((candidate) => candidate.width);
	const extraWidths = selectedCandidates.map((candidate) => candidate.maxWidth - candidate.width);
	const minimumTotal = minimumWidths.reduce((sum, width) => sum + width, 0);
	const requiredExtra = targetWidth - minimumTotal;
	if (requiredExtra <= 0) return minimumWidths;

	let bestWidths = [...minimumWidths];
	let bestDensity = -Infinity;
	const combinationCount = 1 << selectedCandidates.length;
	const evaluate = (widths: number[]) => {
		const density = getInformationDensity(measured, widths, rowHeights, cellFontScales);
		if (density > bestDensity) {
			bestDensity = density;
			bestWidths = widths;
		}
	};

	// 固定行高区间内，密度关于列宽是凸函数，因此最优解必定位于盒约束单纯形的极点。
	for (let mask = 0; mask < combinationCount; mask += 1) {
		const widths = [...minimumWidths];
		let allocatedExtra = 0;
		for (let columnIndex = 0; columnIndex < widths.length; columnIndex += 1) {
			if ((mask & (1 << columnIndex)) === 0) continue;
			widths[columnIndex] += extraWidths[columnIndex];
			allocatedExtra += extraWidths[columnIndex];
		}
		if (allocatedExtra > requiredExtra) continue;
		const remaining = requiredExtra - allocatedExtra;
		if (remaining === 0) {
			evaluate(widths);
			continue;
		}
		for (let columnIndex = 0; columnIndex < widths.length; columnIndex += 1) {
			if ((mask & (1 << columnIndex)) !== 0 || remaining > extraWidths[columnIndex]) continue;
			const candidateWidths = [...widths];
			candidateWidths[columnIndex] += remaining;
			evaluate(candidateWidths);
		}
	}

	return bestWidths;
};

export const solveWeightedTableLayout = (
	measured: MeasuredTableLayout,
	targetWidth: number,
	objectives: TableLayoutObjectives,
	heightReference = measured.theoreticalMinimumHeight
): StrictTableLayoutResult => {
	const startedAt = performance.now();
	const {columns, rowCount} = measured;
	const columnCount = columns.length;
	const minimumWidths = columns.map((column) => column[0].width);
	const maximumWidths = columns.map((column) => column[column.length - 1].maxWidth);
	const objectiveWeights = normalizeObjectiveWeights(objectives);
	const seedColumnWidths = distributeWidth(minimumWidths, targetWidth);
	const minimumRowHeight = measured.verticalCellInset + measured.lineBoxHeight;

	const suffixMinimumWidths = Array<number>(columnCount + 1).fill(0);
	const suffixMaximumWidths = Array<number>(columnCount + 1).fill(0);
	const suffixMinimumRowHeights = Array.from(
		{length: columnCount + 1},
		() => Array<number>(rowCount).fill(0)
	);
	for (let columnIndex = columnCount - 1; columnIndex >= 0; columnIndex -= 1) {
		suffixMinimumWidths[columnIndex] = suffixMinimumWidths[columnIndex + 1] + minimumWidths[columnIndex];
		suffixMaximumWidths[columnIndex] = suffixMaximumWidths[columnIndex + 1] + maximumWidths[columnIndex];
		for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
			const minimumCellHeight = Math.min(
				...columns[columnIndex].map((candidate) => candidate.rowCellHeights[rowIndex])
			);
			suffixMinimumRowHeights[columnIndex][rowIndex] = Math.max(
				suffixMinimumRowHeights[columnIndex + 1][rowIndex],
				minimumCellHeight
			);
		}
	}
	const scoreLayout = (
		columnWidths: number[],
		rowHeights: number[],
		cellFontScales: number[][]
	) => {
		const totalHeight = rowHeights.reduce((sum, height) => sum + height, 0);
		const heightEfficiency = heightReference / totalHeight;
		const informationDensity = getInformationDensity(measured, columnWidths, rowHeights, cellFontScales);
		return {
			totalHeight,
			heightEfficiency,
			informationDensity,
			objectiveScore: objectiveWeights.height * heightEfficiency
				+ objectiveWeights.density * informationDensity
		};
	};

	const initialCandidates = columns.map((column, index) => getCandidateAtWidth(column, seedColumnWidths[index]));
	const initialLayout = getAdaptiveCellLayout(initialCandidates, rowCount, minimumRowHeight);
	let bestWidths = allocateWidthsWithinCandidates(
		initialCandidates,
		targetWidth,
		measured,
		initialLayout.rowHeights,
		initialLayout.cellFontScales
	);
	let bestCandidates = columns.map((column, index) => getCandidateAtWidth(column, bestWidths[index]));
	let bestLayout = getAdaptiveCellLayout(bestCandidates, rowCount, minimumRowHeight);
	let bestMetrics = scoreLayout(bestWidths, bestLayout.rowHeights, bestLayout.cellFontScales);

	let visitedStates = 0;
	let prunedStates = 0;
	const selectedCandidates = Array<ColumnLayoutCandidate>(columnCount);

	const search = (
		columnIndex: number,
		usedMinimumWidth: number,
		usedMaximumWidth: number,
		currentRowHeights: number[]
	) => {
		if (columnIndex === columnCount) {
			if (usedMinimumWidth > targetWidth || usedMaximumWidth < targetWidth) return;
			const adaptiveLayout = getAdaptiveCellLayout(selectedCandidates, rowCount, minimumRowHeight);
			const widths = allocateWidthsWithinCandidates(
				selectedCandidates,
				targetWidth,
				measured,
				adaptiveLayout.rowHeights,
				adaptiveLayout.cellFontScales
			);
			const metrics = scoreLayout(widths, adaptiveLayout.rowHeights, adaptiveLayout.cellFontScales);
			if (
				metrics.objectiveScore > bestMetrics.objectiveScore + 1e-9
				|| (
					Math.abs(metrics.objectiveScore - bestMetrics.objectiveScore) <= 1e-9
					&& (
						metrics.totalHeight < bestMetrics.totalHeight
						|| (
							metrics.totalHeight === bestMetrics.totalHeight
							&& metrics.informationDensity > bestMetrics.informationDensity
						)
					)
				)
			) {
				bestMetrics = metrics;
				bestWidths = widths;
				bestCandidates = [...selectedCandidates];
				bestLayout = adaptiveLayout;
			}
			return;
		}

		const orderedCandidates = [...columns[columnIndex]].reverse();
		for (const candidate of orderedCandidates) {
			visitedStates += 1;
			const nextUsedMinimumWidth = usedMinimumWidth + candidate.width;
			const nextUsedMaximumWidth = usedMaximumWidth + candidate.maxWidth;
			if (
				nextUsedMinimumWidth + suffixMinimumWidths[columnIndex + 1] > targetWidth
				|| nextUsedMaximumWidth + suffixMaximumWidths[columnIndex + 1] < targetWidth
			) {
				prunedStates += 1;
				continue;
			}

			const nextRowHeights = currentRowHeights.map((height, rowIndex) =>
				Math.max(height, candidate.rowCellHeights[rowIndex])
			);
			const optimisticRowHeights = nextRowHeights.map((height, rowIndex) =>
				Math.max(height, suffixMinimumRowHeights[columnIndex + 1][rowIndex])
			);
			const optimisticHeight = optimisticRowHeights.reduce((sum, height) => sum + height, 0);
			const upperBoundScore = objectiveWeights.height * (heightReference / optimisticHeight)
				+ objectiveWeights.density;
			if (upperBoundScore < bestMetrics.objectiveScore - 1e-9) {
				prunedStates += 1;
				continue;
			}

			selectedCandidates[columnIndex] = candidate;
			search(columnIndex + 1, nextUsedMinimumWidth, nextUsedMaximumWidth, nextRowHeights);
		}
	};

	search(0, 0, 0, Array<number>(rowCount).fill(0));

	const columnWidths = bestWidths;
	bestCandidates = columns.map((column, index) => getCandidateAtWidth(column, columnWidths[index]));
	bestLayout = getAdaptiveCellLayout(bestCandidates, rowCount, minimumRowHeight);
	const {rowHeights, cellFontScales} = bestLayout;
	const totalHeight = rowHeights.reduce((sum, height) => sum + height, 0);
	const finalMetrics = scoreLayout(columnWidths, rowHeights, cellFontScales);
	const browserAutoFontScales = Array.from(
		{length: rowCount},
		() => Array<number>(columnCount).fill(1)
	);
	const browserAutoMetrics = scoreLayout(
		measured.browserAutoColumnWidths,
		measured.browserAutoRowHeights,
		browserAutoFontScales
	);
	const flattenedFontScales = cellFontScales.flat();

	return {
		columnWidths,
		rowHeights,
		totalHeight,
		browserAutoColumnWidths: measured.browserAutoColumnWidths,
		browserAutoRowHeights: measured.browserAutoRowHeights,
		browserAutoTotalHeight: browserAutoMetrics.totalHeight,
		browserAutoHeightEfficiency: browserAutoMetrics.heightEfficiency,
		browserAutoInformationDensity: browserAutoMetrics.informationDensity,
		candidateCounts: columns.map((column) => column.length),
		visitedStates,
		prunedStates,
		solveDurationMs: performance.now() - startedAt,
		measurementDurationMs: measured.measurementDurationMs,
		heightEfficiency: finalMetrics.heightEfficiency,
		informationDensity: finalMetrics.informationDensity,
		objectiveScore: finalMetrics.objectiveScore,
		objectiveWeights,
		cellFontScales,
		minAppliedFontScale: Math.min(...flattenedFontScales),
		averageFontScale: flattenedFontScales.reduce((sum, scale) => sum + scale, 0) / flattenedFontScales.length,
		proof: 'optimal'
	};
};

export const getTableFontScaleCandidates = (minFontScale: number): number[] => {
	const minimumPercent = Math.round(Math.min(100, Math.max(70, minFontScale)));
	const percentages: number[] = [];
	for (let percent = 100; percent >= minimumPercent; percent -= 5) percentages.push(percent);
	if (percentages[percentages.length - 1] !== minimumPercent) percentages.push(minimumPercent);
	return percentages.map((percent) => percent / 100);
};

export const analyzeTableLayoutTradeoff = (
	measured: MeasuredTableLayout,
	targetWidth: number
): TableLayoutTradeoffSummary => {
	const heightOptimal = solveWeightedTableLayout(measured, targetWidth, {
		height: {enabled: true, weight: 100},
		density: {enabled: false, weight: 0}
	});
	const densityOptimal = solveWeightedTableLayout(measured, targetWidth, {
		height: {enabled: false, weight: 0},
		density: {enabled: true, weight: 100}
	});
	const heightDifference = Math.abs(heightOptimal.totalHeight - densityOptimal.totalHeight);
	const densityDifference = Math.abs(
		heightOptimal.informationDensity - densityOptimal.informationDensity
	);

	return {
		hasTradeoff: heightDifference > 0.01 || densityDifference > 0.0005,
		heightOptimalTotalHeight: heightOptimal.totalHeight,
		heightOptimalInformationDensity: heightOptimal.informationDensity,
		heightOptimalMinFontScale: heightOptimal.minAppliedFontScale,
		heightOptimalAverageFontScale: heightOptimal.averageFontScale,
		densityOptimalTotalHeight: densityOptimal.totalHeight,
		densityOptimalInformationDensity: densityOptimal.informationDensity,
		densityOptimalMinFontScale: densityOptimal.minAppliedFontScale,
		densityOptimalAverageFontScale: densityOptimal.averageFontScale
	};
};

export const solveStrictMinimumHeight = (
	measured: MeasuredTableLayout,
	targetWidth: number
): StrictTableLayoutResult => solveWeightedTableLayout(measured, targetWidth, {
	height: {enabled: true, weight: 100},
	density: {enabled: false, weight: 0}
});

export const optimizeMarkdownTable = async (
	table: ParsedMarkdownTable,
	settings: TableLayoutSettings,
	objectives: TableLayoutObjectives = DEFAULT_TABLE_LAYOUT_OBJECTIVES
): Promise<StrictTableLayoutResult> => {
	const measured = await measureMarkdownTable(table, settings);
	return solveWeightedTableLayout(measured, settings.targetWidth, objectives);
};

const WECHAT_INLINE_PROPS = [
	'font-family', 'font-size', 'font-weight', 'font-style',
	'line-height', 'letter-spacing', 'text-align', 'text-indent', 'text-decoration',
	'color', 'background-color', 'background',
	'margin', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right',
	'padding', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
	'border', 'border-left', 'border-right', 'border-top', 'border-bottom',
	'border-radius', 'border-collapse',
	'list-style-type', 'list-style-position',
	'display', 'white-space', 'overflow-wrap', 'word-break',
	'box-shadow',
];

interface WechatClipboardOptions {
	styleSourceElement?: Element | null;
	backgroundSourceElement?: Element | null;
}

const LOVPEN_ACTION_SELECTOR = [
	'.lovpen-code-copy-btn',
	'.lovpen-code-copy-img-btn',
	'.lovpen-code-upload-btn',
	'.lovpen-code-info-btn',
	'.lovpen-code-info-tooltip',
	'.lovpen-table-copy-btn',
	'.lovpen-table-copy-img-btn',
	'.lovpen-table-upload-btn',
	'.lovpen-table-info-btn',
	'.lovpen-table-info-tooltip',
].join(', ');

const removeWechatUnsupportedElements = (container: HTMLElement): void => {
	container.querySelectorAll('.lp-chooser,.lp-platform,[data-lp-review],[data-lp-view]:not([data-lp-view="wechat"])').forEach(el => el.remove());
	container.querySelectorAll<HTMLElement>('[data-lp-view="wechat"]').forEach(el => {
		el.style.display = 'block';
		el.removeAttribute('data-lp-view');
	});
	container.querySelectorAll('script, style, link[rel="stylesheet"]').forEach((element) => element.remove());
};

const removeLovpenActionElements = (container: HTMLElement): void => {
	container.querySelectorAll(LOVPEN_ACTION_SELECTOR).forEach((element) => element.remove());
};

const normalizeWechatImageStyles = (container: HTMLElement): void => {
	container.querySelectorAll('img').forEach((image) => {
		const imageElement = image as HTMLElement;
		imageElement.style.maxWidth = '100%';
		imageElement.style.height = 'auto';

		if (!imageElement.closest('.lovpen-image-figure')) return;

		imageElement.style.removeProperty('margin');
		imageElement.style.removeProperty('margin-top');
		imageElement.style.removeProperty('margin-bottom');
		imageElement.style.removeProperty('margin-left');
		imageElement.style.removeProperty('margin-right');
		imageElement.style.display = 'block';
		imageElement.style.margin = '0 auto';
	});
};

const isUsefulStyleValue = (value: string): boolean =>
	Boolean(value) && value !== 'none' && value !== 'normal' && value !== '0px';

const getRootBackgroundStyles = (sourceElement: Element): string[] => {
	const computed = window.getComputedStyle(sourceElement);
	const styles: string[] = [];
	const backgroundColor = computed.getPropertyValue('background-color');
	const backgroundImage = computed.getPropertyValue('background-image');

	if (backgroundColor && backgroundColor !== 'rgba(0, 0, 0, 0)') {
		styles.push(`background-color: ${backgroundColor}`);
	}

	if (backgroundImage && backgroundImage !== 'none') {
		styles.push(`background-image: ${backgroundImage}`);

		const backgroundSize = computed.getPropertyValue('background-size');
		const backgroundPosition = computed.getPropertyValue('background-position');
		const backgroundRepeat = computed.getPropertyValue('background-repeat');

		if (backgroundSize) styles.push(`background-size: ${backgroundSize}`);
		if (backgroundPosition) styles.push(`background-position: ${backgroundPosition}`);
		if (backgroundRepeat) styles.push(`background-repeat: ${backgroundRepeat}`);
	}

	return styles;
};

const getFirstBackgroundStyles = (sourceElement: Element | null | undefined): string[] => {
	if (!sourceElement) return [];

	const sourceStyles = getRootBackgroundStyles(sourceElement);
	if (sourceStyles.length > 0) return sourceStyles;

	for (const element of Array.from(sourceElement.querySelectorAll('*'))) {
		const styles = getRootBackgroundStyles(element);
		if (styles.length > 0) return styles;
	}

	return [];
};

const toWechatSectionRoot = (cloneElement: HTMLElement): HTMLElement => {
	if (cloneElement.tagName.toLowerCase() === 'section') return cloneElement;

	const section = document.createElement('section');
	for (const attribute of Array.from(cloneElement.attributes)) {
		section.setAttribute(attribute.name, attribute.value);
	}

	while (cloneElement.firstChild) {
		section.appendChild(cloneElement.firstChild);
	}

	return section;
};

const appendRootBoxStyles = (sourceElement: Element, cloneElement: HTMLElement): void => {
	const computed = window.getComputedStyle(sourceElement);
	const boxProps = [
		'margin', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right',
		'padding', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
		'border', 'border-left', 'border-right', 'border-top', 'border-bottom',
		'border-radius', 'border-collapse',
		'text-align', 'text-indent', 'text-decoration',
		'list-style-type', 'list-style-position',
		'overflow-wrap', 'word-break',
		'box-shadow',
	];
	const styles: string[] = [];

	for (const prop of boxProps) {
		const value = computed.getPropertyValue(prop);
		if (!isUsefulStyleValue(value)) continue;
		styles.push(`${prop}: ${value}`);
	}

	if (styles.length === 0) return;

	const existingStyle = cloneElement.getAttribute('style') || '';
	cloneElement.setAttribute('style', `${existingStyle}${styles.join('; ')};`);
};

const appendInlineComputedStyles = (
	originalElement: Element,
	cloneElement: HTMLElement,
	baseStyles: {
		fontFamily: string;
		fontSize: string;
		color: string;
		lineHeight: string;
	}
): void => {
	const computed = window.getComputedStyle(originalElement);
	const styles: string[] = [];

	for (const prop of WECHAT_INLINE_PROPS) {
		const value = computed.getPropertyValue(prop);
		if (!value || value === 'none' || value === 'normal' || value === '0px') continue;

		if (prop === 'font-family' && value === baseStyles.fontFamily) continue;
		if (prop === 'font-size' && value === baseStyles.fontSize) continue;
		if (prop === 'color' && value === baseStyles.color) continue;
		if (prop === 'line-height' && value === baseStyles.lineHeight) continue;

		styles.push(`${prop}: ${value}`);
	}

	if (styles.length === 0) return;

	const existingStyle = cloneElement.getAttribute('style') || '';
	cloneElement.setAttribute('style', `${existingStyle}${styles.join('; ')};`);
};

const extractLinesFromNode = (node: Node): Node[][] => {
	const lines: Node[][] = [[]];

	if (node.nodeType === Node.TEXT_NODE) {
		const text = node.textContent ?? '';
		const parts = text.split('\n');

		parts.forEach((part, index) => {
			if (index > 0) lines.push([]);
			if (!part) return;

			const converted = part
				.replace(/\t/g, '\u00a0\u00a0\u00a0\u00a0')
				.replace(/ /g, '\u00a0');
			lines[lines.length - 1].push(document.createTextNode(converted));
		});
	} else if (node.nodeType === Node.ELEMENT_NODE) {
		const element = node as HTMLElement;
		const clone = element.cloneNode(false) as HTMLElement;
		const style = getComputedStyle(element);

		if (style.color) clone.style.color = style.color;
		if (style.fontWeight) clone.style.fontWeight = style.fontWeight;
		if (style.fontStyle && style.fontStyle !== 'normal') clone.style.fontStyle = style.fontStyle;

		const childLines: Node[][] = [[]];
		element.childNodes.forEach((child) => {
			const subLines = extractLinesFromNode(child);
			subLines.forEach((subLine, index) => {
				if (index > 0) childLines.push([]);
				childLines[childLines.length - 1].push(...subLine);
			});
		});

		childLines.forEach((childLine, index) => {
			if (index > 0) lines.push([]);
			if (childLine.length === 0) return;

			const wrapper = clone.cloneNode(false) as HTMLElement;
			childLine.forEach((child) => wrapper.appendChild(child));
			lines[lines.length - 1].push(wrapper);
		});
	}

	return lines;
};

const preserveCodeSpacing = (container: HTMLElement): void => {
	container.querySelectorAll('pre').forEach((pre) => {
		const preElement = pre as HTMLElement;
		preElement.style.width = '100%';
		preElement.style.maxWidth = '100%';
		preElement.style.boxSizing = 'border-box';
		preElement.style.overflow = 'auto';
		preElement.style.overflowWrap = 'normal';
		preElement.style.wordBreak = 'normal';
	});

	container.querySelectorAll('pre code').forEach((code) => {
		const codeElement = code as HTMLElement;
		const lines = extractLinesFromNode(codeElement);
		codeElement.innerHTML = '';

		lines.forEach((lineNodes, index) => {
			const lineSpan = document.createElement('span');
			lineSpan.style.display = 'inline';
			lineSpan.style.whiteSpace = 'nowrap';

			lineNodes.forEach((node) => lineSpan.appendChild(node));
			codeElement.appendChild(lineSpan);

			if (index < lines.length - 1) {
				codeElement.appendChild(document.createElement('br'));
			}
		});
	});
};

export const extractWechatClipboardHTML = (
	articleElement: Element | null | undefined,
	fallbackContent = '',
	options: WechatClipboardOptions = {}
): string => {
	if (!articleElement) return fallbackContent;

	try {
		const clone = articleElement.cloneNode(true) as HTMLElement;
		const styleSourceElement = options.styleSourceElement || articleElement;
		const sourceComputed = window.getComputedStyle(styleSourceElement);
		const styleSourceBackgroundStyles = getRootBackgroundStyles(styleSourceElement);
		const backgroundStyles = styleSourceBackgroundStyles.length > 0
			? styleSourceBackgroundStyles
			: getFirstBackgroundStyles(options.backgroundSourceElement || styleSourceElement);
		const baseStyles = {
			fontFamily: sourceComputed.fontFamily,
			fontSize: sourceComputed.fontSize,
			color: sourceComputed.color,
			lineHeight: sourceComputed.lineHeight,
		};

		clone.style.cssText = [
			`font-family: ${baseStyles.fontFamily}`,
			`font-size: ${baseStyles.fontSize}`,
			`color: ${baseStyles.color}`,
			`line-height: ${baseStyles.lineHeight}`,
			`letter-spacing: ${sourceComputed.letterSpacing}`,
			...backgroundStyles,
		].join('; ');
		appendRootBoxStyles(articleElement, clone);

		const originalElements = articleElement.querySelectorAll('*');
		const cloneElements = clone.querySelectorAll('*');

		originalElements.forEach((originalElement, index) => {
			const cloneElement = cloneElements[index] as HTMLElement | undefined;
			if (!cloneElement?.style) return;
			appendInlineComputedStyles(originalElement, cloneElement, baseStyles);
		});

		normalizeWechatImageStyles(clone);
		removeLovpenActionElements(clone);
		removeWechatUnsupportedElements(clone);
		preserveCodeSpacing(clone);

		return toWechatSectionRoot(clone).outerHTML;
	} catch {
		const tempContainer = document.createElement('div');
		tempContainer.innerHTML = fallbackContent;
		normalizeWechatImageStyles(tempContainer);
		removeLovpenActionElements(tempContainer);
		removeWechatUnsupportedElements(tempContainer);
		preserveCodeSpacing(tempContainer);
		return tempContainer.innerHTML;
	}
};

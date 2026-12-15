import {blockToolbar, contentBlockCSS} from '@lovpen/shared';
import {mountPlatformBlocks} from '../services/platformMedia';
import React, { useRef, useEffect, memo } from 'react';
import { domToPng } from 'modern-screenshot';
import { domUpdater } from '../utils/domUpdater';

interface ArticleRendererProps {
  html: string;
}

const COPY_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const IMAGE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>`;
const INFO_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
const SUCCESS_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
const CODE_ACTION_SELECTOR = '.lovpen-code-copy-btn, .lovpen-code-copy-img-btn, .lovpen-code-upload-btn, .lovpen-code-info-btn, .lovpen-code-info-tooltip';
const TABLE_ACTION_SELECTOR = '.lovpen-table-copy-btn, .lovpen-table-copy-img-btn, .lovpen-table-upload-btn, .lovpen-table-info-btn, .lovpen-table-info-tooltip';
const IMAGE_SURFACE_SELECTOR = 'img, picture, figure, .lovpen-image-figure, .lovpen-image-figure a, .lovpen-image-caption';

function clearSurfaceBackground(element: HTMLElement | null | undefined) {
  if (!element) return;

  element.style.setProperty('background', 'transparent', 'important');
  element.style.setProperty('background-color', 'transparent', 'important');
  element.style.setProperty('background-image', 'none', 'important');
}

function isImageOnlyElement(element: Element): boolean {
  const allowedTags = new Set(['IMG', 'PICTURE', 'FIGURE']);
  if (allowedTags.has(element.tagName)) return true;

  const imageShellTags = new Set(['A', 'P', 'DIV', 'SPAN', 'CENTER']);
  if (imageShellTags.has(element.tagName)) {
    return Array.from(element.childNodes).every((node) =>
      node.nodeType === Node.TEXT_NODE
        ? !node.textContent?.trim()
        : node.nodeType === Node.ELEMENT_NODE && isImageOnlyElement(node as Element)
    );
  }

  return false;
}

function clearRenderedImageBackgrounds(container: HTMLElement) {
  container.querySelectorAll<HTMLElement>(IMAGE_SURFACE_SELECTOR).forEach(clearSurfaceBackground);

  container.querySelectorAll<HTMLImageElement>('img').forEach((image) => {
    if (image.closest('[data-lp-block]')) return;
    image.style.setProperty('mix-blend-mode', 'multiply', 'important');

    let current = image.parentElement;
    while (
      current &&
      current !== container &&
      !current.matches('#article-section, .lovpen, .lovpen-renderer')
    ) {
      if (!isImageOnlyElement(current)) break;
      clearSurfaceBackground(current);
      current = current.parentElement;
    }
  });
}

function positionFloatingTooltip(btn: HTMLButtonElement, tooltip: HTMLDivElement) {
  const margin = 8;
  const rect = btn.getBoundingClientRect();
  const tooltipWidth = tooltip.offsetWidth;
  const tooltipHeight = tooltip.offsetHeight;
  const left = Math.max(margin, Math.min(rect.right - tooltipWidth, window.innerWidth - tooltipWidth - margin));
  const top = Math.max(margin, Math.min(rect.bottom + margin, window.innerHeight - tooltipHeight - margin));

  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
  tooltip.style.visibility = 'visible';
}

function applyFloatingButtonStyle(btn: HTMLButtonElement, right: number) {
  Object.assign(btn.style, {
    position: 'absolute',
    top: '8px',
    right: `${right}px`,
    padding: '6px',
    borderRadius: '4px',
    border: 'none',
    cursor: 'pointer',
    backgroundColor: 'rgba(0,0,0,0.3)',
    color: 'rgba(255,255,255,0.8)',
    transition: 'all 0.2s',
    zIndex: '20',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  });

  btn.addEventListener('mouseenter', () => {
    btn.style.backgroundColor = 'rgba(0,0,0,0.5)';
    btn.style.color = '#fff';
  });

  btn.addEventListener('mouseleave', () => {
    btn.style.backgroundColor = 'rgba(0,0,0,0.3)';
    btn.style.color = 'rgba(255,255,255,0.8)';
  });
}

/**
 * 创建复制按钮（原生 DOM）
 */
function createCopyButton(codeElement: HTMLElement): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = 'lovpen-code-copy-btn';
  btn.title = '复制代码';
  btn.innerHTML = COPY_ICON;

  Object.assign(btn.style, {
    position: 'absolute',
    top: '8px',
    right: '8px',
    padding: '6px',
    borderRadius: '4px',
    border: 'none',
    cursor: 'pointer',
    backgroundColor: 'rgba(0,0,0,0.3)',
    color: 'rgba(255,255,255,0.8)',
    transition: 'all 0.2s',
    zIndex: '20',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  });

  btn.addEventListener('mouseenter', () => {
    btn.style.backgroundColor = 'rgba(0,0,0,0.5)';
    btn.style.color = '#fff';
  });

  btn.addEventListener('mouseleave', () => {
    btn.style.backgroundColor = 'rgba(0,0,0,0.3)';
    btn.style.color = 'rgba(255,255,255,0.8)';
  });

  btn.addEventListener('click', async () => {
    const text = codeElement.textContent || '';
    try {
      await navigator.clipboard.writeText(text);
      btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
      btn.title = '已复制';
      setTimeout(() => {
        btn.innerHTML = COPY_ICON;
        btn.title = '复制代码';
      }, 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  });

  return btn;
}

/**
 * 创建复制为图片按钮（原生 DOM）
 */
function createCopyAsImageButton(preElement: HTMLElement): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = 'lovpen-code-copy-img-btn';
  btn.title = '复制为图片';
  // 图片图标
  btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>`;

  Object.assign(btn.style, {
    position: 'absolute',
    top: '8px',
    right: '40px', // 在复制按钮左边
    padding: '6px',
    borderRadius: '4px',
    border: 'none',
    cursor: 'pointer',
    backgroundColor: 'rgba(0,0,0,0.3)',
    color: 'rgba(255,255,255,0.8)',
    transition: 'all 0.2s',
    zIndex: '20',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  });

  btn.addEventListener('mouseenter', () => {
    btn.style.backgroundColor = 'rgba(0,0,0,0.5)';
    btn.style.color = '#fff';
  });

  btn.addEventListener('mouseleave', () => {
    btn.style.backgroundColor = 'rgba(0,0,0,0.3)';
    btn.style.color = 'rgba(255,255,255,0.8)';
  });

  btn.addEventListener('click', async () => {
    try {
      // 检查是否有 zoom 缩放
      const zoomValue = preElement.style.getPropertyValue('zoom');
      const zoomRatio = zoomValue ? parseFloat(zoomValue) : 1;
      const hasZoom = zoomValue && zoomRatio < 1;

      // 克隆元素到隐藏容器进行截图，避免抖动
      const clone = preElement.cloneNode(true) as HTMLElement;

      // 移除克隆元素中的按钮
      clone.querySelectorAll(CODE_ACTION_SELECTOR).forEach(el => el.remove());

      // 如果有 zoom，在克隆元素上移除并展开
      if (hasZoom) {
        clone.style.removeProperty('zoom');
        clone.style.overflow = 'visible';
        clone.style.width = 'fit-content';
        clone.style.maxWidth = 'none';
      }

      // 创建不可见容器（opacity: 0 保证可渲染但不可见）
      const container = document.createElement('div');
      Object.assign(container.style, {
        position: 'fixed',
        left: '0',
        top: '0',
        opacity: '0',
        pointerEvents: 'none',
        zIndex: '-1',
      });
      container.appendChild(clone);
      document.body.appendChild(container);

      // 截图克隆元素
      const dataUrl = await domToPng(clone, {
        scale: 2,
        backgroundColor: null,
      });

      // 清理
      document.body.removeChild(container);

      let finalBlob: Blob;

      if (hasZoom) {
        // 用 Canvas 缩放图片以模拟 zoom 效果
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = reject;
          img.src = dataUrl;
        });

        const canvas = document.createElement('canvas');
        const targetWidth = Math.round(img.width * zoomRatio);
        const targetHeight = Math.round(img.height * zoomRatio);
        canvas.width = targetWidth;
        canvas.height = targetHeight;

        const ctx = canvas.getContext('2d')!;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

        finalBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('Canvas toBlob failed'));
          }, 'image/png');
        });
      } else {
        // 无缩放，直接使用原图
        const res = await fetch(dataUrl);
        finalBlob = await res.blob();
      }

      // 复制到剪贴板
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': finalBlob })
      ]);

      // 成功反馈
      btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
      btn.title = '已复制';
      setTimeout(() => {
        btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>`;
        btn.title = '复制为图片';
      }, 2000);
    } catch (err) {
      console.error('Failed to copy as image:', err);
    }
  });

  return btn;
}

/**
 * 从 HTML 表格元素提取 Markdown 格式的表格内容
 */
function extractTableMarkdown(tableElement: HTMLElement): string {
  const rows: string[] = [];
  const tableRows = tableElement.querySelectorAll('tr');

  tableRows.forEach((tr, rowIndex) => {
    const cells = tr.querySelectorAll('th, td');
    const cellContents: string[] = [];

    cells.forEach((cell) => {
      // 获取单元格文本内容，处理内部的格式
      let text = cell.textContent?.trim() || '';
      // 转义 | 字符
      text = text.replace(/\|/g, '\\|');
      cellContents.push(text);
    });

    rows.push(`| ${cellContents.join(' | ')} |`);

    // 在表头行后添加分隔行
    if (rowIndex === 0 && tr.querySelector('th')) {
      const separators = Array(cells.length).fill('---');
      rows.push(`| ${separators.join(' | ')} |`);
    }
  });

  return rows.join('\n');
}

const UPLOAD_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`;
const LOADING_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="animate-spin"><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"/><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/><line x1="4.93" y1="19.07" x2="7.76" y2="16.24"/><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"/></svg>`;
const ERROR_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`;

/**
 * 创建复制表格 Markdown 按钮（原生 DOM）
 */
function createTableCopyButton(tableElement: HTMLElement): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = 'lovpen-table-copy-btn';
  btn.title = '复制表格';
  btn.innerHTML = COPY_ICON;
  applyFloatingButtonStyle(btn, 8);

  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(extractTableMarkdown(tableElement));
      btn.innerHTML = SUCCESS_ICON;
      btn.title = '已复制';
      setTimeout(() => {
        btn.innerHTML = COPY_ICON;
        btn.title = '复制表格';
      }, 2000);
    } catch (err) {
      console.error('Failed to copy table:', err);
    }
  });

  return btn;
}

/**
 * 创建表格信息按钮（原生 DOM）
 */
function createTableInfoButton(tableElement: HTMLElement): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = 'lovpen-table-info-btn';
  btn.title = '查看信息';
  btn.innerHTML = INFO_ICON;
  applyFloatingButtonStyle(btn, 104);

  let tooltip: HTMLDivElement | null = null;

  const showTooltip = () => {
    if (tooltip) return;

    const rows = tableElement.querySelectorAll('tr').length;
    const firstRow = tableElement.querySelector('tr');
    const columns = firstRow?.querySelectorAll('th, td').length ?? 0;
    const cells = tableElement.querySelectorAll('th, td').length;

    tooltip = document.createElement('div');
    tooltip.className = 'lovpen-table-info-tooltip';
    tooltip.innerHTML = `
      <div style="font-weight:600;margin-bottom:6px;border-bottom:1px solid rgba(255,255,255,0.2);padding-bottom:4px;">表格信息</div>
      <div style="display:flex;justify-content:space-between;gap:16px;"><span>行数</span><span>${rows}</span></div>
      <div style="display:flex;justify-content:space-between;gap:16px;"><span>列数</span><span>${columns}</span></div>
      <div style="display:flex;justify-content:space-between;gap:16px;"><span>单元格</span><span>${cells}</span></div>
    `;

    Object.assign(tooltip.style, {
      position: 'fixed',
      padding: '8px 12px',
      borderRadius: '6px',
      backgroundColor: 'rgba(0,0,0,0.85)',
      color: '#fff',
      fontSize: '12px',
      lineHeight: '1.6',
      zIndex: '9999',
      minWidth: '120px',
      boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
      visibility: 'hidden',
      pointerEvents: 'none',
    });

    document.body.appendChild(tooltip);
    positionFloatingTooltip(btn, tooltip);
  };

  const hideTooltip = () => {
    tooltip?.remove();
    tooltip = null;
  };

  btn.addEventListener('mouseenter', showTooltip);
  btn.addEventListener('mouseleave', hideTooltip);

  return btn;
}

/**
 * 创建表格上传为图片按钮（原生 DOM，不绑定 click — 由事件委托处理）
 */
function createTableUploadAsImageButton(tableIndex: number): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = 'lovpen-table-upload-btn';
  btn.dataset.tableIndex = String(tableIndex);
  btn.title = '上传为图片';
  btn.innerHTML = UPLOAD_ICON;

  Object.assign(btn.style, {
    position: 'absolute',
    top: '8px',
    right: '72px',
    padding: '6px',
    borderRadius: '4px',
    border: 'none',
    cursor: 'pointer',
    backgroundColor: 'rgba(0,0,0,0.3)',
    color: 'rgba(255,255,255,0.8)',
    transition: 'all 0.2s',
    zIndex: '20',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  });

  btn.addEventListener('mouseenter', () => {
    btn.style.backgroundColor = 'rgba(0,0,0,0.5)';
    btn.style.color = '#fff';
  });

  btn.addEventListener('mouseleave', () => {
    btn.style.backgroundColor = 'rgba(0,0,0,0.3)';
    btn.style.color = 'rgba(255,255,255,0.8)';
  });

  return btn;
}

/**
 * 表格上传点击处理（由事件委托调用，从当前 live DOM 中查找表格）
 */
async function handleTableUploadClick(btn: HTMLButtonElement, container: HTMLElement) {
  const tableIndex = parseInt(btn.dataset.tableIndex || '', 10);
  // 从当前 live DOM 查找表格，避免引用已脱离 DOM 的旧节点
  const liveTable = container.querySelectorAll('table')[tableIndex] as HTMLElement | undefined;
  console.log('[DEBUG][TableUpload] click, tableIndex:', tableIndex, 'liveTable found:', !!liveTable);

  if (!liveTable) {
    console.error('[DEBUG][TableUpload] table not found in live DOM at index', tableIndex);
    return;
  }

  try {
    const api = (window as any).lovpenReactAPI;
    if (!api?.uploadTableAsImage) {
      console.error('[DEBUG][TableUpload] uploadTableAsImage API not available');
      return;
    }

    btn.innerHTML = LOADING_ICON;
    btn.title = '上传中...';

    // 临时隐藏按钮
    const wrapper = liveTable.closest('.lovpen-table-wrapper');
    const allBtns = wrapper?.querySelectorAll(TABLE_ACTION_SELECTOR);
    allBtns?.forEach(b => (b as HTMLElement).style.display = 'none');

    // 临时移除高度限制，确保截图完整（直接截图 live table 保留样式）
    const savedStyles = {
      maxHeight: liveTable.style.maxHeight,
      overflow: liveTable.style.overflow,
      height: liveTable.style.height,
      wrapperMaxHeight: (wrapper as HTMLElement)?.style.maxHeight || '',
      wrapperOverflow: (wrapper as HTMLElement)?.style.overflow || '',
    };
    liveTable.style.maxHeight = 'none';
    liveTable.style.overflow = 'visible';
    liveTable.style.height = 'auto';
    if (wrapper) {
      (wrapper as HTMLElement).style.maxHeight = 'none';
      (wrapper as HTMLElement).style.overflow = 'visible';
    }

    // 显式传入宽高，防止 modern-screenshot 内部克隆后脱离布局上下文导致宽度变窄
    const captureWidth = liveTable.offsetWidth;
    const captureHeight = liveTable.scrollHeight;
    console.log('[DEBUG][TableUpload] starting domToPng, size:', captureWidth, 'x', captureHeight);
    const dataUrl = await domToPng(liveTable, {
      scale: 2,
      backgroundColor: '#ffffff',
      width: captureWidth,
      height: captureHeight,
      style: {
        width: `${captureWidth}px`,
        minWidth: `${captureWidth}px`,
        maxHeight: 'none',
        overflow: 'visible',
        height: 'auto',
      },
    });
    console.log('[DEBUG][TableUpload] domToPng done, dataUrl length:', dataUrl?.length);

    // 恢复样式
    liveTable.style.maxHeight = savedStyles.maxHeight;
    liveTable.style.overflow = savedStyles.overflow;
    liveTable.style.height = savedStyles.height;
    if (wrapper) {
      (wrapper as HTMLElement).style.maxHeight = savedStyles.wrapperMaxHeight;
      (wrapper as HTMLElement).style.overflow = savedStyles.wrapperOverflow;
    }
    allBtns?.forEach(b => (b as HTMLElement).style.display = 'flex');

    const tableMarkdown = extractTableMarkdown(liveTable);
    console.log('[DEBUG][TableUpload] tableMarkdown length:', tableMarkdown?.length);

    console.log('[DEBUG][TableUpload] calling api.uploadTableAsImage');
    const result = await api.uploadTableAsImage(tableMarkdown, dataUrl);
    console.log('[DEBUG][TableUpload] api result:', JSON.stringify(result));

    if (result.success) {
      btn.innerHTML = SUCCESS_ICON;
      btn.title = result.error || '已上传';
    } else {
      btn.innerHTML = ERROR_ICON;
      btn.title = result.error || '上传失败';
    }

    setTimeout(() => {
      btn.innerHTML = UPLOAD_ICON;
      btn.title = '上传为图片';
    }, 3000);
  } catch (err) {
    console.error('[DEBUG][TableUpload] Failed:', err);
    btn.innerHTML = ERROR_ICON;
    btn.title = '上传失败';
  }
}

/**
 * 创建表格复制为图片按钮（原生 DOM）
 */
function createTableCopyAsImageButton(tableElement: HTMLElement): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = 'lovpen-table-copy-img-btn';
  btn.title = '复制为图片';
  // 图片图标
  btn.innerHTML = IMAGE_ICON;

  Object.assign(btn.style, {
    position: 'absolute',
    top: '8px',
    right: '40px',
    padding: '6px',
    borderRadius: '4px',
    border: 'none',
    cursor: 'pointer',
    backgroundColor: 'rgba(0,0,0,0.3)',
    color: 'rgba(255,255,255,0.8)',
    transition: 'all 0.2s',
    zIndex: '20',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  });

  btn.addEventListener('mouseenter', () => {
    btn.style.backgroundColor = 'rgba(0,0,0,0.5)';
    btn.style.color = '#fff';
  });

  btn.addEventListener('mouseleave', () => {
    btn.style.backgroundColor = 'rgba(0,0,0,0.3)';
    btn.style.color = 'rgba(255,255,255,0.8)';
  });

  btn.addEventListener('click', async () => {
    try {
      // 临时隐藏按钮
      const btns = tableElement.parentElement?.querySelectorAll(TABLE_ACTION_SELECTOR);
      btns?.forEach(b => (b as HTMLElement).style.display = 'none');

      // 直接截图原始表格（避免克隆导致的样式丢失问题）
      const dataUrl = await domToPng(tableElement, {
        scale: 2,
        backgroundColor: '#ffffff',
      });

      // 恢复按钮显示
      btns?.forEach(b => (b as HTMLElement).style.display = 'flex');

      // 转换为 Blob 并复制到剪贴板
      const res = await fetch(dataUrl);
      const blob = await res.blob();

      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob })
      ]);

      // 成功反馈
      btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
      btn.title = '已复制';
      setTimeout(() => {
        btn.innerHTML = IMAGE_ICON;
        btn.title = '复制为图片';
      }, 2000);
    } catch (err) {
      console.error('Failed to copy table as image:', err);
    }
  });

  return btn;
}

/**
 * 创建信息查看按钮（原生 DOM）
 * 显示代码块的语言、行数、字符数等信息
 */
function createInfoButton(codeElement: HTMLElement): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = 'lovpen-code-info-btn';
  btn.title = '查看信息';
  // info 图标
  btn.innerHTML = INFO_ICON;

  Object.assign(btn.style, {
    position: 'absolute',
    top: '8px',
    right: '104px', // 在上传按钮左边
    padding: '6px',
    borderRadius: '4px',
    border: 'none',
    cursor: 'pointer',
    backgroundColor: 'rgba(0,0,0,0.3)',
    color: 'rgba(255,255,255,0.8)',
    transition: 'all 0.2s',
    zIndex: '20',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  });

  btn.addEventListener('mouseenter', () => {
    btn.style.backgroundColor = 'rgba(0,0,0,0.5)';
    btn.style.color = '#fff';
  });

  btn.addEventListener('mouseleave', () => {
    btn.style.backgroundColor = 'rgba(0,0,0,0.3)';
    btn.style.color = 'rgba(255,255,255,0.8)';
  });

  // 创建 tooltip 弹窗
  let tooltip: HTMLDivElement | null = null;

  const showTooltip = () => {
    if (tooltip) return;

    // 获取代码信息
    const text = codeElement.textContent || '';
    const lines = text.split('\n');
    const lineCount = lines.length;
    const charCount = text.length;
    const wordCount = text.trim().split(/\s+/).filter(Boolean).length;

    // 从 class 获取语言（如 language-javascript）
    const langClass = Array.from(codeElement.classList).find(c => c.startsWith('language-'));
    const language = langClass ? langClass.replace('language-', '') : 'plain text';

    tooltip = document.createElement('div');
    tooltip.className = 'lovpen-code-info-tooltip';
    tooltip.innerHTML = `
      <div style="font-weight:600;margin-bottom:6px;border-bottom:1px solid rgba(255,255,255,0.2);padding-bottom:4px;">代码信息</div>
      <div style="display:flex;justify-content:space-between;gap:16px;"><span>语言</span><span>${language}</span></div>
      <div style="display:flex;justify-content:space-between;gap:16px;"><span>行数</span><span>${lineCount}</span></div>
      <div style="display:flex;justify-content:space-between;gap:16px;"><span>字符</span><span>${charCount}</span></div>
      <div style="display:flex;justify-content:space-between;gap:16px;"><span>单词</span><span>${wordCount}</span></div>
    `;

    Object.assign(tooltip.style, {
      position: 'fixed',
      padding: '8px 12px',
      borderRadius: '6px',
      backgroundColor: 'rgba(0,0,0,0.85)',
      color: '#fff',
      fontSize: '12px',
      lineHeight: '1.6',
      zIndex: '9999',
      minWidth: '120px',
      maxWidth: '240px',
      wordBreak: 'break-word',
      boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
      visibility: 'hidden',
      pointerEvents: 'none',
    });

    document.body.appendChild(tooltip);
    positionFloatingTooltip(btn, tooltip);
  };

  const hideTooltip = () => {
    if (tooltip) {
      tooltip.remove();
      tooltip = null;
    }
  };

  btn.addEventListener('mouseenter', showTooltip);
  btn.addEventListener('mouseleave', hideTooltip);

  return btn;
}

/**
 * 创建上传为图片按钮（原生 DOM）
 * 截图代码块并上传到云存储，替换源Markdown
 */
function createUploadAsImageButton(preElement: HTMLElement, codeElement: HTMLElement): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = 'lovpen-code-upload-btn';
  btn.title = '上传为图片';
  // 上传图标
  btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`;

  Object.assign(btn.style, {
    position: 'absolute',
    top: '8px',
    right: '72px', // 在复制为图片按钮左边
    padding: '6px',
    borderRadius: '4px',
    border: 'none',
    cursor: 'pointer',
    backgroundColor: 'rgba(0,0,0,0.3)',
    color: 'rgba(255,255,255,0.8)',
    transition: 'all 0.2s',
    zIndex: '20',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  });

  btn.addEventListener('mouseenter', () => {
    btn.style.backgroundColor = 'rgba(0,0,0,0.5)';
    btn.style.color = '#fff';
  });

  btn.addEventListener('mouseleave', () => {
    btn.style.backgroundColor = 'rgba(0,0,0,0.3)';
    btn.style.color = 'rgba(255,255,255,0.8)';
  });

  btn.addEventListener('click', async () => {
    try {
      // 检查API是否可用
      const api = (window as any).lovpenReactAPI;
      if (!api?.uploadCodeBlockAsImage) {
        console.error('uploadCodeBlockAsImage API not available');
        return;
      }

      // 显示加载状态
      btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="animate-spin"><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"/><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/><line x1="4.93" y1="19.07" x2="7.76" y2="16.24"/><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"/></svg>`;
      btn.title = '上传中...';

      // 克隆元素截图
      const clone = preElement.cloneNode(true) as HTMLElement;
      clone.querySelectorAll(CODE_ACTION_SELECTOR).forEach(el => el.remove());

      // 处理 zoom
      const zoomValue = preElement.style.getPropertyValue('zoom');
      const zoomRatio = zoomValue ? parseFloat(zoomValue) : 1;
      const hasZoom = zoomValue && zoomRatio < 1;

      if (hasZoom) {
        clone.style.removeProperty('zoom');
        clone.style.overflow = 'visible';
        clone.style.width = 'fit-content';
        clone.style.maxWidth = 'none';
      }

      const container = document.createElement('div');
      Object.assign(container.style, {
        position: 'fixed',
        left: '0',
        top: '0',
        opacity: '0',
        pointerEvents: 'none',
        zIndex: '-1',
      });
      container.appendChild(clone);
      document.body.appendChild(container);

      let dataUrl = await domToPng(clone, { scale: 2, backgroundColor: null });
      document.body.removeChild(container);

      // 如果有 zoom，缩放图片
      if (hasZoom) {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = reject;
          img.src = dataUrl;
        });

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * zoomRatio);
        canvas.height = Math.round(img.height * zoomRatio);
        const ctx = canvas.getContext('2d')!;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        dataUrl = canvas.toDataURL('image/png');
      }

      // 获取代码内容用于匹配
      const codeContent = codeElement.textContent || '';

      // 调用API上传并替换
      const result = await api.uploadCodeBlockAsImage(codeContent, dataUrl);

      if (result.success) {
        btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
        btn.title = result.error || '已上传';
      } else {
        btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`;
        btn.title = result.error || '上传失败';
      }

      setTimeout(() => {
        btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`;
        btn.title = '上传为图片';
      }, 3000);
    } catch (err) {
      console.error('Failed to upload as image:', err);
      btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`;
      btn.title = '上传失败';
    }
  });

  return btn;
}

/**
 * 文章渲染组件
 * 初始渲染后，通过domUpdater直接更新DOM
 * 使用 memo 避免父组件状态变化导致不必要的重渲染（会清除注入的按钮）
 */
export const ArticleRenderer: React.FC<ArticleRendererProps> = memo(({ html }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const isInitialized = useRef(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = root.current;
    if (!host) return;
    let cleanup: (() => void) | undefined;
    const refresh = () => {
      cleanup?.();
      const hasBlocks = Boolean(host.querySelector('[data-lp-block]'));
      const toolbar = host.querySelector<HTMLElement>('.lp-chooser')!;
      toolbar.hidden = !hasBlocks;
      if (hasBlocks) cleanup = mountPlatformBlocks(host);
    };
    refresh();
    const unsubscribe = domUpdater.onUpdate(refresh);
    return () => { unsubscribe(); cleanup?.(); };
  }, [html]);

  useEffect(() => {
    if (containerRef.current) {
      // 注册容器到domUpdater
      domUpdater.setArticleContainer(containerRef.current);

      // 如果不是首次渲染，不更新（让domUpdater处理）
      if (isInitialized.current) {
        return;
      }

      // 标记为已初始化
      isInitialized.current = true;
    }

    // 清理函数
    return () => {
      domUpdater.setArticleContainer(null);
    };
  }, []);

  // 注入复制按钮到代码块（使用原生 DOM，避免 React 重渲染清除按钮）
  useEffect(() => {
    if (!containerRef.current) return;

    const injectCopyButtons = () => {
      const container = containerRef.current;
      if (!container) return;

      clearRenderedImageBackgrounds(container);

      // 清理旧按钮和 tooltip
      container.querySelectorAll(`${CODE_ACTION_SELECTOR}, ${TABLE_ACTION_SELECTOR}`).forEach(el => el.remove());
      document.querySelectorAll('.lovpen-code-info-tooltip, .lovpen-table-info-tooltip').forEach(el => el.remove());

      // 处理代码块
      const preElements = container.querySelectorAll('pre');

      preElements.forEach((pre) => {
        const code = pre.querySelector('code');
        if (!code) return;

	        // 设置 pre 为 relative 定位
	        (pre as HTMLElement).style.position = 'relative';
	        (pre as HTMLElement).classList.add('lovpen-code-action-wrapper');

        // 创建并添加按钮（从右到左：复制代码、复制为图片、上传为图片、查看信息）
        const copyBtn = createCopyButton(code as HTMLElement);
        const imgBtn = createCopyAsImageButton(pre as HTMLElement);
        const uploadBtn = createUploadAsImageButton(pre as HTMLElement, code as HTMLElement);
        const infoBtn = createInfoButton(code as HTMLElement);
        pre.appendChild(infoBtn);
        pre.appendChild(uploadBtn);
        pre.appendChild(imgBtn);
        pre.appendChild(copyBtn);
      });

      // 处理表格 - 添加复制为图片按钮
      const tableElements = container.querySelectorAll('table');

      tableElements.forEach((table, tableIndex) => {
        // 表格需要包裹在一个 relative 容器中，以便定位按钮
        let wrapper = table.parentElement;

        // 检查是否已经有包裹容器
        if (!wrapper || !wrapper.classList.contains('lovpen-table-wrapper')) {
          wrapper = document.createElement('div');
          wrapper.className = 'lovpen-table-wrapper';
          Object.assign(wrapper.style, {
            position: 'relative',
            display: 'inline-block',
            width: '100%',
          });
          table.parentNode?.insertBefore(wrapper, table);
          wrapper.appendChild(table);
        }

	        // 创建并添加按钮（从右到左：复制表格、复制为图片、上传为图片、查看信息）
	        const copyBtn = createTableCopyButton(table as HTMLElement);
	        const imgBtn = createTableCopyAsImageButton(table as HTMLElement);
	        const uploadBtn = createTableUploadAsImageButton(tableIndex);
	        const infoBtn = createTableInfoButton(table as HTMLElement);
	        wrapper.appendChild(infoBtn);
	        wrapper.appendChild(uploadBtn);
	        wrapper.appendChild(imgBtn);
	        wrapper.appendChild(copyBtn);
	      });
    };

    // 事件委托：在稳定的 container 上监听表格上传按钮点击
    // 即使 React 重渲染替换了 innerHTML，事件委托仍能从 live DOM 中找到正确的表格
    const handleClick = (e: Event) => {
      const target = (e.target as HTMLElement).closest('.lovpen-table-upload-btn') as HTMLButtonElement | null;
      if (!target || !containerRef.current) return;
      e.stopPropagation();
      e.preventDefault();
      handleTableUploadClick(target, containerRef.current);
    };
    const container = containerRef.current;
    container.addEventListener('click', handleClick, true);

    // 初始注入（使用 rAF 确保 DOM 已渲染）
    const rafId = requestAnimationFrame(injectCopyButtons);

    // 订阅 domUpdater 更新事件
    const unsubscribe = domUpdater.onUpdate(injectCopyButtons);

    return () => {
      container.removeEventListener('click', handleClick, true);
      cancelAnimationFrame(rafId);
      unsubscribe();
    };
  }, [html]);

  return (
    <div ref={root}>
      <style>{contentBlockCSS}</style>
      <div hidden className="lp-chooser" dangerouslySetInnerHTML={{__html: blockToolbar}} />
      <div ref={containerRef} style={{background: 'transparent'}} dangerouslySetInnerHTML={{__html: html}} />
    </div>
  );
});

ArticleRenderer.displayName = 'ArticleRenderer';

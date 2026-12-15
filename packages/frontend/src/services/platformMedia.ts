import {mountContentBlocks} from '@lovpen/shared';

type Prepare = () => Promise<void>;
const pending = new WeakMap<HTMLElement, Prepare>();

export async function prepareForCopy(root: Element, platform: 'wechat'|'xiaohongshu') {
	const selector = '[data-lp-view="'+platform+'"] [data-lp-compose]';
	for (const slot of root.querySelectorAll<HTMLElement>(selector)) {
		// WeChat strips the review-only players. Only the image needs to travel in the HTML.
		if (platform === 'wechat' && slot.dataset.lpCompose !== 'gif') continue;
		const prepare = pending.get(slot);
		if (!prepare) throw Error('预览已变更，请重新选择平台');
		await prepare();
	}
}

export function mountPlatformBlocks(root: HTMLElement) {
	const cleanup = mountContentBlocks(root);
	const controller = new AbortController();
	const {signal} = controller;
	const objectURLs = new Set<string>();
	const slots = Array.from(root.querySelectorAll<HTMLElement>('[data-lp-compose]'));
	const jobs = new Map<HTMLElement, Map<string, Promise<string>>>();
	// Encode only the chosen platform and avoid opening multiple video encoders per article.
	let queue: Promise<unknown> = Promise.resolve();
	for (const slot of slots) {
		const block = slot.closest<HTMLElement>('[data-lp-block]')!;
		const format = slot.dataset.lpCompose!;
		const asset = slot.querySelector<HTMLMediaElement|HTMLImageElement>('img,video,audio')!;
		const download = slot.querySelector<HTMLAnchorElement>('a[download]')!;
		const status = slot.querySelector<HTMLElement>('[role=status]')!;
		const cache = jobs.get(block) || new Map<string,Promise<string>>();
		jobs.set(block,cache);
		const compose = async () => {
			signal.throwIfAborted();
			if (format==='gif' || format==='png') {
				const {comparisonImage} = await import('./comparisonImages');
				return comparisonImage(block,format,signal);
			}
			const {comparisonMedia} = await import('./comparisonTracks');
			const blob = await comparisonMedia(block,format,signal,t=>{
				if (!signal.aborted) status.textContent = '正在合成 '+Math.floor(t*100)+'%';
			});
			signal.throwIfAborted();
			const url = URL.createObjectURL(blob);
			objectURLs.add(url);
			return url;
		};
		let ready: Promise<void> | undefined;
		const prepare = async () => {
			status.textContent = '正在合成…';
			let task = cache.get(format);
			if (!task) {
				task = queue.then(compose);
				cache.set(format,task);
				queue = task.catch(()=>{});
			}
			try {
				const url = await task;
				signal.throwIfAborted();
				asset.src = url;
				asset.hidden = false;
				if (asset instanceof HTMLImageElement) await asset.decode();
				signal.throwIfAborted();
				download.href = url;
				download.hidden = false;
				status.textContent = '';
			} catch(error) {
				const reason = error instanceof Error ? error.name : 'Error';
				if (!signal.aborted) status.textContent = '合成失败（'+reason+'），请检查素材与浏览器格式支持，或使用本地备料。';
				throw error;
			}
		};
		pending.set(slot,()=>ready ??= prepare());
	}
	const activate = () => {
		const platform = root.querySelector<HTMLElement>('.lp-platform [aria-pressed="true"]')?.dataset.platform;
		for (const slot of slots) {
			if (slot.closest<HTMLElement>('[data-lp-view]')?.dataset.lpView === platform) {
				void pending.get(slot)?.().catch(()=>{ /* The error belongs to this component. */ });
			}
		}
	};
	for (const tab of root.querySelectorAll('.lp-platform button')) tab.addEventListener('click',activate,{signal});
	activate();
	return () => {
		controller.abort();
		cleanup();
		slots.forEach(slot=>pending.delete(slot));
		objectURLs.forEach(url=>URL.revokeObjectURL(url));
	};
}

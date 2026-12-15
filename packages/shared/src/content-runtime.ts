// The standalone exporter also compiles this module directly. Keep it independent of the app shell.
export function mountContentBlocks(root: HTMLElement) {
	const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-lp-block]'));
	const listeners = new AbortController();
	const {signal} = listeners;
	const players = Array.from(root.querySelectorAll<HTMLMediaElement>('[data-lp-view] video,[data-lp-view] audio'));
	const listen = (element: Element, event: string, handler: () => void) =>
		element.addEventListener(event, handler, {signal});
	const buttons = root.querySelectorAll<HTMLButtonElement>('.lp-platform [data-platform]');
	function select(platform: string) {
		players.forEach(p => { if (!p.paused) p.pause(); });
		buttons.forEach(b => b.setAttribute('aria-pressed',String(b.dataset.platform === platform)));
		blocks.forEach(b => b.querySelectorAll<HTMLElement>('[data-lp-view]').forEach(v => {
			v.style.display = v.dataset.lpView === platform ? 'block' : 'none';
		}));
	}
	buttons.forEach(b => listen(b, 'click', () => select(b.dataset.platform!)));
	const active = Array.from(buttons).find(b => b.getAttribute('aria-pressed') === 'true');
	if (active) select(active.dataset.platform!);

	const start = (p: HTMLMediaElement) => Number(p.dataset.start || 0);
	const end = (p: HTMLMediaElement) => Math.min(Number(p.dataset.end || Infinity),p.duration);
	function exclusive(group: HTMLMediaElement[]) {
		players.forEach(p => { if (!p.paused && !group.includes(p)) p.pause(); });
	}
	for (const block of blocks) {
		const save = block.querySelector<HTMLButtonElement>('[data-card]');
		if (save) listen(save,'click', async () => {
			const images = Array.from(block.querySelectorAll<HTMLImageElement>('[data-lp-view=xiaohongshu] img'));
			const canvas = document.createElement('canvas');
			canvas.width = 1080;
			canvas.height = 1440;
			const ctx = canvas.getContext('2d')!;
			try {
				await Promise.all(images.map(i=>i.decode()));
				ctx.fillStyle = '#fbf7ef';
				ctx.fillRect(0,0,1080,1440);
				ctx.fillStyle = '#362a21';
				ctx.font = '500 38px system-ui';
				images.forEach((img,i)=>{
					const scale = Math.min(1000/img.naturalWidth,576/img.naturalHeight);
					const w = img.naturalWidth*scale, h = img.naturalHeight*scale;
					ctx.fillText(img.alt,40,i*700+84,1000);
					ctx.drawImage(img,(1080-w)/2,i*700+116+(576-h)/2,w,h);
				});
				const link = document.createElement('a');
				link.download = '对比图-'+(blocks.indexOf(block)+1)+'.png';
				link.href = canvas.toDataURL('image/png');
				link.click();
			} catch {
				save.textContent = '请导入本地素材或用 --prepare-media 导出';
			}
		});
		const pair = block.querySelector<HTMLElement>('.lp-pair');
		const range = pair?.querySelector('input');
		if (pair && range) listen(range,'input',()=>pair.style.setProperty('--amt',range.value+'%'));

		const prompt = block.querySelector<HTMLElement>('[data-prompt]');
		const copy = block.querySelector<HTMLButtonElement>('[data-copy]');
		if (copy && prompt) {
			const source = prompt.textContent || '';
			const inputs = Array.from(block.querySelectorAll<HTMLInputElement>('input[data-key]'));
			inputs.forEach(input => listen(input, 'input', () => {
				const values = new Map(inputs.map(i => [i.dataset.key, i.value]));
				prompt.textContent = source.replace(/【[^【】\n]{1,40}】|\{\{[^{}\n]{1,40}\}\}/g, k => values.get(k) || k);
				copy.textContent = '复制提示词';
			}));
			listen(copy, 'click', async () => {
				try {
					await navigator.clipboard.writeText(prompt.textContent || '');
					copy.textContent = '已复制';
				} catch {
					const selection = window.getSelection();
					const r = document.createRange();
					r.selectNodeContents(prompt);
					selection?.removeAllRanges();
					selection?.addRange(r);
					copy.textContent = '已选中，请手动复制';
				}
			});
		}
		const status = block.querySelector<HTMLElement>('.lp-status');
		const tracks = Array.from(block.querySelectorAll<HTMLMediaElement>('[data-lp-view=web] video,[data-lp-view=web] audio'));
		const sync = block.querySelector<HTMLButtonElement>('[data-sync]');
		const chain = block.querySelector<HTMLButtonElement>('[data-chain]');
		let playing = false;
		function stop() {
			playing = false;
			tracks.forEach(p => p.pause());
			if (sync) sync.textContent = '同步播放';
			if (chain) chain.textContent = '顺序试听';
		}
		function fail() {
			stop();
			if (status) status.textContent = '无法播放，请检查素材路径、格式和时间范围。';
		}
		const jump = (p: HTMLMediaElement, t: number) => {
			if (Math.abs(p.currentTime - t) > .01) p.currentTime = t;
		};
		for (const p of block.querySelectorAll<HTMLMediaElement>('audio,video')) {
			const paired = sync && tracks.includes(p);
			const reset = () => {
				if (start(p) >= p.duration) { fail(); return; }
				if (start(p)) jump(p,start(p));
			};
			if (p.readyState) reset();
			listen(p,'loadedmetadata',reset);
			listen(p,'play',()=>{
				if (!paired) exclusive([p]);
				if (p.currentTime < start(p) || p.currentTime >= end(p)) jump(p,start(p));
			});
			listen(p,'seeking',()=>{
				if (p.currentTime < start(p)) jump(p,start(p));
				if (p.currentTime > end(p)) jump(p,end(p));
			});
			const wave = p.parentElement?.querySelector<HTMLInputElement>('.lp-wave input');
			if (wave) {
				listen(wave,'input',()=>{
					if (end(p)>start(p)) jump(p,start(p)+(end(p)-start(p))*Number(wave.value)/1000);
				});
				listen(p,'timeupdate',()=>{
					wave.value = String(1000*(p.currentTime-start(p))/(end(p)-start(p)));
					wave.parentElement!.style.setProperty('--played',(Number(wave.value)/10)+'%');
				});
			}
			if (paired) continue;
			const finish = () => {
				p.pause();
				if (chain && playing && tracks.includes(p)) {
					const next = tracks[tracks.indexOf(p)+1];
					if (!next) stop();
					else { next.currentTime = start(next); next.play().catch(fail); }
				}
			};
			listen(p,'timeupdate',()=>{
				if (p.dataset.end && !p.paused && p.currentTime >= end(p) && !p.ended) finish();
			});
			listen(p,'ended',finish);
			if (chain && tracks.includes(p)) {
				listen(p,'pause',()=>{
					if (playing && !p.ended && p.currentTime < end(p) && tracks.every(t => t.paused)) stop();
				});
			}
		}
		if (chain && tracks.length) listen(chain,'click',()=>{
			if (playing) { stop(); return; }
			exclusive([]);
			playing = true;
			chain.textContent = '停止试听';
			tracks[0].currentTime = start(tracks[0]);
			tracks[0].play().catch(fail);
		});
		if (!sync || tracks.length !== 2) continue;
		const progress = block.querySelector<HTMLInputElement>('[data-sync]+input')!;
		const time = block.querySelector('output')!;
		const span = () => Math.min(...tracks.map(t=>end(t)-start(t)));
		const show = (t: number) => {
			progress.value = String(1000*t/span());
			time.textContent = t.toFixed(1)+' s';
		};
		const seek = (t: number) => {
			if (!Number.isFinite(t)) return;
			tracks.forEach(p => jump(p,start(p)+t));
			show(t);
		};
		listen(progress,'input',()=>seek(Number(progress.value)*span()/1000));
		listen(sync,'click',()=>{
			if (playing) { stop(); return; }
			exclusive(tracks);
			playing = true;
			if (status) status.textContent = '';
			sync.textContent = '暂停';
			if (Number(progress.value)>=999 || tracks.some(t=>t.ended)) seek(0);
			tracks.forEach(p=>{ p.muted=true; p.play().catch(fail); });
		});
		tracks.forEach(p=>{
			listen(p,'pause',()=>{if (playing) stop();});
			listen(p,'ended',()=>{stop();show(span());});
		});
		const [lead,second] = tracks;
		listen(lead,'timeupdate',()=>{
			if (!playing || !(span()>0)) return;
			const t = lead.currentTime-start(lead);
			if (t>=span()) {stop();seek(span());return;}
			if (Math.abs(second.currentTime-start(second)-t)>.09) jump(second,start(second)+t);
			show(Math.max(0,t));
		});
	}
	return () => {
		listeners.abort();
		players.forEach(p => p.pause());
	};
}

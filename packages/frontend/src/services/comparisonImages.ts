import {GIFEncoder, applyPalette, quantize} from 'gifenc';

function fit(ctx: CanvasRenderingContext2D, img: ImageBitmap, x: number, y: number, w: number, h: number) {
	const scale = Math.min(w/img.width, h/img.height);
	const width = Math.round(img.width*scale), height = Math.round(img.height*scale);
	ctx.drawImage(img, x+(w-width)/2, y+(h-height)/2, width, height);
}

function card(images: ImageBitmap[], names: string[]) {
	const canvas = document.createElement('canvas');
	canvas.width = 1080;
	canvas.height = 1440;
	const ctx = canvas.getContext('2d')!;
	ctx.fillStyle = '#fbf7ef';
	ctx.fillRect(0,0,1080,1440);
	ctx.fillStyle = '#362a21';
	ctx.font = '500 38px system-ui';
	images.forEach((img,i) => {
		ctx.fillText(names[i],40,i*700+84,1000);
		fit(ctx,img,40,i*700+116,1000,576);
	});
	return canvas.toDataURL('image/png');
}

async function animation([first, last]: ImageBitmap[], fade: boolean, signal: AbortSignal) {
	const canvas = document.createElement('canvas');
	const w = canvas.width = 720;
	const h = canvas.height = Math.max(2, Math.min(1080, Math.round(w*first.height/first.width)));
	const ctx = canvas.getContext('2d', {willReadFrequently:true})!;
	const gif = GIFEncoder();
	// Hold each end, then reverse the same frames. No hard cut when the loop restarts.
	const frames: {indices: Uint8Array; palette: number[][]; delay: number}[] = [];
	for (let i=0; i<=12; i++) {
		signal.throwIfAborted();
		const t = i/12;
		ctx.fillStyle = '#fbf7ef';
		ctx.fillRect(0,0,w,h);
		fit(ctx,first,0,0,w,h);
		ctx.save();
		if (fade) ctx.globalAlpha = t;
		else {
			ctx.beginPath();
			ctx.rect(w*(1-t),0,w*t,h);
			ctx.clip();
		}
		ctx.fillRect(0,0,w,h);
		fit(ctx,last,0,0,w,h);
		ctx.restore();
		const pixels = ctx.getImageData(0,0,w,h).data;
		const palette = quantize(pixels,256,{format:'rgb444'});
		frames.push({palette, indices:applyPalette(pixels,palette,'rgb444'), delay:i===0||i===12?850:90});
		await new Promise(resolve => requestAnimationFrame(resolve));
	}
	for (const {indices,palette,delay} of frames.concat(frames.slice(1,-1).reverse())) {
		gif.writeFrame(indices,w,h,{palette,delay,repeat:0});
	}
	gif.finish();
	const blob = new Blob([gif.bytes()],{type:'image/gif'});
	// The WeChat clipboard is HTML. A blob URL would expire when leaving the editor.
	return new Promise<string>((resolve,reject)=>{
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});
}

export async function comparisonImage(root: HTMLElement, format: string, signal: AbortSignal) {
	const pair = root.querySelector<HTMLElement>('.lp-pair')!;
	const sources = Array.from(pair.querySelectorAll('img'));
	const images: ImageBitmap[] = [];
	try {
		for (const image of sources) {
			const response = await fetch(image.src,{signal,credentials:'same-origin'});
			if (!response.ok) throw Error('图片读取失败');
			images.push(await createImageBitmap(await response.blob()));
		}
		if (images.length !== 2) throw Error('需要两张图片');
		return format === 'gif' ? await animation(images,pair.dataset.mode==='opacity',signal)
			: card(images,sources.map(i=>i.alt));
	} finally {
		images.forEach(image=>image.close());
	}
}

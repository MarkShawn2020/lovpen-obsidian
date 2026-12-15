type Segment = {blob: Blob; start: number; end?: number; title: string};
type Progress = (fraction: number) => void;
const sampleRate = 44100;

async function readTrack(track: HTMLMediaElement, signal: AbortSignal): Promise<Segment> {
	const response = await fetch(track.src,{signal,credentials:'same-origin'});
	if (!response.ok) throw Error('素材读取失败');
	return {
		blob: await response.blob(),
		start: Number(track.dataset.start || 0),
		end: track.dataset.end ? Number(track.dataset.end) : undefined,
		title: track.getAttribute('aria-label') || ''
	};
}

function lengthOf(item: Segment, duration: number) {
	const end = item.end ?? duration;
	if (!Number.isFinite(end) || end <= item.start || end > duration+.04 || item.start >= duration)
		throw Error('请检查片段起止时间');
	return Math.min(end,duration)-item.start;
}

async function extractAudio(items: Segment[], signal: AbortSignal) {
	const decoder = new OfflineAudioContext(2,1,sampleRate);
	const parts: AudioPart[] = [];
	for (const item of items) {
		signal.throwIfAborted();
		const audio = await decoder.decodeAudioData(await item.blob.arrayBuffer());
		const length = Math.round(lengthOf(item,audio.duration)*sampleRate);
		const offset = Math.round(item.start*sampleRate);
		const buffer = new AudioBuffer({numberOfChannels:2,length,sampleRate});
		for(let c=0;c<2;c++) {
			buffer.copyToChannel(audio.getChannelData(Math.min(c,audio.numberOfChannels-1)).subarray(offset,offset+length),c);
		}
		parts.push({buffer,title:item.title});
	}
	return parts;
}

type AudioPart = {buffer: AudioBuffer; title: string};

async function mp3(parts: AudioPart[], signal: AbortSignal, progress: Progress) {
	const {Mp3Encoder} = await import('@breezystack/lamejs');
	const encoder = new Mp3Encoder(2,sampleRate,192);
	const chunks: BlobPart[] = [];
	const total = parts.reduce((sum,p)=>sum+p.buffer.length,0);
	const pcm = (source: Float32Array) => Int16Array.from(source,v=>Math.round(Math.max(-1,Math.min(1,v))*32767));
	let written=0;
	for (const {buffer} of parts) {
		const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
		for (let i=0;i<buffer.length;i+=1152) {
			if (i%(1152*32)===0) {
				signal.throwIfAborted();
				progress((written+i)/total);
				await new Promise(resolve=>requestAnimationFrame(resolve));
			}
			const bytes = encoder.encodeBuffer(pcm(left.subarray(i,i+1152)),pcm(right.subarray(i,i+1152)));
			if (bytes.length) chunks.push(new Uint8Array(bytes));
		}
		written += buffer.length;
	}
	chunks.push(new Uint8Array(encoder.flush()));
	return new Blob(chunks,{type:'audio/mpeg'});
}

function drawWave(ctx: CanvasRenderingContext2D, part: AudioPart, index: number, total: number, ratio: number) {
	const {width,height} = ctx.canvas;
	const data = part.buffer.getChannelData(0);
	ctx.fillStyle = '#fbf7ef';
	ctx.fillRect(0,0,width,height);
	ctx.fillStyle = '#362a21';
	ctx.font = '500 36px system-ui';
	ctx.fillText((index+1)+' / '+total+'     '+part.title,54,95,width-108);
	for (let i=0;i<180;i++) {
		const start = Math.floor(data.length*i/180), end = Math.floor(data.length*(i+1)/180);
		let peak=0;
		for(let j=start;j<end;j+=Math.max(1,Math.floor((end-start)/160))) peak = Math.max(peak,Math.abs(data[j]));
		const h = 4+Math.sqrt(peak)*height*.55;
		ctx.fillStyle = i/180<ratio ? '#ac4727' : '#d5c4af';
		ctx.fillRect(54+i*(width-108)/180,height*.56-h/2,4,h);
	}
}

async function movie(items: Segment[], parts: AudioPart[] | null, signal: AbortSignal, progress: Progress) {
	const {Input, BlobSource, ALL_FORMATS, CanvasSink, Output, BufferTarget, Mp4OutputFormat, CanvasSource,
		AudioBufferSource} = await import('mediabunny');
	const canvas = document.createElement('canvas');
	canvas.width = 1080;
	canvas.height = parts ? 720 : 1216;
	const ctx = canvas.getContext('2d')!;
	const fps = 24;
	const output = new Output({format:new Mp4OutputFormat(),target:new BufferTarget()});
	const video = new CanvasSource(canvas,{codec:'avc',bitrate:3500000});
	output.addVideoTrack(video,{frameRate:fps});
	const sound = parts ? new AudioBufferSource({codec:'aac',bitrate:192000}) : null;
	if (sound) output.addAudioTrack(sound);
	const inputs: InstanceType<typeof Input>[] = [];
	try {
		await output.start();
		if (parts && sound) {
			const total = parts.reduce((sum,p)=>sum+p.buffer.duration,0);
			let offset=0;
			for (const [i,part] of parts.entries()) {
				const duration = part.buffer.duration;
				const frames = async () => {
					for (let n=0;n/fps<duration;n++) {
						signal.throwIfAborted();
						const t = n/fps;
						drawWave(ctx,part,i,parts.length,t/duration);
						await video.add(offset+t,Math.min(1/fps,duration-t));
						progress((offset+t)/total);
					}
				};
				await Promise.all([sound.add(part.buffer),frames()]);
				offset+=duration;
			}
		} else {
			// One clock for both sources, even when their frame rates and in-points differ.
			const tracks = await Promise.all(items.map(async item=>{
				const input = new Input({source:new BlobSource(item.blob),formats:ALL_FORMATS});
				inputs.push(input);
				const track = await input.getPrimaryVideoTrack();
				if (!track || !await track.canDecode()) throw Error('当前浏览器无法解码视频');
				const first = await track.getFirstTimestamp();
				const duration = lengthOf(item,(await track.computeDuration())-first);
				const sink = new CanvasSink(track,{width:1080,height:608,fit:'contain',poolSize:2});
				return {sink,duration,start:first+item.start};
			}));
			const duration = Math.min(...tracks.map(t=>t.duration));
			const count = Math.ceil(duration*fps);
			const readers = tracks.map(({sink,start})=>sink.canvasesAtTimestamps(
				Array.from({length:count},(_,n)=>start+n/fps)));
			try {
				for(let n=0;n<count;n++) {
					signal.throwIfAborted();
					const rows = await Promise.all(readers.map(r=>r.next()));
					ctx.fillStyle = '#151515';
					ctx.fillRect(0,0,1080,1216);
					rows.forEach(({value},i)=>{
						if (!value) throw Error('无法提取视频帧');
						ctx.drawImage(value.canvas,0,i*608);
					});
					await video.add(n/fps,Math.min(1/fps,duration-n/fps));
					progress((n+1)/count);
				}
			} finally {
				await Promise.all(readers.map(r=>r.return()));
			}
		}
		await output.finalize();
		return new Blob([output.target.buffer!],{type:'video/mp4'});
	} finally {
		inputs.forEach(input=>input.dispose());
		if (output.state==='started') await output.cancel();
	}
}

export async function comparisonMedia(root: HTMLElement, format: string, signal: AbortSignal, progress: Progress) {
	const tracks = Array.from(root.querySelectorAll<HTMLMediaElement>('[data-lp-view=web] audio,[data-lp-view=web] video'));
	const items = await Promise.all(tracks.map(t=>readTrack(t,signal)));
	signal.throwIfAborted();
	if (format==='mp4') return movie(items,null,signal,progress);
	const parts = await extractAudio(items,signal);
	return format==='mp3' ? mp3(parts,signal,progress) : movie(items,parts,signal,progress);
}

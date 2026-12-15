import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';

const run = promisify(execFile);
const local = ['-protocol_whitelist','file','-format_whitelist',
  'image2,image2pipe,jpeg_pipe,png_pipe,webp_pipe,gif,mov,mp3,wav,ogg,flac,matroska,aac'];
const video = ['-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart'];
const input = file => [...local,'-i',file];
const encode = async (args, output, cwd) => {
  await run('ffmpeg',['-nostdin','-hide_banner','-v','error','-n',...args,output],{timeout:90000,cwd});
  if (!(await fs.stat(output)).size) throw new Error('Empty media export');
};
const probe = async file => JSON.parse((await run('ffprobe',
  ['-v','error',...local,'-show_entries','format=duration:stream=codec_type,width,height','-of','json',file])).stdout);

// Read relative, explicitly referenced local media only. Never send draft content over the network.
export async function prepareBlocks(blocks, request) {
  const root = await fs.realpath(path.dirname(request.input));
  const dir = await fs.mkdtemp(path.join(path.dirname(request.output),'lovpen-media-'));
  const manifest = [];
  const relative = file => path.basename(dir)+'/'+path.basename(file);
  const resolve = async src => {
    const builtin = /^https:\/\/pen\.lovstudio\.ai\/component-samples\/((?:dawn|dusk)\.(?:webp|mp4)|(?:pure|harmonics)\.mp3)$/.exec(src);
    if (builtin) return path.join(request.project_root,'packages/frontend/public/component-samples',builtin[1]);
    if (path.isAbsolute(src) || /^[a-z][a-z+.-]*:/i.test(src)) throw new Error('Expected a relative media path: '+src);
    const file = await fs.realpath(path.resolve(root,src));
    if (!file.startsWith(root+path.sep) || !(await fs.stat(file)).isFile() ||
        !/\.(?:png|jpe?g|webp|gif|mp[34]|m4[av]|wav|webm|mov|ogg|flac|aac)$/i.test(file)) {
      throw new Error('Use a media file inside the manuscript directory: '+src);
    }
    return file;
  };
  try {
    for (const [index,b] of blocks.entries()) {
      if (b.kind === 'prompt') continue;
      const dest = name => path.join(dir,`${index+1}-${name}`);
      const save = async (target,type,title,file) => {
        const digest = createHash('sha256');
        for await (const chunk of createReadStream(file)) digest.update(chunk);
        const sha256 = digest.digest('hex');
        manifest.push({block:index+1, kind:b.kind, target,type,title,file:relative(file),sha256});
      };
      const copy = async (src,name) => {
        const file = await resolve(src);
        const result = dest(name+path.extname(file));
        await fs.copyFile(file,result);
        return result;
      };
      if (b.kind === 'compare') {
        const [a,z] = await Promise.all([copy(b.before,'before'),copy(b.after,'after')]);
        b.before = relative(a);
        b.after = relative(z);
        const title = b.beforeLabel+' / '+b.afterLabel;
        if (request.format !== 'wechat') {
          const card = dest('card.png');
          // Pass labels as UTF-8 files, never interpolate the author's text into a filter graph.
          const labels = [dest('first.txt'),dest('last.txt')];
          await Promise.all(labels.map((file,i)=>fs.writeFile(file,i?b.afterLabel:b.beforeLabel)));
          const font = process.platform==='darwin' ? 'PingFang SC' : process.platform==='win32' ? 'Microsoft YaHei' : 'Noto Sans CJK SC';
          const panes = labels.map((file,i)=>
            `[${i}:v]scale=1000:576:force_original_aspect_ratio=decrease,setsar=1,format=rgb24,`+
            'pad=1080:720:(ow-iw)/2:116+(576-ih)/2:color=0xfbf7ef,'+
            `drawtext=font='${font}':textfile=${path.basename(file)}:expansion=none:fontsize=38:fontcolor=0x362a21:x=40:y=38[p${i}]`);
          await encode([...input(a),...input(z),'-filter_complex',panes.join(';')+';[p0][p1]vstack[out]',
            '-map','[out]','-frames:v','1'],card,dir);
          await Promise.all(labels.map(file=>fs.unlink(file)));
          b.card = relative(card);
          await save('xiaohongshu','image',title,card);
        }
        const gif = b.gif ? await copy(b.gif,'compare') : dest('compare.gif');
        if (!b.gif) {
          const frame = (await probe(a)).streams.find(s=>s.codec_type==='video');
          if (!frame?.width || !frame.height) throw new Error('Expected two still images');
          const height = Math.max(2,Math.min(1440,2*Math.round(360*frame.height/frame.width)));
          const dimensions = `loop=loop=31:size=1:start=0,setpts=N/(12*TB),fps=12,scale=720:${height}:force_original_aspect_ratio=decrease,pad=720:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv444p`;
          const blend = b.mode === 'slider' ? 'wipeleft' : 'fade';
          await encode([...input(a),...input(z),'-filter_complex',
            `[0:v]${dimensions}[a];[1:v]${dimensions}[b];[a][b]xfade=transition=${blend}:duration=1:offset=1,split[x][y];[y]palettegen[p];[x][p]paletteuse=dither=bayer:diff_mode=rectangle[out]`,
            '-map','[out]','-loop','0'],gif);
        }
        b.gif = relative(gif);
        await save('wechat','image',title,gif);
        continue;
      }

      const clips = [];
      for (const [i,c] of b.items.entries()) {
        const file = await resolve(c.src);
        const info = await probe(file);
        const duration = Number(info.format.duration);
        const start = c.start ?? 0;
        const end = c.end ?? duration;
        if (!(end > start && end <= duration+.04) ||
            !info.streams.some(s=>s.codec_type===(b.audio?'audio':'video'))) {
          throw new Error(`Check duration and media type for ${c.title} (${duration}s)`);
        }
        const clip = dest(`${i+1}.${b.audio?'mp3':'mp4'}`);
        const format = b.audio ? ['-map','0:a:0','-c:a','libmp3lame','-b:a','192k']
          : ['-map','0:v:0','-map','0:a:0?','-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2',...video,'-c:a','aac'];
        await encode(['-ss',String(start),...input(file),'-t',String(end-start),...format],clip);
        clips.push(clip);
        c.src = relative(clip);
        delete c.start;
        delete c.end;
        if (b.audio) {
          const wave = dest(`wave-${i}.png`);
          await encode([...input(clip),'-filter_complex','aformat=channel_layouts=mono,showwavespic=s=1000x90:colors=0x92472e:scale=sqrt','-frames:v','1'],wave);
          c.wave = relative(wave);
        }
        if (c.poster) c.poster = relative(await copy(c.poster,'poster-'+i));
        else if (!b.audio) {
          const poster = dest(`frame-${i}.jpg`);
          await encode(['-ss',String((end-start)/2),...input(clip),'-frames:v','1','-q:v','2'],poster);
          c.poster = relative(poster);
        }
        if (b.kind === 'media-clip') await save('wechat',b.audio?'audio':'video',c.title,clip);
      }
      if (b.kind === 'media-clip' && !b.audio) {
        await save('xiaohongshu','video',b.items[0].title,clips[0]);
        continue;
      }
      const title = b.items.map(c=>c.title).join(' / ');
      const audio = clips.map((_,i)=>`[${i}:a]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS[a${i}]`);
      const labels = clips.map((_,i)=>`[a${i}]`).join('');
      const concat = audio.join(';')+`;${labels}concat=n=${clips.length}:v=0:a=1`;
      if (b.kind === 'audio-compare') {
        const combined = dest('combined.mp3');
        await encode([...clips.flatMap(input),'-filter_complex',concat+'[out]',
          '-map','[out]','-c:a','libmp3lame','-b:a','192k'],combined);
        b.combinedAudio = relative(combined);
        await save('wechat','audio',title,combined);
      }
      const montage = b.montage ? await copy(b.montage,'montage') : dest('montage.mp4');
      if (!b.montage && b.kind === 'video-compare') {
        const fit = 'fps=30,scale=1080:608:force_original_aspect_ratio=decrease,pad=1080:608:(ow-iw)/2:(oh-ih)/2,setsar=1';
        await encode([...clips.flatMap(input),'-filter_complex',
          `[0:v]${fit}[a];[1:v]${fit}[b];[a][b]vstack=shortest=1[out]`,'-map','[out]','-an',...video],montage);
      } else if (!b.montage) {
        const graph = concat+',asplit[sound][waves];'+
          '[waves]showwaves=s=1080x720:mode=line:colors=0xc39260:r=25,format=yuv420p[out]';
        await encode([...clips.flatMap(input),'-filter_complex',graph,'-map','[out]','-map','[sound]',...video,'-c:a','aac'],montage);
      }
      b.montage = relative(montage);
      if (b.kind === 'video-compare') await save('wechat','video',title,montage);
      await save('xiaohongshu','video',title,montage);
    }
    const file = path.join(dir,'media.json');
    await fs.writeFile(file,JSON.stringify({version:1,assets:manifest},null,2)+'\n');
    return {manifest:file,assets:manifest};
  } catch (error) {
    await fs.rm(dir,{recursive:true,force:true});
    throw error;
  }
}

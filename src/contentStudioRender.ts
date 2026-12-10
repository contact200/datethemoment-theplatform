export type Source = { file: File; kind: 'video' | 'image'; duration: number; width: number; height: number; score: number; start: number }
export type Brief = { title: string; goal: string; pace: string; format: string; seconds: number; audio: string; framing: string; destination: string; titles: boolean; quality: string; caption: string }
export const editorialReel = "Editorial matchday reel"
export const editorialReelSeconds = 8.4

export type Shot = { source: Source; start: number; seconds: number; editorial?: { direction: 1 | -1; revealSeconds: number } }
export const dimensions = (format: string, quality='1080p') => { const short=quality==='720p'?720:1080; const long=Math.round(short*16/9); return format==='16:9'?[long,short]:format==='1:1'?[short,short]:format==='4:5'?[short,Math.round(short*5/4)]:[short,long] }
function check(signal: AbortSignal) { if (signal.aborted) throw new DOMException('Cancelled','AbortError') }
function event(target: EventTarget, name: string, signal: AbortSignal, timeout=15000): Promise<void> {
  return new Promise((resolve,reject) => {
    if (signal.aborted) { reject(new DOMException('Cancelled','AbortError')); return }
    const finish = (error?: unknown) => {
      clearTimeout(timer); target.removeEventListener(name, ok); target.removeEventListener('error', bad); signal.removeEventListener('abort', abort)
      if (error) reject(error); else resolve()
    }
    const ok = () => finish()
    const bad = () => finish(Error('Media could not be decoded'))
    const abort = () => finish(new DOMException('Cancelled','AbortError'))
    const timer = window.setTimeout(() => finish(Error('Media took too long to decode')), timeout)
    target.addEventListener(name,ok,{once:true}); target.addEventListener('error',bad,{once:true}); signal.addEventListener('abort',abort,{once:true})
  })
}
async function openVideo(url: string, signal: AbortSignal) {
  const v = document.createElement('video')
  v.preload='auto'; v.muted=true; v.playsInline=true
  v.setAttribute('muted',''); v.setAttribute('playsinline','')
  const ready = event(v,'loadeddata',signal)
  v.src=url
  try { await ready; return v } catch(e) { v.removeAttribute('src');v.load();throw e }
}
async function openImage(url: string, signal: AbortSignal) {
  const img = new Image()
  const ready = event(img,'load',signal)
  img.src=url
  await ready
  return img
}
async function seek(v: HTMLVideoElement, time: number, signal: AbortSignal) {
  check(signal)
  if (Math.abs(v.currentTime-time)<0.025) return
  const ready = event(v,'seeked',signal)
  v.currentTime=time
  await ready
}
async function playMedia(el: HTMLMediaElement) {
  // Safari (esp. iPad) rejects play() with NotAllowedError once the click's user
  // activation has expired — which it always has by render time, after the
  // loadeddata/seeked awaits. Muted + playsInline playback is gesture-exempt, so
  // retry muted on NotAllowedError; if playback still can't start, continue with
  // the element paused at its seek frame rather than aborting the whole render.
  try { await el.play() } catch(e) {
    if (e instanceof DOMException && e.name==='NotAllowedError') {
      el.muted=true; el.setAttribute('muted','')
      if (el instanceof HTMLVideoElement) { el.playsInline=true; el.setAttribute('playsinline','') }
      await el.play().catch(()=>{})
    } else throw e
  }
}
export type InspectProgress = { stage: 'reading' | 'analyzing'; framesDone: number; framesTotal: number }
export async function inspect(file: File, signal: AbortSignal, onProgress?: (p: InspectProgress) => void): Promise<Source> {
  const url = URL.createObjectURL(file)
  let video: HTMLVideoElement | undefined
  try {
    check(signal)
    if (file.type.startsWith('image/')) {
      onProgress?.({stage:'reading',framesDone:0,framesTotal:0})
      const img=await openImage(url,signal)
      return {file,kind:'image',duration:4,width:img.naturalWidth,height:img.naturalHeight,score:0.65,start:0}
    }
    if (!file.type.startsWith('video/')) throw Error('Unsupported media: '+file.name)
    onProgress?.({stage:'reading',framesDone:0,framesTotal:4})
    video=await openVideo(url,signal)
    const duration=video.duration
    if (!Number.isFinite(duration)||duration<=0||!video.videoWidth) throw Error('Invalid video duration or dimensions')
    const canvas=document.createElement('canvas');canvas.width=48;canvas.height=27
    const ctx=canvas.getContext('2d',{willReadFrequently:true})!
    let best=-1, start=0, prev: Uint8ClampedArray|undefined
    const fractions=[0.08,0.3,0.55,0.8]
    for (const [fi,fraction] of fractions.entries()) {
      await seek(video,Math.min(duration* fraction,Math.max(0,duration-0.1)),signal)
      ctx.drawImage(video,0,0,48,27)
      const data=ctx.getImageData(0,0,48,27).data
      let luma=0, change=0, detail=0
      for(let i=0;i<data.length;i+=4) {
        const lum=(data[i]+data[i+1]+data[i+2])/3
        luma+=lum
        if(prev) change+=Math.abs(data[i]-prev[i])
        if(i>=4) detail+=Math.abs(data[i]-data[i-4])
      }
      const n=data.length/4
      const exposure=1-Math.abs(luma/n-125)/125
      const score=0.55*exposure+0.25*Math.min(1,detail/n/45)+0.2*Math.min(1,change/n/45)
      if(score>best){best=score;start=Math.max(0,video.currentTime-0.8)}
      prev=data
      onProgress?.({stage:'analyzing',framesDone:fi+1,framesTotal:fractions.length})
    }
    return {file,kind:'video',duration,width:video.videoWidth,height:video.videoHeight,score:best,start}
  } finally { if(video){video.pause();video.removeAttribute('src');video.load()} URL.revokeObjectURL(url) }
}
export function plan(sources: Source[], brief: Brief, variant=0): Shot[] {
  if (brief.goal === editorialReel) {
    if (!sources.length) return []
    let seed = variant >>> 0
    const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }
    const opener = variant % sources.length
    const remaining = sources.filter((_, index) => index !== opener)
    for (let i = remaining.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); const shot = remaining[i]; remaining[i] = remaining[j]; remaining[j] = shot }
    const selected = [sources[opener], ...remaining.slice(0, 7)]
    const weights = selected.map((_, index) => { const beat = 0.82 + next() * 0.36; return index === selected.length - 1 ? beat + 0.48 : beat })
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
    return selected.map<Shot>((source, index) => {
      const target = editorialReelSeconds * weights[index] / totalWeight
      const seconds = source.kind === "image" ? target : Math.min(target, source.duration)
      const start = source.kind === "image" ? 0 : Math.max(0, Math.min(source.start, source.duration - seconds))
      const direction = (variant + index) % 2 === 0 ? 1 : -1
      return { source, start, seconds, editorial: { direction, revealSeconds: 0.12 + next() * 0.14 } }
    })
  }
  const chronological=brief.goal==='Story / recap'||brief.goal==='Talking to camera'
  const ordered=chronological?[...sources]:[...sources].sort((a,b)=>b.score-a.score)
  const offset=chronological?0:variant%Math.max(1,ordered.length)
  const rotated=ordered.slice(offset).concat(ordered.slice(0,offset))
  const shots: Shot[]=[]
  let left=brief.seconds
  const target=brief.goal==='Talking to camera'?brief.seconds:brief.pace==='Fast / energetic'?2.5:brief.pace==='Slow / cinematic'?5:3.5
  for(const source of rotated) {
    if(left<0.25) break
    const seconds=Math.min(left,target,source.duration)
    const start=chronological||source.kind==='image'?0:Math.max(0,Math.min(source.start+variant*0.6,source.duration-seconds))
    if(seconds>=0.25){shots.push({source,start,seconds});left-=seconds}
  }
  // Use remaining unseen footage before returning a shorter edit; never loop source footage.
  if(left>=0.25) for(const shot of shots.slice()) {
    const remaining=shot.source.duration-shot.start-shot.seconds
    if(shot.source.kind==='video'&&remaining>=0.25&&left>=0.25){
      const extra=Math.min(remaining,left)
      shot.seconds+=extra;left-=extra
    }
  }
  return shots
}
// Zero-form brief: the studio asks the user nothing. Every setting the
// local planner/renderer needs is derived from the dropped media itself,
// using the metadata inspect() already reads (width, height, duration):
// - format follows the primary clip's orientation — vertical footage is
//   a reel (9:16), landscape is 16:9, square stays 1:1;
// - length is the footage's own total duration, so long footage stays
//   long-form instead of being squeezed into a fixed slot;
// - title comes from the primary clip's filename;
// - everything else is a fixed, quiet default (original sound, balanced
//   pace, full frame kept, 1080p, no title overlay).
export function deriveBrief(sources: Source[]): Brief {
  const fallback: Brief = { title: 'Untitled', goal: 'Highlights / hype', pace: 'Balanced', format: '16:9', seconds: 30, audio: 'Original sound', framing: 'Keep entire frame', destination: 'instagram', titles: false, quality: '1080p', caption: '' }
  if (!sources.length) return fallback
  const primary = sources.find(s => s.kind === 'video') || sources[0]
  const format = primary.height > primary.width ? '9:16' : primary.width > primary.height ? '16:9' : '1:1'
  const total = sources.reduce((sum, s) => sum + s.duration, 0)
  const seconds = Math.max(5, Math.round(total))
  const title = primary.file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Untitled'
  return { ...fallback, format, seconds, title }
}
export function renderSupport() {
  return typeof MediaRecorder!=='undefined' && typeof HTMLCanvasElement.prototype.captureStream==='function' && typeof AudioContext!=='undefined'
}
export function editorialMime() {
  // Bare 'video/mp4' lets Chrome pick VP9-in-MP4; pin H.264 explicitly.
  return ['video/mp4;codecs=avc1.640028,mp4a.40.2','video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4;codecs=avc1.640028','video/mp4;codecs=avc1'].find(x=>MediaRecorder.isTypeSupported(x)) || ''
}
export function renderMime() {
  return ['video/mp4','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(x=>MediaRecorder.isTypeSupported(x)) || ''
}
function draw(ctx: CanvasRenderingContext2D, media: HTMLVideoElement|HTMLImageElement, shot: Shot, brief: Brief, time: number, total: number) {
  const {width:w,height:h}=ctx.canvas
  const sw=shot.source.width,sh=shot.source.height
  ctx.fillStyle='#17233b';ctx.fillRect(0,0,w,h)
  const scale=(brief.framing==='Fill frame'?Math.max:Math.min)(w/sw,h/sh)
  const zoom=shot.source.kind==='image'&&brief.framing==='Fill frame'?1+Math.min(0.045,time*0.008):1
  const dw=sw*scale*zoom,dh=sh*scale*zoom
  ctx.drawImage(media,(w-dw)/2,(h-dh)/2,dw,dh)
  if(brief.titles&&brief.title&&total<2.8){
    const text=brief.title.trim().slice(0,70)
    const g=ctx.createLinearGradient(0,h*0.58,0,h);g.addColorStop(0,'transparent');g.addColorStop(1,'rgba(10,20,38,.86)')
    ctx.fillStyle=g;ctx.fillRect(0,h*0.58,w,h*0.42)
    ctx.fillStyle='white';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='italic 700 '+Math.round(Math.min(w*0.06,h*0.075))+'px Figtree, Arial, sans-serif'
    const words=text.split(/\s+/);const lines:string[]=[];let line=''
    for(const word of words){const next=line?line+' '+word:word;if(line&&ctx.measureText(next).width>w*.82){lines.push(line);line=word}else line=next}
    if(line)lines.push(line)
    const shown=lines.slice(0,3);const gap=Math.min(w*.074,h*.09);shown.forEach((l,i)=>ctx.fillText(l,w/2,h*.82+(i-(shown.length-1)/2)*gap,w*.84))
  }
}
function drawEditorial(ctx: CanvasRenderingContext2D, media: HTMLVideoElement | HTMLImageElement, shot: Shot, brief: Brief, elapsed: number, index: number) {
  const { width, height } = ctx.canvas
  const reveal = Math.min(1, elapsed / Math.min(shot.editorial?.revealSeconds ?? 0.2, shot.seconds * 0.35))
  const direction = shot.editorial?.direction ?? 1
  const slide = (1 - reveal) ** 3 * width
  const photoTop = height * 0.32
  const photoHeight = height * 0.56
  ctx.fillStyle = "#eef0eb"; ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = "#dfe3dc"; ctx.fillRect(width * 0.5, 0, 1, height)
  ctx.save(); ctx.beginPath(); ctx.rect(direction === 1 ? slide : 0, photoTop, width - slide, photoHeight); ctx.clip()
  const { width: sourceWidth, height: sourceHeight } = shot.source
  const fit = brief.framing === "Fill frame" ? Math.max : Math.min
  const scale = fit(width / sourceWidth, photoHeight / sourceHeight)
  const photoWidth = sourceWidth * scale
  const scaledHeight = sourceHeight * scale
  ctx.drawImage(media, (width - photoWidth) / 2 + direction * slide * 0.35, photoTop + (photoHeight - scaledHeight) / 2, photoWidth, scaledHeight)
  ctx.restore()
  ctx.fillStyle = "#111715"; ctx.textAlign = "left"; ctx.textBaseline = "middle"
  ctx.font = "400 " + Math.round(width * 0.29) + "px Arial, sans-serif"
  ctx.fillText(String(index + 1).padStart(2, "0"), width * 0.06, height * 0.18)
  ctx.lineWidth = Math.max(1, width / 720); ctx.strokeStyle = ctx.fillStyle
  for (const [i, x] of [0.72, 0.83].entries()) { ctx.beginPath(); ctx.roundRect(width * x, height * 0.196, width * 0.085, height * 0.022, height * 0.011); if (i === 0) ctx.stroke(); else ctx.fill() }
  if (brief.titles && brief.title.trim()) { ctx.font = "600 " + Math.round(width * 0.034) + "px Arial, sans-serif"; ctx.fillText(brief.title.trim().slice(0, 70).toUpperCase(), width * 0.06, height * 0.27, width * 0.88) }
}
export async function render(shots: Shot[],brief: Brief,narration: File|undefined,audio: AudioContext,signal: AbortSignal,onProgress:(n:number)=>void):Promise<{blob:Blob;duration:number}> {
  check(signal)
  if(!shots.length) throw Error('No usable shots')
  const [w,h]=dimensions(brief.format,brief.quality)
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
  const ctx=canvas.getContext('2d')!
  const stream=canvas.captureStream(30)
  const dest=audio.createMediaStreamDestination()
  const compressor=audio.createDynamicsCompressor();compressor.threshold.value=-16;compressor.knee.value=20;compressor.ratio.value=3;compressor.connect(dest)
  if(brief.audio!=='Silent') dest.stream.getAudioTracks().forEach(t=>stream.addTrack(t))
  const urls:string[]=[]
  const elements:HTMLMediaElement[]=[]
  const nodes:MediaElementAudioSourceNode[]=[]
  let recorder:MediaRecorder|undefined
  const chunks:Blob[]=[]
  let stopped:Promise<Blob>|undefined
  const total=shots.reduce((sum,s)=>sum+s.seconds,0)
  let done=0
  let voice:HTMLAudioElement|undefined
  try {
    if(brief.audio==='Voiceover'&&narration) {
      const url=URL.createObjectURL(narration);urls.push(url)
      voice=new Audio();elements.push(voice)
      const ready=event(voice,'canplay',signal);voice.src=url;await ready
      const n=audio.createMediaElementSource(voice);nodes.push(n);n.connect(compressor)
    }
    for (const [index, shot] of shots.entries()) {
      check(signal)
      const url=URL.createObjectURL(shot.source.file);urls.push(url)
      const media=shot.source.kind==='video'?await openVideo(url,signal):await openImage(url,signal)
      if(media instanceof HTMLVideoElement) {
        elements.push(media)
        await seek(media,shot.start,signal)
        const n=audio.createMediaElementSource(media);nodes.push(n)
        if(brief.audio==='Original sound') n.connect(compressor)
      }
      if (brief.goal === editorialReel) drawEditorial(ctx, media, shot, brief, 0, index); else draw(ctx,media,shot,brief,0,done)
      if(!recorder){
        const mime=brief.goal===editorialReel?editorialMime():renderMime()
      if(brief.goal===editorialReel&&!mime)throw Error('H.264 MP4 encoding is not available in this browser')
        recorder=new MediaRecorder(stream,{...(mime?{mimeType:mime}:{}),videoBitsPerSecond:brief.quality==='720p'?6000000:12000000,audioBitsPerSecond:128000})
        const rec=recorder
      if(brief.goal===editorialReel&&!/avc1|h264/i.test(rec.mimeType))throw Error('H.264 MP4 encoding is not available in this browser')
        stopped=new Promise((resolve,reject)=>{
          rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
          rec.onstop=()=>resolve(new Blob(chunks,{type:rec.mimeType||mime||'video/webm'}))
          rec.onerror=()=>reject(Error('Video encoding failed'))
        })
        void stopped.catch(()=>{})
        rec.start(250)
        if(voice) await playMedia(voice)
      }
      if(recorder.state==='paused'){recorder.resume();if(voice&&!voice.ended)await playMedia(voice)}
      if(media instanceof HTMLVideoElement) await playMedia(media)
      const start=performance.now()
      await new Promise<void>((resolve,reject)=>{
        let raf=0
        const finish=(e?:unknown)=>{cancelAnimationFrame(raf);signal.removeEventListener('abort',abort);if(e)reject(e);else resolve()}
        const abort=()=>finish(new DOMException('Cancelled','AbortError'))
        const tick=(now:number)=>{
          try {
            check(signal)
            const elapsed=(now-start)/1000
            if (brief.goal === editorialReel) drawEditorial(ctx, media, shot, brief, elapsed, index); else draw(ctx,media,shot,brief,elapsed,done+elapsed)
            onProgress(Math.min(99,Math.round((done+elapsed)/total*100)))
            if(elapsed>=shot.seconds)finish();else raf=requestAnimationFrame(tick)
          }catch(e){finish(e)}
        }
        signal.addEventListener('abort',abort,{once:true});raf=requestAnimationFrame(tick)
      })
      if(media instanceof HTMLVideoElement)media.pause()
      done+=shot.seconds
      if(done<total-0.001){recorder.pause();voice?.pause()}
    }
    recorder!.stop()
    const blob=await stopped!
    if(!blob.size)throw Error('Encoder produced an empty file')
    onProgress(100)
    return {blob,duration:total}
  } finally {
    if(recorder&&recorder.state!=='inactive')recorder.stop()
    elements.forEach(e=>{e.pause();e.removeAttribute('src');e.load()})
    nodes.forEach(n=>n.disconnect());compressor.disconnect()
    stream.getTracks().forEach(t=>t.stop());dest.stream.getTracks().forEach(t=>t.stop());urls.forEach(URL.revokeObjectURL)
  }
}

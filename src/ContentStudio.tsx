import { useEffect, useRef, useState } from 'react'
import { CalendarDays, Download, Film, Plus, Sparkles, UploadCloud } from 'lucide-react'
import { deriveBrief, editorialMime, editorialReel, editorialReelSeconds, inspect, plan, render, renderSupport } from './contentStudioRender'
import type { Source } from './contentStudioRender'
import { removeStudioDraft, saveStudioDraft, useStudioDrafts } from './contentStudioStore'
import type { StudioDraft } from './contentStudioStore'
import { sendToEngine } from './lib/engine'
import { GoogleDriveFootagePicker } from './GoogleDriveFootagePicker'
import type { DriveFootageItem } from './lib/driveFootage'
import ArchivePanel from './ArchivePanel'
import './ContentStudio.css'

type FileStage='selected'|'reading'|'analyzing'|'ready'|'uploading'|'uploaded'|'sent'|'error'
type FileStatus={stage:FileStage;frames:number;framesTotal:number;error?:string}
const fileKey=(f:File)=>f.name+'|'+f.size+'|'+f.lastModified
function statusText(st:FileStatus) {
  switch(st.stage){
    case 'selected': return 'Waiting to inspect…'
    case 'reading': return 'Reading file…'
    case 'analyzing': return 'Analyzing frames · '+st.frames+' of '+st.framesTotal
    case 'ready': return 'Ready'
    case 'uploading': return 'Uploading…'
    case 'uploaded': return 'Uploaded'
    case 'sent': return 'Sent to engine'
    case 'error': return 'Could not read · '+(st.error||'unknown error')
  }
}
function localDate(offset=0) {
  const d=new Date();d.setDate(d.getDate()+offset)
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')
}
function dateAfter(date:string,offset:number) {
  const d=new Date(date+'T12:00:00');d.setDate(d.getDate()+offset)
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')
}
function DraftCard({draft,onError}:{draft:StudioDraft;onError:(s:string)=>void}) {
  const [url,setUrl]=useState('')
  useEffect(()=>{const u=URL.createObjectURL(draft.media);setUrl(u);return()=>URL.revokeObjectURL(u)},[draft.media])
  const ext=draft.mime.includes('mp4')?'mp4':'webm'
  return <article className="cs-draft"><div className="cs-video">{url&&<video src={url} controls playsInline preload="metadata"/>}</div><div className="cs-draft-info"><small>{draft.destination}</small><h3>{draft.title}</h3>{draft.caption&&<p>{draft.caption}</p>}<p>{draft.format} · {Math.round(draft.duration)}s · {(draft.media.size/1048576).toFixed(1)} MB</p><label>Date<input type="date" value={draft.date} onChange={e=>{if(e.target.value)void saveStudioDraft({...draft,date:e.target.value}).catch(x=>onError(String(x)))}}/></label><div className="cs-actions"><a className="cs-button" href={url||undefined} download={draft.title.replace(/[^a-z0-9_-]+/gi,'-')+'.'+ext}><Download size={16}/> Download</a>{draft.caption&&<button className="cs-link" onClick={()=>void navigator.clipboard.writeText(draft.caption||'').catch(e=>onError(String(e)))}>Copy caption</button>}<button className="cs-link" onClick={()=>{if(window.confirm('Remove this rendered draft from this device and calendar?'))void removeStudioDraft(draft.scope,draft.id).catch(e=>onError(String(e)))}}>Remove</button></div></div></article>
}
export default function ContentStudio({scope,onCalendar}:{scope:string;name:string;onCalendar:()=>void}) {
  const {drafts,error:storageError}=useStudioDrafts(scope)
  const [files,setFiles]=useState<File[]>([])
  const [driveItems,setDriveItems]=useState<DriveFootageItem[]>([])
  const [fileStatus,setFileStatus]=useState<Record<string,FileStatus>>({})
  const [sources,setSources]=useState<Source[]>([])
  // Zero-form: no brief form. Settings are derived from the footage itself.
  const [preset,setPreset]=useState("auto")
  const [editorialVariation,setEditorialVariation]=useState(()=>crypto.getRandomValues(new Uint32Array(1))[0])
  const isEditorial=preset==="editorial"
  const derived=deriveBrief(sources)
  const brief=isEditorial?{...derived,title:derived.title||"Matchday",goal:editorialReel,format:"9:16",seconds:editorialReelSeconds,quality:"1080p",audio:"Silent",framing:"Fill frame",titles:true}:derived
  const [step,setStep]=useState(0)
  const [didChooseReview,setDidChooseReview]=useState(false)
  const [count,setCount]=useState(1)
  const [date,setDate]=useState(localDate)
  const [interval,setIntervalDays]=useState(1)
  const [state,setState]=useState<'idle'|'analyzing'|'rendering'>('idle')
  const [sending,setSending]=useState(false)
  const [progress,setProgress]=useState(0)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [skipped,setSkipped]=useState<string[]>([])
  const abort=useRef<AbortController|null>(null)
  const analyzingRef=useRef<Promise<Source[]>|null>(null)
  const filesRef=useRef<HTMLDivElement|null>(null)
  const busy=state!=='idle'||sending
  const support=renderSupport()
  const canExport=support&&(!isEditorial||editorialMime()!=="")
  const firstVariation=isEditorial?editorialVariation:0
  const shots=plan(sources,brief,firstVariation)
  const duration=shots.reduce((sum,s)=>sum+s.seconds,0)
  useEffect(()=>()=>abort.current?.abort(),[])
  useEffect(()=>{if(drafts.length&&!files.length&&!didChooseReview){setStep(2);setDidChooseReview(true)}},[drafts.length,files.length,didChooseReview])
  useEffect(()=>{if(files.length)filesRef.current?.scrollIntoView({behavior:'smooth',block:'nearest'})},[files.length])
  function add(list:File[]) {
    const allowed=list.filter(f=>f.type.startsWith('video/')||f.type.startsWith('image/'))
    const merged=[...files,...allowed.filter(f=>!files.some(o=>fileKey(o)===fileKey(f)))]
    setFiles(merged)
    setFileStatus(Object.fromEntries(merged.map(f=>[fileKey(f),{stage:'selected' as FileStage,frames:0,framesTotal:0}])))
    setSources([]);setSkipped([]);setStep(0)
    setError(allowed.length===list.length?'':'Only video and image files.')
    if(state==='idle'&&merged.length)void analyze(merged)
  }
  function analyze(target:File[]=files,advance=true):Promise<Source[]> {
    if(analyzingRef.current)return analyzingRef.current
    const run=analyzeInner(target,advance);analyzingRef.current=run
    return run.finally(()=>{if(analyzingRef.current===run)analyzingRef.current=null})
  }
  async function analyzeInner(target:File[]=files,advance=true) {
    const ctl=new AbortController();abort.current=ctl;setState('analyzing');setError('');setProgress(0);setSkipped([])
    const good:Source[]=[];const bad:string[]=[]
    try{
      for(const [i,file] of target.entries()){
        if(ctl.signal.aborted)break
        const key=fileKey(file)
        setMessage('Inspecting '+file.name)
        setFileStatus(s=>({...s,[key]:{stage:'reading',frames:0,framesTotal:0}}))
        try{
          good.push(await inspect(file,ctl.signal,p=>setFileStatus(s=>({...s,[key]:{stage:p.stage,frames:p.framesDone,framesTotal:p.framesTotal}}))))
          setFileStatus(s=>({...s,[key]:{stage:'ready',frames:s[key]?.framesTotal||0,framesTotal:s[key]?.framesTotal||0}}))
        }catch(e){
          if(ctl.signal.aborted){setFileStatus(s=>({...s,[key]:{stage:'selected',frames:0,framesTotal:0}}))}
          else{bad.push(file.name+': '+String(e));setFileStatus(s=>({...s,[key]:{stage:'error',frames:0,framesTotal:0,error:e instanceof Error?e.message:String(e)}}))}
        }
        setProgress(Math.round((i+1)/target.length*100))
      }
      if(ctl.signal.aborted)return []
      setSources(good);setSkipped(bad)
      if(good.length){if(advance)setStep(1)}else if(advance)setError('No readable footage. Try standard MP4, JPEG or PNG files.')
      setMessage(good.length+' readable sources · '+bad.length+' skipped')
      return good
    }finally{setState('idle');abort.current=null}
  }
  async function createInCloud() {
    if(!files.length&&!driveItems.length){setError('Add at least one photo or video, or choose footage from Google Drive.');return}
    if(preset==='editorial'&&driveItems.length){setError('Editorial Matchday renders locally from uploaded files. Choose Auto to create from Google Drive footage, or remove the Drive files.');return}
    // One click: inspect local uploads first (awaiting any inspection already running);
    // Drive files are inspected in the backend and are never downloaded here.
    if(files.length&&!sources.length){const inspected=await analyze(files,false);if(!inspected.length&&!driveItems.length){setError('No readable footage. Try standard MP4, JPEG or PNG files.');return}}
    else if(analyzingRef.current)await analyzingRef.current
    setSending(true);setError('');setProgress(0);setStep(0)
    setMessage('Uploading media…')
    let uploaded=0
    try{
      await sendToEngine({scope,files,driveItems,onFile:(file,stage,err)=>{
        const key=fileKey(file)
        if(stage==='uploading')setFileStatus(s=>({...s,[key]:{stage:'uploading',frames:0,framesTotal:0}}))
        if(stage==='uploaded')setFileStatus(s=>({...s,[key]:{stage:'uploaded',frames:0,framesTotal:0}}))
        if(stage==='sent'){uploaded++;setProgress(Math.round(uploaded/Math.max(files.length,1)*100));setFileStatus(s=>({...s,[key]:{stage:'sent',frames:0,framesTotal:0}}))}
        if(stage==='error')setFileStatus(s=>({...s,[key]:{stage:'error',frames:0,framesTotal:0,error:err}}))
      }})
      setMessage('Sent — the engine is planning your batch from everything you dropped. Finished videos come back for review.')
    }catch(e){
      setError(String(e instanceof Error?e.message:e))
      setFileStatus(s=>{const n={...s};for(const k of Object.keys(n))if(n[k].stage==='uploading')n[k]={stage:'ready',frames:0,framesTotal:0};return n})
    }finally{setSending(false)}
  }
  async function generate() {
    if(!canExport||!shots.length||!date)return
    const ctl=new AbortController();abort.current=ctl;setState('rendering');setError('');setProgress(0)
    let audio:AudioContext|undefined
    let saved=0
    try{
      audio=new AudioContext();await audio.resume().catch(()=>{})
      for(let i=0;i<count;i++){
        if(ctl.signal.aborted)break
        const edit=plan(sources,brief,firstVariation+i)
        setMessage('Rendering edition '+(i+1)+' of '+count+' — keep this tab open')
        const result=await render(edit,brief,undefined,audio,ctl.signal,p=>setProgress(Math.round((i*100+p)/count)))
        if(ctl.signal.aborted)break
        await saveStudioDraft({scope,id:crypto.randomUUID(),title:brief.title.trim()+(count>1?' · '+(i+1):''),date:dateAfter(date,i*interval),caption:brief.caption.trim()||brief.title.trim(),destination:brief.destination,format:brief.format,duration:result.duration,mime:result.blob.type,media:result.blob,created:Date.now()})
        saved++
      }
      setMessage(saved+' rendered draft'+(saved===1?'':'s')+' added to your calendar on this device.')
      if(saved){if(isEditorial)setEditorialVariation(c=>c+count);setStep(2)}
    }catch(e){if(!ctl.signal.aborted)setError(String(e)+' · '+saved+' draft(s) saved.')}
    finally{if(audio)await audio.close().catch(()=>{});setState('idle');abort.current=null}
  }
  const presetPicker=<fieldset className="cs-question" disabled={busy}><legend>Preset</legend><div className="cs-options"><button type="button" className={preset==="auto"?"selected":""} aria-pressed={preset==="auto"} onClick={()=>setPreset("auto")}>Auto</button><button type="button" className={isEditorial?"selected":""} aria-pressed={isEditorial} onClick={()=>setPreset("editorial")}>Editorial matchday reel</button></div>{isEditorial&&<p className="cs-note">8.4s · vertical 1080 × 1920 MP4 · up to eight shots. Each edition varies shot order, timing and reveals; drafts land in Review &amp; calendar.</p>}</fieldset>
  return <div className="cs">
    <header className="cs-hero"><h1>Video Studio</h1><button className="cs-button cs-light" onClick={onCalendar} disabled={busy}><CalendarDays size={18}/> Open calendar</button></header>
    <nav className="cs-steps" aria-label="Studio steps">{['Upload','Plan','Review','Archive'].map((s,i)=><button key={s} disabled={busy||(i>0&&i<2&&!sources.length)||(i===2&&!drafts.length)} aria-current={step===i?'step':undefined} className={step===i?'current':''} onClick={()=>setStep(i)}>{s}</button>)}</nav>
    {(error||storageError)&&<div className="cs-error" role="alert">{error||storageError}</div>}
    {message&&<div className="cs-status" role="status">{message}{busy&&<><progress max={100} value={progress}/><button className="cs-link" onClick={()=>abort.current?.abort()}>Cancel</button></>}</div>}
    <div className="cs-main">
      {step===3?<ArchivePanel scope={scope}/>:<section className="cs-panel">
        {step===0&&<>{presetPicker}<div className="cs-heading"><h2>Drop in your footage</h2><UploadCloud size={24}/></div>
        <label className="cs-drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!busy)add(Array.from(e.dataTransfer.files))}}><UploadCloud size={34}/><strong>Drag and drop videos or photos</strong><small>or browse</small><input type="file" multiple accept="video/*,image/*" disabled={busy} onChange={e=>{add(Array.from(e.target.files||[]));e.currentTarget.value=''}}/><span className="cs-button">Choose files <Plus size={16}/></span></label>
        <div className="cs-drive"><GoogleDriveFootagePicker disabled={busy} onError={setError} onSelect={(items,skipped)=>{setDriveItems(old=>{const merged=[...old];for(const it of items)if(!merged.some(x=>x.id===it.id))merged.push(it);return merged});if(skipped.length)setError('Skipped: '+skipped.join('; '));else setError('');if(items.length)setMessage(items.length+' Drive file'+(items.length===1?'':'s')+' selected — no upload needed. Create video inspects Drive footage in the cloud.')}}/><p className="cs-note">Choose from the shared ALL CONTENT to USE folder — the cloud renderer can only pull Drive files shared with it, and anything else fails with a clear error rather than being silently skipped. Standalone audio is not accepted; audio comes from inside videos.</p>{driveItems.length>0&&<div className="cs-files">{driveItems.map(d=><div key={d.id}><Film size={17}/><span>{d.name}<small>Google Drive · {d.kind}{d.size_bytes?' · '+(d.size_bytes/1048576).toFixed(1)+' MB':''}</small></span><button disabled={busy} className="cs-link" onClick={()=>setDriveItems(old=>old.filter(x=>x.id!==d.id))}>Remove</button></div>)}</div>}</div><div className="cs-files" ref={filesRef}>{files.map((f,i)=>{const st=fileStatus[fileKey(f)];const active=st&&(st.stage==='selected'||st.stage==='reading'||st.stage==='analyzing'||st.stage==='uploading');return <div key={fileKey(f)}><Film size={17}/><span>{f.name}<small>{(f.size/1048576).toFixed(1)} MB</small>{st&&<small className={'cs-file-status is-'+st.stage} role="status">{statusText(st)}</small>}{active&&<span className={'cs-file-bar'+(st.stage==='analyzing'?'':' is-indeterminate')}><span style={st.stage==='analyzing'&&st.framesTotal?{width:Math.round(st.frames/st.framesTotal*100)+'%'}:undefined}/></span>}</span><button disabled={busy} className="cs-link" onClick={()=>{setFiles(old=>old.filter((_,j)=>j!==i));setFileStatus(s=>{const n={...s};delete n[fileKey(f)];return n});setSources([])}}>Remove</button></div>})}</div><button className="cs-button" disabled={busy||(!files.length&&!driveItems.length)} onClick={()=>void createInCloud()}><UploadCloud size={17}/> Create video</button></>}
        {step===1&&<>{presetPicker}<div className="cs-heading"><h2>Plan</h2></div><div className="cs-timeline">{shots.map((s,i)=><div key={i}><strong>{String(i+1).padStart(2,'0')}</strong><span>{s.source.file.name}<small>{s.start.toFixed(1)}s start · {s.seconds.toFixed(1)}s edit</small></span><span>{s.source.width} × {s.source.height}</span></div>)}</div><p className="cs-note">Estimated {duration.toFixed(1)}s · {brief.format} · set from your footage.</p>
        <div className="cs-fields"><label className="cs-field">Editions<select disabled={busy} value={count} onChange={e=>setCount(Number(e.target.value))}>{[1,2,3].map(n=><option key={n} value={n}>{n}</option>)}</select></label><label className="cs-field">Date<input disabled={busy} type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><label className="cs-field">Spacing<select disabled={busy} value={interval} onChange={e=>setIntervalDays(Number(e.target.value))}><option value={1}>Daily</option><option value={2}>Every 2 days</option><option value={3}>Every 3 days</option><option value={7}>Weekly</option></select></label></div>
        {!support&&<p className="cs-error">This browser can't render video.</p>}<button className="cs-button" disabled={busy||!canExport||!shots.length||!date} onClick={()=>void generate()}><Sparkles size={17}/> Render {count} {count===1?'edition':'editions'}</button><button className="cs-button" disabled={busy} onClick={()=>void createInCloud()}><UploadCloud size={17}/> Create video</button></>}
        {step===2&&<><div className="cs-heading"><h2>Review</h2><button className="cs-button" onClick={()=>{setFiles([]);setDriveItems([]);setFileStatus({});setSources([]);setSkipped([]);setMessage('');setStep(0)}}><Plus size={16}/> New project</button></div><div className="cs-gallery">{drafts.map(d=><DraftCard key={d.id} draft={d} onError={setError}/>)}</div>{!drafts.length&&<p>No drafts yet.</p>}</>}
      </section>}
{skipped.length>0&&<aside className="cs-aside"><section className="cs-panel"><h3>Skipped files</h3>{skipped.map(s=><p key={s}>{s}</p>)}</section></aside>}
    </div>
  </div>
}

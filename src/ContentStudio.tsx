import { useEffect, useRef, useState } from 'react'
import { CalendarDays, Download, Film, Plus, Sparkles, UploadCloud } from 'lucide-react'
import { inspect, plan, render, renderSupport } from './contentStudioRender'
import type { Brief, Source } from './contentStudioRender'
import { removeStudioDraft, saveStudioDraft, useStudioDrafts } from './contentStudioStore'
import type { StudioDraft } from './contentStudioStore'
import './ContentStudio.css'

const initial: Brief={title:'',goal:'Highlights / hype',pace:'Fast / energetic',format:'9:16',seconds:30,audio:'Original sound',framing:'Keep entire frame',destination:'instagram',titles:true,quality:'1080p',caption:''}
const choices=[
  {key:'goal',title:'What are we making?',options:['Highlights / hype','Story / recap','Talking to camera','Brand promotion','Photo montage']},
  {key:'pace',title:'How should it feel?',options:['Fast / energetic','Balanced','Slow / cinematic']},
  {key:'format',title:'Where should it fit?',options:['9:16','16:9','1:1','4:5']},
  {key:'quality',title:'Export resolution',options:['1080p','720p']},
  {key:'audio',title:'What should we hear?',options:['Original sound','Voiceover','Silent']},
  {key:'framing',title:'How should we frame it?',options:['Keep entire frame','Fill frame']},
  {key:'destination',title:'Which calendar channel?',options:['instagram','facebook','tiktok','youtube','linkedin','other']},
] as const
type FileStage='selected'|'reading'|'analyzing'|'ready'|'error'
type FileStatus={stage:FileStage;frames:number;framesTotal:number;error?:string}
const fileKey=(f:File)=>f.name+'|'+f.size+'|'+f.lastModified
function statusText(st:FileStatus) {
  switch(st.stage){
    case 'selected': return 'Waiting to inspect…'
    case 'reading': return 'Reading file…'
    case 'analyzing': return 'Analyzing frames · '+st.frames+' of '+st.framesTotal
    case 'ready': return 'Ready'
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
  return <article className="cs-draft"><div className="cs-video">{url&&<video src={url} controls playsInline preload="metadata"/>}</div><div className="cs-draft-info"><small>READY FOR REVIEW · {draft.destination}</small><h3>{draft.title}</h3>{draft.caption&&<p>{draft.caption}</p>}<p>{draft.format} · {Math.round(draft.duration)}s · {(draft.media.size/1048576).toFixed(1)} MB</p><label>Calendar date<input type="date" value={draft.date} onChange={e=>{if(e.target.value)void saveStudioDraft({...draft,date:e.target.value}).catch(x=>onError(String(x)))}}/></label><div className="cs-actions"><a className="cs-button" href={url||undefined} download={draft.title.replace(/[^a-z0-9_-]+/gi,'-')+'.'+ext}><Download size={16}/> Download</a>{draft.caption&&<button className="cs-link" onClick={()=>void navigator.clipboard.writeText(draft.caption||'').catch(e=>onError(String(e)))}>Copy caption</button>}<button className="cs-link" onClick={()=>{if(window.confirm('Remove this rendered draft from this device and calendar?'))void removeStudioDraft(draft.scope,draft.id).catch(e=>onError(String(e)))}}>Remove</button></div></div></article>
}
export default function ContentStudio({scope,name,onCalendar}:{scope:string;name:string;onCalendar:()=>void}) {
  const {drafts,error:storageError}=useStudioDrafts(scope)
  const [brief,setBrief]=useState<Brief>(initial)
  const [files,setFiles]=useState<File[]>([])
  const [fileStatus,setFileStatus]=useState<Record<string,FileStatus>>({})
  const [sources,setSources]=useState<Source[]>([])
  const [voice,setVoice]=useState<File>()
  const [step,setStep]=useState(0)
  const [didChooseReview,setDidChooseReview]=useState(false)
  const [count,setCount]=useState(1)
  const [date,setDate]=useState(localDate)
  const [interval,setIntervalDays]=useState(1)
  const [state,setState]=useState<'idle'|'analyzing'|'rendering'>('idle')
  const [progress,setProgress]=useState(0)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [skipped,setSkipped]=useState<string[]>([])
  const abort=useRef<AbortController|null>(null)
  const filesRef=useRef<HTMLDivElement|null>(null)
  const busy=state!=='idle'
  const support=renderSupport()
  const shots=plan(sources,brief)
  const duration=shots.reduce((sum,s)=>sum+s.seconds,0)
  useEffect(()=>()=>abort.current?.abort(),[])
  useEffect(()=>{if(drafts.length&&!files.length&&!didChooseReview){setStep(3);setDidChooseReview(true)}},[drafts.length,files.length,didChooseReview])
  useEffect(()=>{if(files.length)filesRef.current?.scrollIntoView({behavior:'smooth',block:'nearest'})},[files.length])
  function add(list:File[]) {
    const allowed=list.filter(f=>f.type.startsWith('video/')||f.type.startsWith('image/'))
    const merged=[...files,...allowed.filter(f=>!files.some(o=>fileKey(o)===fileKey(f)))]
    setFiles(merged)
    setFileStatus(Object.fromEntries(merged.map(f=>[fileKey(f),{stage:'selected' as FileStage,frames:0,framesTotal:0}])))
    setSources([]);setSkipped([]);setStep(0)
    setError(allowed.length===list.length?'':'Only browser-readable video and image files are accepted here. Add narration separately.')
    if(state==='idle'&&merged.length)void analyze(merged)
  }
  async function analyze(target:File[]=files) {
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
      if(ctl.signal.aborted)return
      setSources(good);setSkipped(bad)
      if(good.length)setStep(1);else setError('No readable footage. Try standard MP4, JPEG or PNG files.')
      setMessage(good.length+' readable sources · '+bad.length+' skipped')
    }finally{setState('idle');abort.current=null}
  }
  async function generate() {
    if(!support||!shots.length||!date||!brief.title.trim()||(brief.audio==='Voiceover'&&!voice))return
    const ctl=new AbortController();abort.current=ctl;setState('rendering');setError('');setProgress(0)
    let audio:AudioContext|undefined
    let saved=0
    try{
      audio=new AudioContext();await audio.resume()
      for(let i=0;i<count;i++){
        if(ctl.signal.aborted)break
        const edit=plan(sources,brief,i)
        setMessage('Rendering edition '+(i+1)+' of '+count+' — keep this tab open')
        const result=await render(edit,brief,voice,audio,ctl.signal,p=>setProgress(Math.round((i*100+p)/count)))
        if(ctl.signal.aborted)break
        await saveStudioDraft({scope,id:crypto.randomUUID(),title:brief.title.trim()+(count>1?' · '+(i+1):''),date:dateAfter(date,i*interval),caption:brief.caption.trim()||brief.title.trim(),destination:brief.destination,format:brief.format,duration:result.duration,mime:result.blob.type,media:result.blob,created:Date.now()})
        saved++
      }
      setMessage(saved+' rendered draft'+(saved===1?'':'s')+' added to your calendar on this device.')
      if(saved)setStep(3)
    }catch(e){if(!ctl.signal.aborted)setError(String(e)+' · '+saved+' draft(s) saved.')}
    finally{if(audio)await audio.close().catch(()=>{});setState('idle');abort.current=null}
  }
  return <div className="cs">
    <header className="cs-hero"><div><span className="cs-eyebrow">DATETHEMOMENT / CREATOR WORKSPACE</span><h1>Video Studio<span>.</span></h1><p>From raw footage to ready-to-review content. Make every moment count for {name}.</p></div><button className="cs-button cs-light" onClick={onCalendar} disabled={busy}><CalendarDays size={18}/> Open calendar</button></header>
    <div className="cs-metrics"><div><small>FOOTAGE SELECTED</small><strong>{files.length}</strong></div><div><small>INSPECTED SOURCES</small><strong>{sources.length}</strong></div><div><small>READY FOR REVIEW</small><strong>{drafts.length}</strong></div><div><small>CALENDAR DATES</small><strong>{new Set(drafts.map(d=>d.date)).size}</strong></div></div>
    <nav className="cs-steps" aria-label="Studio steps">{['Upload footage','Creative direction','Plan & render','Review & calendar'].map((s,i)=><button key={s} disabled={busy||(i>0&&i<3&&!sources.length)||(i===3&&!drafts.length)} aria-current={step===i?'step':undefined} className={step===i?'current':''} onClick={()=>setStep(i)}><span>{String(i+1).padStart(2,'0')}</span>{s}</button>)}</nav>
    {(error||storageError)&&<div className="cs-error" role="alert">{error||storageError}</div>}
    {message&&<div className="cs-status" role="status">{message}{busy&&<><progress max={100} value={progress}/><button className="cs-link" onClick={()=>abort.current?.abort()}>Cancel</button></>}</div>}
    <div className="cs-main">
      <section className="cs-panel">
        {step===0&&<><div className="cs-heading"><div><span>01 / SOURCE MATERIAL</span><h2>Drop in your footage.</h2><p>Choose footage from this project. Nothing is sent to your personal archive.</p></div><UploadCloud size={24}/></div>
        <label className="cs-drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!busy)add(Array.from(e.dataTransfer.files))}}><UploadCloud size={34}/><strong>Drag and drop videos or photos</strong><small>Or browse from your device · browser-supported formats</small><input type="file" multiple accept="video/*,image/*" disabled={busy} onChange={e=>{add(Array.from(e.target.files||[]));e.currentTarget.value=''}}/><span className="cs-button">Choose files <Plus size={16}/></span></label>
        <div className="cs-files" ref={filesRef}>{files.map((f,i)=>{const st=fileStatus[fileKey(f)];const active=st&&(st.stage==='selected'||st.stage==='reading'||st.stage==='analyzing');return <div key={fileKey(f)}><Film size={17}/><span>{f.name}<small>{(f.size/1048576).toFixed(1)} MB</small>{st&&<small className={'cs-file-status is-'+st.stage} role="status">{statusText(st)}</small>}{active&&<span className={'cs-file-bar'+(st.stage==='analyzing'?'':' is-indeterminate')}><span style={st.stage==='analyzing'&&st.framesTotal?{width:Math.round(st.frames/st.framesTotal*100)+'%'}:undefined}/></span>}</span><button disabled={busy} className="cs-link" onClick={()=>{setFiles(old=>old.filter((_,j)=>j!==i));setFileStatus(s=>{const n={...s};delete n[fileKey(f)];return n});setSources([])}}>Remove</button></div>})}</div><button className="cs-button" disabled={busy||!files.length} onClick={()=>void analyze()}><Sparkles size={17}/> Inspect footage</button></>}
        {step===1&&<><div className="cs-heading"><div><span>02 / THE CREATIVE BRIEF</span><h2>Tell us what to create.</h2><p>Choose your direction. These settings shape the edit.</p></div></div><label className="cs-field">Video title / opening hook<input value={brief.title} maxLength={100} onChange={e=>setBrief(b=>({...b,title:e.target.value}))} placeholder="e.g. The work nobody sees"/></label>
        <label className="cs-field">Social caption (optional)<textarea rows={3} maxLength={2000} value={brief.caption} onChange={e=>setBrief(b=>({...b,caption:e.target.value}))} placeholder="Caption to accompany the video on your calendar"/></label>
        {choices.map(q=><fieldset key={q.key} className="cs-question" disabled={busy}><legend>{q.title}</legend><div className="cs-options">{q.options.map(o=><button key={o} type="button" className={brief[q.key]===o?'selected':''} aria-pressed={brief[q.key]===o} onClick={()=>setBrief(b=>({...b,[q.key]:o}))}>{o}</button>)}</div></fieldset>)}
        <fieldset className="cs-question"><legend>Target duration</legend><div className="cs-options">{[15,30,60,90].map(n=><button key={n} aria-pressed={brief.seconds===n} className={brief.seconds===n?'selected':''} onClick={()=>setBrief(b=>({...b,seconds:n}))}>{n}s</button>)}</div></fieldset>
        {brief.audio==='Voiceover'&&<label className="cs-field">Upload your narration<input type="file" accept="audio/*" onChange={e=>setVoice(e.target.files?.[0])}/>{voice?.name}</label>}
        <label className="cs-check"><input type="checkbox" checked={brief.titles} onChange={e=>setBrief(b=>({...b,titles:e.target.checked}))}/> Add opening title overlay</label>
        <button className="cs-button" disabled={!brief.title.trim()||(brief.audio==='Voiceover'&&!voice)} onClick={()=>setStep(2)}>Review edit plan</button></>}
        {step===2&&<><div className="cs-heading"><div><span>03 / GENERATION</span><h2>Plan the content.</h2><p>Review the chosen shots before rendering. No automatic posting.</p></div></div><div className="cs-timeline">{shots.map((s,i)=><div key={i}><strong>{String(i+1).padStart(2,'0')}</strong><span>{s.source.file.name}<small>{s.start.toFixed(1)}s start · {s.seconds.toFixed(1)}s edit</small></span><span>{s.source.width} × {s.source.height}</span></div>)}</div><p className="cs-note">Estimated {duration.toFixed(1)}s from {brief.seconds}s requested. Insufficient footage produces a shorter edit, never a loop.</p>
        <div className="cs-fields"><label className="cs-field">Editions<select disabled={busy} value={count} onChange={e=>setCount(Number(e.target.value))}>{[1,2,3].map(n=><option key={n} value={n}>{n}</option>)}</select></label><label className="cs-field">First calendar date<input disabled={busy} type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><label className="cs-field">Spacing<select disabled={busy} value={interval} onChange={e=>setIntervalDays(Number(e.target.value))}><option value={1}>Daily</option><option value={2}>Every 2 days</option><option value={3}>Every 3 days</option><option value={7}>Weekly</option></select></label></div>
        {count>1&&<p className="cs-note">Variants rotate ranked sources when possible; chronological and single-source edits may be identical.</p>}
        {!support&&<p className="cs-error">This browser cannot encode canvas video. Open in an up-to-date desktop Chrome or Edge.</p>}<button className="cs-button" disabled={busy||!support||!shots.length||!date||!brief.title.trim()||(brief.audio==='Voiceover'&&!voice)} onClick={()=>void generate()}><Sparkles size={17}/> Render {count} {count===1?'edition':'editions'}</button></>}
        {step===3&&<><div className="cs-heading"><div><span>04 / CONTENT LIBRARY</span><h2>Your rendered content.</h2><p>Preview, download and move your draft dates. Nothing has been published.</p></div><button className="cs-button" onClick={()=>{setFiles([]);setFileStatus({});setSources([]);setVoice(undefined);setBrief(initial);setSkipped([]);setMessage('');setStep(0)}}><Plus size={16}/> New project</button></div><div className="cs-gallery">{drafts.map(d=><DraftCard key={d.id} draft={d} onError={setError}/>)}</div>{!drafts.length&&<p>No rendered content yet.</p>}</>}
      </section>
      <aside className="cs-aside"><section className="cs-panel"><span className="cs-eyebrow">LIVE PROJECT</span><h3>{brief.title||'Untitled project'}</h3><dl><dt>Objective</dt><dd>{brief.goal}</dd><dt>Format</dt><dd>{brief.format} · {brief.quality}</dd><dt>Audio</dt><dd>{brief.audio}</dd><dt>Requested duration</dt><dd>{brief.seconds}s</dd><dt>Readable footage</dt><dd>{sources.length} files</dd></dl></section><section className="cs-panel"><span className="cs-eyebrow">WORKSPACE STATUS</span><h3>Private, local rendering</h3><p>Media analysis uses sampled exposure, detail and scene changes, not speech transcription or semantic AI. Files and drafts stay in this browser. The existing Make.com and archive triggers are unchanged.</p><p>Exports use the browser's supported video encoder (MP4 or WebM). Draft calendar entries are not live publishing jobs.</p></section>{skipped.length>0&&<section className="cs-panel"><h3>Skipped files</h3>{skipped.map(s=><p key={s}>{s}</p>)}</section>}</aside>
    </div>
  </div>
}

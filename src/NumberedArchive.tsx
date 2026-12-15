import { useEffect, useState } from "react"
import { supabase, configured } from "./lib/supabase"
import ArchiveDriveCreate from "./ArchiveDriveCreate"
type Row={code:number;name:string;meaning:string;render_use:string;sections:number;files:number;seconds:number}
type Tracker=Record<string,unknown>
const num=(v:unknown)=>typeof v==="number"?v:Number(v??0)
export default function NumberedArchive(){
const [rows,setRows]=useState<Row[]>([]);const [tracker,setTracker]=useState<Tracker|null>(null);const [totals,setTotals]=useState<Tracker|null>(null);const [error,setError]=useState("");const [loading,setLoading]=useState(true)
useEffect(()=>{let live=true;(async()=>{if(!configured||!supabase){setError("Archive data is not configured.");setLoading(false);return}
const [counts,tr,tot]=await Promise.all([supabase.from("archive_code_counts").select("code,name,meaning,render_use,sections,files,seconds").order("code"),supabase.from("content_tracker").select("*").limit(1).maybeSingle(),supabase.from("archive_totals").select("files").maybeSingle()])
if(!live)return;if(counts.error)setError(counts.error.message);else setRows((counts.data??[]) as Row[]);if(!tr.error)setTracker(tr.data as Tracker|null);if(!tot.error)setTotals(tot.data as Tracker|null);setLoading(false)})();return()=>{live=false}},[])
const sections=rows.reduce((a,r)=>a+num(r.sections),0);const seconds=rows.reduce((a,r)=>a+num(r.seconds),0);const needs=rows.find(r=>r.code===15);const indexed=num(totals?.files)||num(tracker?.total_files);const left=num(tracker?.left_files)
return <section style={{maxWidth:1100,margin:"0 auto",padding:"28px 20px 60px"}}>
<div className="pl-kicker">NUMBERED ARCHIVE</div><h1 style={{fontSize:42,margin:"8px 0"}}>Every section. One number.</h1>
<p style={{opacity:.75,maxWidth:760}}>Sections are measured first, then given exactly one code. Rendering pulls by number: 1 stands alone, 2 is picture only, 3 is audio over other footage.</p>
<ArchiveDriveCreate/>
{loading&&<p>Loading archive counts…</p>}{error&&<p role="alert">Could not load archive counts: {error}</p>}
{!loading&&!error&&<>
<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:14,margin:"24px 0"}}>
{[["Sections analyzed",sections],["Hours measured",(seconds/3600).toFixed(2)],["Files analyzed",indexed||"—"],["Indexed files unused",tracker?left:"—"],["Needs analysis",needs?num(needs.sections):0]].map(([k,v])=><div key={String(k)} style={{border:"1px solid rgba(127,127,127,.35)",borderRadius:16,padding:18}}><div style={{fontSize:32,fontWeight:800}}>{v}</div><div style={{opacity:.7}}>{k}</div></div>)}
</div>
<div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse"}}><thead><tr>{["Code","Name","Sections","Files","Minutes","Meaning","Render use"].map(h=><th key={h} style={{textAlign:"left",padding:10,borderBottom:"1px solid rgba(127,127,127,.4)"}}>{h}</th>)}</tr></thead>
<tbody>{rows.map(r=><tr key={r.code} style={{opacity:num(r.sections)?1:.45}}><td style={{padding:10,fontWeight:900,fontSize:20}}>{r.code}</td><td style={{padding:10,fontWeight:700}}>{r.name}</td><td style={{padding:10}}>{num(r.sections)}</td><td style={{padding:10}}>{num(r.files)}</td><td style={{padding:10}}>{(num(r.seconds)/60).toFixed(1)}</td><td style={{padding:10}}>{r.meaning}</td><td style={{padding:10}}>{r.render_use}</td></tr>)}</tbody></table></div>
<p style={{opacity:.65,marginTop:18}}>Counts are live aggregates only. No filenames, transcripts, or Drive IDs are shown here. Code 15 is never rendered until it is measured and reclassified.</p>
</>}</section>}

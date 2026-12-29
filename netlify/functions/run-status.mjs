// Accurate GitHub Actions status for the numbered-archive workflow.
// Auth: Supabase session (same as engine-dispatch). GitHub token server-only.
import { motionRepo } from "../lib/engine-config.mjs";
const json=(s,b)=>new Response(JSON.stringify(b),{status:s,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
export default async(req)=>{
 if(req.method!=="GET")return json(405,{error:"method not allowed"});
 const auth=req.headers.get("authorization")||"";const token=auth.startsWith("Bearer ")?auth.slice(7).trim():"";
 if(!token)return json(401,{error:"unauthorized"});
 const base=process.env.SUPABASE_URL||process.env.VITE_SUPABASE_URL;
 const key=process.env.SUPABASE_PUBLISHABLE_KEY||process.env.VITE_SUPABASE_PUBLISHABLE_KEY||process.env.SUPABASE_ANON_KEY||process.env.VITE_SUPABASE_ANON_KEY;
 if(!base||!key)return json(503,{error:"not configured"});
 try{const r=await fetch(`${base.replace(/\/+$/,"")}/auth/v1/user`,{headers:{apikey:key,Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(10000)});if(!r.ok)return json(401,{error:"unauthorized"});}catch{return json(502,{error:"auth check failed"});}
 const ghToken=process.env.GH_WORKFLOW_DISPATCH_TOKEN;if(!ghToken)return json(503,{error:"not configured"});
 const headers={Authorization:`Bearer ${ghToken}`,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"};
 const params=new URL(req.url).searchParams;
 const reply=(run)=>json(200,{state:run.status!=="completed"?"running":run.conclusion==="success"?"done":"failed",conclusion:run.conclusion,url:run.html_url,created_at:run.created_at,version:run.head_branch,commit:run.head_sha});
 // Exact run, when the dispatch gave us its id.
 const runId=params.get("run_id")||"";
 if(/^[0-9]{1,20}$/.test(runId)){
  let one;try{one=await fetch(`https://api.github.com/repos/${motionRepo()}/actions/runs/${runId}`,{headers,signal:AbortSignal.timeout(10000)});}catch{return json(502,{error:"github unreachable"});}
  if(!one.ok)return json(502,{error:"github status failed"});
  return reply(await one.json());
 }
 // Older batches have no run id: match by time, as before.
 const since=Number(params.get("since")||0);
 let res;try{res=await fetch(`https://api.github.com/repos/${motionRepo()}/actions/workflows/numbered-archive.yml/runs?per_page=10`,{headers,signal:AbortSignal.timeout(10000)});}catch{return json(502,{error:"github unreachable"});}
 if(!res.ok)return json(502,{error:"github status failed"});
 const d=await res.json();const runs=d.workflow_runs||[];
 // Run matching this dispatch: first created at/after dispatch (2m slack for clock skew).
 const run=since?runs.filter(r=>Date.parse(r.created_at)>=since-120000).sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at))[0]:runs[0];
 if(!run)return json(200,{state:"running"});
 return reply(run);
};

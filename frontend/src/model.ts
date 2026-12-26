export type EngineId='py-seq'|'py-thread'|'py-process'|'ft-on'|'ft-off'|'rust-seq'|'rust-thread'
export type PhaseId='read'|'convert'|'prepare'|'execute'|'shutdown'|'merge'|'cleanup'|'other'
export type Query={rows:number;workers:number;days:number;region:number;grouping:string;rounds:number;repeats:number}
export type Engine={id:EngineId;label:string;workers:number;total:number;phases:Record<Exclude<PhaseId,'other'>,number>;counts:number[];sums:number[];worker_cpu:number[]|null;parent_gc_seconds:number|null;parent_gc_events:number|null}
export type Report={validated:boolean;query:Query;engines:Engine[]}
export type Results=Partial<Record<EngineId,Engine>>
export const PY:EngineId[]=['py-seq','py-thread','py-process','ft-on','ft-off']
export const ALL:EngineId[]=[...PY,'rust-seq','rust-thread']
export const comparison:EngineId[]=['ft-on','ft-off','rust-thread']
export const labels:Record<EngineId,string>={'py-seq':'Python sequential','py-thread':'Python · GIL threads','py-process':'Python · processes','ft-on':'Python FT · GIL on','ft-off':'Python FT · GIL off','rust-seq':'Rust sequential','rust-thread':'Rust native threads'}
export const short:Record<EngineId,string>={'py-seq':'Sequential','py-thread':'GIL threads','py-process':'Processes','ft-on':'FT · GIL on','ft-off':'FT · GIL off','rust-seq':'Rust · sequential','rust-thread':'Rust · threads'}
export const PHASES:{id:PhaseId;name:string;color:string;description:string}[]=[
{id:'read',name:'Read input',color:'#87999f',description:'Read the same binary records.'},
{id:'convert',name:'Decode',color:'#b5a1c8',description:'Binary decoding plus materialisation: Python tuples and integers versus inline Rust u32 fields.'},
{id:'prepare',name:'Prepare',color:'#c5aa76',description:'Partition the input and prepare executor structures. Process dispatch can also occur during execute.'},
{id:'execute',name:'Execute',color:'#8fb4bc',description:'Dispatch, filter, calculate, group, aggregate and receive partial results. Includes process IPC; not just arithmetic.'},
{id:'shutdown',name:'Shutdown',color:'#c6947e',description:'Wait for and release worker pools where applicable.'},
{id:'merge',name:'Merge',color:'#93b19b',description:'Combine partial group counts and sums into the same 64 groups.'},
{id:'cleanup',name:'Cleanup',color:'#7a8b9c',description:'Release materialised records and input buffers; object destruction can be part of this phase.'},
{id:'other',name:'Residual',color:'#a0a6a1',description:'Total wall time minus the measured non-overlapping phases.'}]
export const defaultQuery:Query={rows:250000,workers:4,days:730,region:-1,grouping:'region',rounds:8,repeats:3}
export const paired=(id:EngineId):EngineId=>id==='py-seq'?'rust-seq':'rust-thread'
export const isRust=(id:EngineId)=>id.startsWith('rust-')
export const gated=(id:EngineId)=>id==='py-thread'||id==='ft-on'
export const one=(id:EngineId)=>id==='py-seq'||id==='rust-seq'
export const workers=(id:EngineId,q:Query)=>one(id)?1:q.workers
export function phase(e:Engine|undefined,id:PhaseId):number|undefined{
 if(!e)return;return id==='other'?Math.max(0,e.total-Object.values(e.phases).reduce((a,b)=>a+b,0)):e.phases[id]
}
export function time(s:number|undefined|null){if(s==null)return '—';let n=s*1000;return n>=1000?(n/1000).toFixed(2)+' s':n===0?'0 ms':n<.01?'<0.01 ms':n.toFixed(n<10?2:1)+' ms'}
export function match(a:Engine,b:Engine){return a.counts.length===64&&a.sums.length===64&&b.counts.length===64&&b.sums.length===64&&a.counts.every((v,i)=>v===b.counts[i])&&a.sums.every((v,i)=>v===b.sums[i])}
export function validate(d:Report,prior:Results={},q?:Query){if(!d?.validated||!d.query||!d.engines?.length)throw Error('Invalid benchmark report');if(q&&Object.keys(q).some(k=>d.query[k as keyof Query]!==q[k as keyof Query]))throw Error('Benchmark workload changed unexpectedly');const ref=Object.values(prior)[0]||d.engines[0];for(const e of d.engines){if(!ALL.includes(e.id)||!Number.isFinite(e.total)||e.total<0||!PHASES.slice(0,-1).every(p=>Number.isFinite(phase(e,p.id))&&phase(e,p.id)!>=0)||!match(ref,e))throw Error('Invalid timing or aggregate mismatch');}return Object.fromEntries(d.engines.map(e=>[e.id,e])) as Results}

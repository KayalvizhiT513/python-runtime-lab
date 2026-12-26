import React,{useState,useEffect,useRef,useCallback} from 'react'
import {createRoot} from 'react-dom/client'
import {AnimatePresence,motion,MotionConfig} from 'motion/react'
import {Flow,WorkerGlyph,Glyph} from './Flow'
import {ALL,PY,comparison,defaultQuery,labels,short,PHASES,paired,phase,time,workers,isRust,gated,one,validate,type EngineId,type PhaseId,type Query,type Results,type Report} from './model'
import './style.css'
type Source='replay'|'live'
const sceneNames=['Race','Time split','Architecture','Compare']
const optRows=[100000,250000,1000000,2000000]
function App(){
 const [scale,setScale]=useState(Math.min(innerWidth/1600,innerHeight/900)),[light,setLight]=useState(false)
 const [scene,setScene]=useState(0),[mode,setMode]=useState<EngineId>('py-seq'),[arch,setArch]=useState<EngineId>('py-thread'),[selected,setSelected]=useState<PhaseId>('convert')
 const [source,setSource]=useState<Source>('replay'),[sample,setSample]=useState<Report|null>(null),[caps,setCaps]=useState<Partial<Record<EngineId,boolean>>>({}),[connected,setConnected]=useState(false)
 const [query,setQuery]=useState<Query>(defaultQuery),[results,setResults]=useState<Results>({}),[running,setRunning]=useState<EngineId[]>([]),[progress,setProgress]=useState(''),[error,setError]=useState('')
 const resultsRef=useRef<Results>({}),busyRef=useRef(false)
 const [dialog,setDialog]=useState<'setup'|'all'|'guide'|null>(null),[draftSource,setDraftSource]=useState<Source>('replay'),[draft,setDraft]=useState<Query>(defaultQuery)
 const busy=running.length>0
 const put=useCallback((r:Results)=>{resultsRef.current=r;setResults(r)},[])
 useEffect(()=>{const resize=()=>setScale(Math.min(innerWidth/1600,innerHeight/900));window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize)},[])
 useEffect(()=>{let alive=true;fetch('/sample.json').then(r=>r.json()).then((d:Report)=>{if(alive){const v=validate(d);setSample(d);setQuery(d.query);put(v)}}).catch(e=>setError('Replay unavailable: '+e.message));fetch('/api/status').then(r=>r.ok?r.json():null).then(d=>{if(alive&&d?.available){setConnected(true);setCaps(d.engines)}}).catch(()=>{});return()=>{alive=false}},[put])
 const run=useCallback(async(ids:EngineId[],onlyMissing=false,q:Query=query,reset=false)=>{
  if(busyRef.current)return
  const selected=ids.filter(id=>caps[id]&&(!onlyMissing||!resultsRef.current[id]))
  if(!selected.length){if(!onlyMissing)setError('Selected runtime unavailable. Check Setup.');return}
  busyRef.current=true;setRunning(selected);setError('');setProgress('Preparing identical workload…')
  const poll=window.setInterval(async()=>{try{const r=await fetch('/api/progress');if(!r.ok)return;const p=await r.json();if(p.stage==='running'||p.stage==='validated')setProgress(p.label+' · trial '+p.trial+'/'+p.repeats+' · '+p.completed+'/'+p.total);else if(p.stage==='dataset')setProgress('Generating identical binary input…')}catch{}},350)
  try{const r=await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...q,engine_ids:selected})});const d=await r.json();if(!r.ok)throw Error(d.error||'Benchmark failed');const previous=reset?{}:resultsRef.current;const v=validate(d,previous,q);put({...previous,...v});setProgress('')}
  catch(e){setError(e instanceof Error?e.message:'Benchmark failed');setProgress('')}
  finally{clearInterval(poll);busyRef.current=false;setRunning([])}
 },[caps,query,put])
 const go=useCallback((n:number)=>{if(!busyRef.current){setScene(Math.max(0,Math.min(3,n)));setSelected(n===3?'execute':'convert')}},[])
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(dialog||busy||['INPUT','SELECT','BUTTON'].includes((e.target as HTMLElement)?.tagName))return;if(e.key==='ArrowRight')go(scene+1);if(e.key==='ArrowLeft')go(scene-1)};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[scene,dialog,busy,go])
 // Trigger only once for a transition, not repeatedly after a failed measurement.
 useEffect(()=>{if(source!=='live'||busyRef.current)return;if(scene===1)void run([mode,paired(mode)],true);if(scene===2)void run([arch,paired(arch),...(arch==='ft-off'?['ft-on' as EngineId]:[])],true);if(scene===3)void run(comparison,true)},[scene,mode,arch,source]) // eslint-disable-line react-hooks/exhaustive-deps
 function openSetup(){setDraftSource(source);setDraft(query);setDialog('setup')}
 function applySetup(){
  setScene(0);setMode('py-seq');setArch('py-thread');setError('');setDialog(null)
  if(draftSource==='replay'){if(sample){put(validate(sample));setQuery(sample.query);setSource('replay')}return}
  put({});setQuery(draft);setSource('live');void run(['py-seq','rust-seq'],false,draft,true)
 }
 const status=useCallback((id:EngineId)=>running.includes(id)?'Measuring…':results[id]?'Measured':source==='live'&&!caps[id]?'Unavailable':'Not measured',[running,results,source,caps])
 const selectArch=(id:EngineId)=>{if(!busy)setArch(id)}
 const delta=(a:EngineId,b:EngineId)=>results[a]&&results[b]&&results[a]!.total>0?(1-results[b]!.total/results[a]!.total)*100:null
 const speed=(a:EngineId,b:EngineId)=>results[a]&&results[b]&&results[b]!.total>0?results[a]!.total/results[b]!.total:null
 const reduction=delta('ft-on','ft-off'),gap=speed('ft-off','rust-thread'),raceGap=speed('py-seq','rust-seq'),archDelta=delta('py-seq',arch)
 const selectedPhase=PHASES.find(p=>p.id===selected)!
 const active=results[mode],cpu=active?.worker_cpu&&active.phases.execute>0?active.worker_cpu.reduce((a,b)=>a+b,0)/active.phases.execute:null
 const activeIds=scene===3?comparison:[mode,paired(mode)]
 const full=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()
 function setupField(key:keyof Query,label:string,values:(number|string)[]){return <label key={key}>{label}<select value={draft[key]} disabled={draftSource==='replay'} onChange={e=>setDraft(d=>({...d,[key]:key==='grouping'?e.target.value:Number(e.target.value)}))}>{values.map(v=><option key={v} value={v}>{typeof v==='number'?v===-1?'All':v.toLocaleString():v}</option>)}</select></label>}
 function selectMode(id:EngineId){if(!busy){setMode(id);setSelected('convert')}}
 const graph=<Flow ids={activeIds} results={results} query={query} status={status} compact={scene===3} selected={selected} onSelect={setSelected}/>
 return <MotionConfig reducedMotion="user"><div className={'viewport '+(light?'light':'')}><div className="stage" style={{transform:'translate(-50%, -50%) scale('+scale+')'}}>
 <header><div className="brand">runtime<span>/</span>theatre</div><div className="top-actions"><span className="source-chip"><i/>{source==='live'?'Local benchmark':connected?'Recorded replay · runner ready':'Recorded benchmark replay'}</span><button disabled={busy} onClick={openSetup}>Setup</button><a href="../details.html">Details ↗</a><button onClick={()=>setLight(!light)}>{light?'Dark':'Light'}</button><button onClick={()=>void full().catch(()=>{})}>Fullscreen</button></div></header>
 <AnimatePresence mode="wait" initial={false}><motion.main key={scene} className={'scene scene-'+scene} initial={{opacity:0,y:10,filter:'blur(3px)'}} animate={{opacity:1,y:0,filter:'blur(0px)'}} exit={{opacity:0,y:-7,filter:'blur(2px)'}} transition={{duration:.28}}>
 {scene===0&&<>
 <h1>Same data. <em>Different runtimes.</em></h1><div className="subtitle">{query.rows.toLocaleString()} binary records · 64 identical output groups · single worker each</div>
 <div className="race-hero"><div className="race-input"><Glyph id="py-seq" stage="read" count={1}/><strong>One dataset</strong><span>Same query</span></div><div className="race-branches">{(['py-seq','rust-seq'] as EngineId[]).map(id=><motion.div layout className={'race-branch '+(isRust(id)?'rust':'python')} key={id}><div><strong>{isRust(id)?'Rust':'Python'}</strong><span>{isRust(id)?'Typed rows':'Dynamic objects'}</span></div><Glyph id={id} stage="convert" count={1}/><span className="connector">→</span><Glyph id={id} stage="execute" count={1}/><span className="connector">→</span><Glyph id={id} stage="merge" count={1}/><b>{time(results[id]?.total)}</b></motion.div>)}</div><div className="race-result"><Glyph id="rust-seq" stage="merge" count={1}/><strong>64 groups</strong><span>Same result</span></div></div>
 <div className="race-summary"><div><strong>{raceGap?raceGap.toFixed(raceGap>=10?0:1)+'×':'—'}</strong><span>Python / Rust wall time</span></div><div><button className="primary" disabled={busy} onClick={()=>source==='live'?void run(['py-seq','rust-seq']):go(1)}>{source==='live'?'Run baseline':'Explore the time split →'}</button><button className="quiet" disabled={busy} onClick={()=>go(1)}>See execution →</button></div></div>
 <p className="note">Measured wall time · illustrative motion, not a recording of real CPU scheduling.</p></>}
 {scene===1&&<>
 <h1>Where does <em>the time go?</em></h1><div className="toolbar"><div className="tabs">{PY.map(id=><button key={id} aria-pressed={mode===id} className={mode===id?'active':''} disabled={busy} onClick={()=>selectMode(id)}>{short[id]}</button>)}</div><div className="tools">{source==='live'&&<button className="run" disabled={busy} onClick={()=>void run([mode,paired(mode)])}>Run pair</button>}<button onClick={()=>setDialog('all')}>All modes ↗</button><button onClick={()=>setDialog('guide')}>Guide ↗</button></div></div>
 <div className="context"><span>{labels[mode]} / {labels[paired(mode)]} · {workers(mode,query)} worker(s) each</span><span>{results[mode]&&results[paired(mode)]?'Identical aggregate results':busy?'Measuring selected pair…':'Awaiting measurements'}</span></div>
 {graph}
 <div className="inspector"><div><span>Selected stage</span><strong>{selectedPhase.name}</strong></div><div className="inspector-description">{selectedPhase.description}</div><div><span>Python / Rust</span><strong>{time(phase(results[mode],selected))} / {time(phase(results[paired(mode)],selected))}</strong></div></div>
 <div className="diagnostics"><span>Parent cyclic GC <b>{time(active?.parent_gc_seconds)}</b> · overlaps phases</span><span>Worker CPU / execute <b>{cpu==null?'—':cpu.toFixed(2)+'×'}</b> average cores</span><span>Residual <b>{time(phase(active,'other'))} / {time(phase(results[paired(mode)],'other'))}</b></span></div>
 </>}
 {scene===2&&<>
 <h1>Can Python use <em>all the cores?</em></h1><div className="subtitle">Transform the architecture, then rerun the same workload.</div>
 <div className="toolbar"><div className="tabs">{(['py-thread','py-process','ft-off'] as EngineId[]).map(id=><button className={arch===id?'active':''} aria-pressed={arch===id} disabled={busy} key={id} onClick={()=>selectArch(id)}>{short[id]}</button>)}</div>{source==='live'&&<button className="run" disabled={busy} onClick={()=>void run([arch,paired(arch),...(arch==='ft-off'?['ft-on' as EngineId]:[])])}>Rerun architecture</button>}</div>
 <div className="architecture"><div className="architecture-diagram"><div className="arch-input"><Glyph id={arch} stage="convert" count={query.workers}/><span>{arch==='py-process'?'Partition copies':'Shared objects'}</span></div><span className="connector">→</span><motion.div layout className="worker-box"><div className="worker-title"><span>{gated(arch)?'GIL gate':arch==='py-process'?'Independent interpreters':'GIL disabled'}</span><span>{Math.min(4,query.workers)} of {query.workers} lanes</span></div><WorkerGlyph id={arch} count={query.workers} large/><div className="worker-caption">{gated(arch)?'One executes GIL-held Python bytecode at a time':arch==='py-process'?'Separate processes · separate GILs':'Multiple threads may execute simultaneously'}</div></motion.div><span className="connector">→</span><div className="arch-input"><Glyph id={arch} stage="merge" count={query.workers}/><span>Merge</span></div></div><div className="arch-results"><span>{labels[arch]}</span><strong>{time(results[arch]?.total)}</strong><p>{archDelta==null?status(arch):Math.abs(archDelta).toFixed(1)+'% '+(archDelta>=0?'less':'more')+' wall time vs sequential Python'}</p><button disabled={busy} className="primary" onClick={()=>{setMode(arch);go(1)}}>Inspect measured stages →</button><p className="note">Conceptual worker animation, not scheduler telemetry.</p></div></div>
 </>}
 {scene===3&&<>
 <div className="final-head"><h1>{reduction==null?'Did removing the GIL ': 'Removing the GIL '}<em>{reduction==null?'help?':reduction>=0?'helped.':'did not help.'}</em></h1>{source==='live'&&<button className="run" disabled={busy} onClick={()=>void run(comparison)}>Run comparison</button>}</div><div className="subtitle">Same free-threaded CPython build · {query.workers} selected worker(s)</div>
 {graph}
 <div className="final-summary"><div><span>GIL on → off</span><strong>{reduction==null?'—':Math.abs(reduction).toFixed(1)+'%'}</strong><p>{reduction==null?'Awaiting measurement':reduction>=0?'Less wall time':'More wall time'}</p></div><div><span>Did it close the gap?</span><strong>{gap==null?'—':gap.toFixed(1)+'×'}</strong><p>Free-threaded Python / Rust</p></div><div><span>{selectedPhase.name} · GIL on / off / Rust</span><b>{comparison.map(id=>time(phase(results[id],selected))).join(' / ')}</b><p>Not a direct measurement of GIL wait time.</p><button className="quiet" onClick={()=>setDialog('guide')}>Measurement guide ↗</button></div></div>
 </>}
 </motion.main></AnimatePresence>
 <footer><nav>{sceneNames.map((s,i)=><button key={s} className={scene===i?'active':''} disabled={busy} onClick={()=>go(i)}><span>0{i+1}</span> {s}</button>)}</nav><div><button disabled={busy||scene===0} onClick={()=>go(scene-1)}>←</button><button disabled={busy||scene===3} onClick={()=>go(scene+1)}>Next →</button></div></footer>
 <AnimatePresence>{(progress||error)&&<motion.div role="status" className={'notice '+(error?'error':'')} initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} exit={{opacity:0,y:12}}>{error||progress}{error&&<button onClick={()=>setError('')}>Dismiss</button>}</motion.div>}</AnimatePresence>
 <AnimatePresence>{dialog&&<motion.div className="modal-scrim" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onClick={()=>setDialog(null)}><motion.section role="dialog" aria-modal="true" className={'modal '+(dialog==='setup'?'setup-modal':'')} initial={{scale:.97,y:12}} animate={{scale:1,y:0}} exit={{scale:.98,y:10}} onClick={e=>e.stopPropagation()}><div className="modal-head"><h2>{dialog==='setup'?'Experiment setup':dialog==='all'?'Every runtime, one workload.':'What are we measuring?'}</h2><button onClick={()=>setDialog(null)}>Close</button></div>
 {dialog==='setup'&&<><label>Execution source<select value={draftSource} onChange={e=>setDraftSource(e.target.value as Source)}><option value="replay">Recorded CI replay</option><option value="live" disabled={!connected}>Run on this machine</option></select></label><div className="setup-grid">{setupField('rows','Rows',optRows)}{setupField('workers','Workers',[1,2,4,8,12])}{setupField('days','Filter days',[365,730,1095])}{setupField('region','Region',[-1,0,1,2,3,4,5,6,7])}{setupField('grouping','Group by',['region','category'])}{setupField('rounds','Calculation rounds',[1,8,16,32])}{setupField('repeats','Trials',[1,2,3])}</div><p className="note">{draftSource==='live'?(caps['ft-off']?'Free-threaded Python detected.':'Free-threaded Python unavailable. Restart serve.py with --free-python.'):'Recorded data — no computation.'}</p><button className="primary" onClick={applySetup}>{draftSource==='live'?'Run baseline now':'Load replay'}</button></>}
 {dialog==='all'&&<><p className="note">{Object.keys(results).length} / 7 measured · select a Python mode to inspect its animated pipeline.</p><div className="overview">{ALL.map(id=><div className="overview-row" key={id}><button disabled={isRust(id)||busy} onClick={()=>{setMode(id);setDialog(null);go(1)}}>{labels[id]}</button>{PHASES.slice(0,-1).map(p=><div key={p.id} style={{borderColor:p.color}}><span>{p.name}</span><b>{time(phase(results[id],p.id))}</b></div>)}<strong>{time(results[id]?.total)}</strong></div>)}</div>{source==='live'&&<button className="primary" disabled={busy} onClick={()=>{setDialog(null);void run(ALL)}}>Run all modes</button>}</>}
 {dialog==='guide'&&<><div className="guide-grid">{PHASES.map(p=><article key={p.id}><strong style={{color:p.color}}>{p.name}</strong><p>{p.description}</p></article>)}</div><p className="note">GC time overlaps wall-clock phases and covers only parent cyclic GC, not reference counting. Worker CPU / execute estimates average concurrency rather than lock-wait time. Compare the same free-threaded build with the GIL on and off to estimate the effect of disabling it.</p></>}
 </motion.section></motion.div>}</AnimatePresence>
 </div></div></MotionConfig>
}
createRoot(document.getElementById('root')!).render(<App/>)

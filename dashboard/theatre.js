'use strict';
const $=id=>document.getElementById(id);
const q=(s)=>document.querySelector(s);
const qa=(s)=>[...document.querySelectorAll(s)];
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const modeInfo={
 'py-thread':{title:'GIL-enabled threads',caption:'Shared row objects · GIL gate',explanation:'Threads share data, but only one executes GIL-held Python bytecode at a time.'},
 'py-process':{title:'Multiprocessing',caption:'Copy partitions · separate interpreters',explanation:'Independent interpreters run in parallel; copying, process startup and result transfer cost time.'},
 'ft-off':{title:'Free-threaded Python',caption:'Shared row objects · gate open',explanation:'Threads may execute Python simultaneously. Dynamic objects, memory management and interpreter costs remain.'}
};
const queryKeys=['rows','workers','days','region','grouping','rounds','repeats'];
let splitMode='py-seq',selectedPhase={split:'execute',comparison:'execute'},activeRuns=[];
let scene=0,arch='py-thread',light=false,live=false,busy=false,available={},sample=null,source='replay',query=null,results=new Map(),baseline=null,baselineRef=null,progressTimer=null,raceFrame=null,sceneStart=performance.now(),archChange=performance.now(),gateOpen=0,processMix=0,previousMode='py-thread';
const numeric=(e)=>e?e.total*1000:null;
const nf=v=>v==null?'—':v>=1000?(v/1000).toFixed(2)+' s':v.toFixed(v<10?2:1);
const numericOnly=v=>v==null?'—':v.toFixed(v<10?2:1);
const ms=v=>v==null?'Not measured':nf(v)+(v>=1000?'':' ms');
const get=id=>results.get(id)||null;
const ref=e=>e??null;
function resize(){const sc=Math.min(innerWidth/1600,innerHeight/900);$('stage').style.transform='translate(-50%, -50%) scale('+sc+')';}
resize();addEventListener('resize',resize);
function engineMatch(a,b){return !!(a&&b&&Array.isArray(a.counts)&&Array.isArray(b.counts)&&a.counts.length===64&&a.sums.length===64&&a.counts.every((x,i)=>x===b.counts[i])&&a.sums.every((x,i)=>x===b.sums[i]));}
function validReport(d){return d&&d.validated===true&&d.query&&Array.isArray(d.engines)&&d.engines.length>0&&d.engines.every(e=>Number.isFinite(e.total)&&e.total>=0&&e.phases&&Array.isArray(e.counts)&&Array.isArray(e.sums));}
function notify(text,error=false){const el=$('notice-overlay');el.textContent=text;el.classList.toggle('error',error);el.hidden=!text;}
function getQuery(){const obj={};for(const k of queryKeys){const val=$('setup-form').elements[k].value;obj[k]=k==='grouping'?val:Number(val);}return obj;}
function setQuery(d){for(const k of queryKeys){const f=$('setup-form').elements[k];f.value=String(d[k]);}}
function updateSetup(){const replay=$('source-select').value==='replay';for(const k of queryKeys)$('setup-form').elements[k].disabled=replay;$('apply-setup').textContent=replay?'Load replay':'Run baseline now';$('setup-note').textContent=replay?'Replay uses the original recorded CI workload; results are not recomputed.':live?'Starts Python and Rust sequentially. '+(!available['ft-off']?'Free-threaded Python is not detected; install it and restart serve.py with --free-python.':'Free-threaded Python is ready for the later comparison.'):'Start serve.py to enable live benchmarks.';}
function loadSample(d){if(!validReport(d))throw Error('Invalid sample report');sample=d;query={...d.query};results=new Map(d.engines.map(e=>[e.id,e]));baseline={py:get('py-seq'),rs:get('rust-seq')};baselineRef=baseline.py||baseline.rs;setQuery(query);}
function setSource(next){source=next;splitMode='py-seq';if(next==='replay'){if(!sample)throw Error('Recorded benchmark unavailable');loadSample(sample);}else{if(!live)throw Error('Start the local runner first');query=getQuery();results.clear();baseline=null;baselineRef=null;}
 $('source-label').textContent=source==='live'?'Local benchmark':'Recorded benchmark replay';
 $('race').textContent=source==='live'?'▶ Run Python and Rust':'▶ Replay race';
 $('arch-replay').textContent=source==='live'?'▶ Rerun architecture':'▶ Replay this mode';
 $('race-note').textContent=source==='live'?'Measured wall time · sequential runs, then scaled playback.':'Recorded CI timing · scaled playback, not a live benchmark';
 $('workload-label').textContent=Number(query.rows).toLocaleString('en-US')+' records · 64 output groups · one worker each';
 notify('');renderValues();show(0);
}
function show(n){scene=Math.max(0,Math.min(3,n));sceneStart=performance.now();qa('.scene').forEach((x,i)=>{const active=i===scene;x.classList.toggle('active',active);x.setAttribute('aria-hidden',String(!active));x.inert=!active;});qa('[data-scene]').forEach((x,i)=>{x.classList.toggle('active',i===scene);x.setAttribute('aria-current',i===scene?'step':'false');});$('prev').disabled=scene===0;$('next').disabled=scene===3;renderValues();if(scene===3)runComparison(true);}
qa('[data-scene]').forEach(x=>x.onclick=()=>show(Number(x.dataset.scene)));$('prev').onclick=()=>show(scene-1);$('next').onclick=()=>show(scene+1);$('open-pipeline').onclick=()=>show(1);
addEventListener('keydown',e=>{if($('setup-dialog').open||$('modes-dialog').open||$('phase-dialog').open||['SELECT','INPUT','TEXTAREA'].includes(e.target?.tagName))return;if(e.key==='ArrowRight'){e.preventDefault();show(scene+1);}if(e.key==='ArrowLeft'){e.preventDefault();show(scene-1);}});
$('theme').onclick=()=>{light=!light;document.body.classList.toggle('light',light);$('theme').textContent=light?'☾ Dark':'☀ Light';readPalette();};
$('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{$('fullscreen').textContent='Use browser fullscreen';}};
$('setup').onclick=()=>{if(!busy){$('source-select').value=source;if(query)setQuery(query);updateSetup();$('setup-dialog').showModal();}};
$('close-setup').onclick=()=>$('setup-dialog').close();$('source-select').onchange=updateSetup;
$('setup-form').onsubmit=async e=>{e.preventDefault();try{setSource($('source-select').value);$('setup-dialog').close();if(source==='live')await runBaseline();}catch(err){if($('setup-dialog').open)$('setup-note').textContent=err.message;else notify(err.message,true);}};
function setNumeric(id,v){const n=$(id);n.textContent=numericOnly(v);if(n.nextElementSibling?.tagName==='SMALL')n.nextElementSibling.hidden=v==null;}
function setRaceFinal(){const a=numeric(baseline?.py),b=numeric(baseline?.rs),max=Math.max(a||0,b||0,.00001);
 for(const [key,v] of [['py',a],['rs',b]]){setNumeric(key+'-num',v);$(key+'-fill').style.transition='none';$(key+'-fill').style.width=(100*(v||0)/max)+'%';$(key+'-finish').textContent=v==null?'—':'DONE';}
 $('race-gap').textContent=a!=null&&b>0?(a/b).toFixed(a/b>=10?0:1)+'×':'—';
}
function paintValues(){paintSplit();
 const e=get(arch),mode=modeInfo[arch];$('arch-title').textContent=mode.title;setNumeric('arch-time',numeric(e));$('arch-explanation').textContent=mode.explanation;$('arch-status').textContent=e?(source==='live'?'Measured on this machine':'Recorded CI measurement'):(source==='live'&&!available[arch]?'Runtime unavailable. Check setup.':'Not measured yet');
 const on=get('ft-on'),off=get('ft-off'),lastRust=get('rust-thread');paintComparisonChart();let d=on&&off&&on.total>0?(1-off.total/on.total)*100:null;
 $('final-title').replaceChildren(document.createTextNode(d==null?'Did removing the GIL ':d>=0?'Removing the GIL ':'Removing the GIL '),Object.assign(document.createElement('span'),{className:'accent',textContent:d==null?'help?':d>=0?'helped.':'did not help.'}),document.createTextNode(''));
 $('gil-delta').textContent=d==null?'—':Math.abs(d).toFixed(1)+'%';$('gil-delta-label').textContent=d==null?'Awaiting measurements':d>=0?'Less wall time':'More wall time';$('remaining-gap').textContent=off&&lastRust&&lastRust.total>0?(off.total/lastRust.total).toFixed(1)+'×':'—';
 const w=query?.workers||4;
 $('run-comparison').hidden=source!=='live';
 $('comparison-status').textContent=source==='replay'?'Recorded CI results':busy&&activeRuns.some(id=>['ft-on','ft-off','rust-thread'].includes(id))?'Benchmarking this workload…':!available['ft-off']?'Free-threaded runtime not detected. Restart with --free-python.':!available['rust-thread']?'Rust runtime not detected. Build Rust and restart.':on&&off&&lastRust?'All three modes measured on this machine.':'Preparing comparison; use Run comparison to retry.';
 $('arch-caption').textContent='Conceptual '+Math.min(w,4)+' visible lane'+(w===1?'':'s')+(w>4?' (of '+w+' workers)':'')+' · not live core telemetry.';q('#s3 .sub').textContent='Same free-threaded CPython build · '+w+' selected worker'+(w===1?'':'s');}
function renderValues(){if(!raceFrame)setRaceFinal();paintValues();}
qa('[data-arch]').forEach(b=>b.onclick=()=>{if(busy)return;previousMode=arch;arch=b.dataset.arch;archChange=performance.now();qa('[data-arch]').forEach(x=>x.classList.toggle('active',x===b));paintValues();});
function toggleBusy(flag){busy=flag;$('stage').classList.toggle('live-busy',flag);$('setup').disabled=flag;$('race').disabled=flag;$('arch-replay').disabled=flag;$('run-comparison').disabled=flag;$('run-split').disabled=flag;$('run-all').disabled=flag;qa('[data-arch],[data-split]').forEach(b=>b.disabled=flag);}
async function execute(ids){
 if(!live||!query)throw Error('Local runner not available.');
 const runnable=ids.filter(id=>available[id]);if(!runnable.length)throw Error('None of the chosen runtimes is installed.');
 if(runnable.length!==ids.length)notify('Some selected runtimes are missing; only available engines will run.');
 activeRuns=runnable;toggleBusy(true);paintValues();notify('Preparing same workload…');
 progressTimer=setInterval(async()=>{try{const r=await fetch('/api/progress');if(!r.ok)return;const p=await r.json();if(p.stage==='running'||p.stage==='validated')notify(p.label+' · trial '+p.trial+' of '+p.repeats+' · '+p.completed+' / '+p.total+' completed');else if(p.stage==='dataset')notify('Generating deterministic input…');}catch{}},400);
 try{const r=await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...query,engine_ids:runnable})});const d=await r.json();if(!r.ok)throw Error(d.error||'benchmark failed');if(!validReport(d))throw Error('Invalid measurement report');for(const e of d.engines){if(baselineRef&&!engineMatch(baselineRef,e))throw Error('Result mismatch against baseline');}for(const e of d.engines){results.set(e.id,e);}if(!baselineRef)baselineRef=d.engines[0];notify(runnable.length!==ids.length?'Partial run: missing runtime remains unmeasured.':'');return d;}
 finally{clearInterval(progressTimer);activeRuns=[];toggleBusy(false);}
}
function replayRace(){if(raceFrame)cancelAnimationFrame(raceFrame);const a=numeric(baseline?.py),b=numeric(baseline?.rs);if(a==null&&b==null){setRaceFinal();return;}const max=Math.max(a||0,b||0,.00001);const playbackScale=reduced()?0:Math.min(18,3000/max);let start=null;const completed={};$('race').disabled=true;$('race-gap').textContent='…';
 for(const [k,v] of [['py',a],['rs',b]]){$(k+'-fill').style.transition='none';$(k+'-fill').style.width='0';$(k+'-finish').textContent=v==null?'—':'RUN';setNumeric(k+'-num',v==null?null:0);}
 function frame(now){if(start===null)start=now;const elapsed=now-start;for(const [k,total] of [['py',a],['rs',b]]){if(total==null){completed[k]=true;continue;}const v=playbackScale===0?total:Math.min(total,elapsed/playbackScale);setNumeric(k+'-num',v);$(k+'-fill').style.width=(100*v/max)+'%';if(v>=total){completed[k]=true;$(k+'-finish').textContent='DONE';}}
 if(completed.py&&completed.rs){raceFrame=null;setRaceFinal();$('race').disabled=false;}else raceFrame=requestAnimationFrame(frame);}
 raceFrame=requestAnimationFrame(frame);}
async function runBaseline(){await execute(['py-seq','rust-seq']);baseline={py:get('py-seq'),rs:get('rust-seq')};paintValues();replayRace();}
 $('race').onclick=async()=>{if(busy)return;try{if(source==='live')await runBaseline();else replayRace();}catch(e){notify(e.message,true);}};
 async function runComparison(onlyMissing=false){if(busy||source!=='live')return;const ids=['ft-on','ft-off','rust-thread'].filter(id=>!onlyMissing||(!get(id)&&available[id]));if(!ids.length)return;try{await execute(ids);paintValues();}catch(e){paintValues();notify(e.message,true);}}
 $('run-comparison').onclick=()=>runComparison(false);

$('arch-replay').onclick=async()=>{if(busy)return;try{if(source==='live'){if(!baseline)throw Error('Run the sequential baseline first.');const selected=arch;const ids=[selected,'rust-thread'];if(selected==='ft-off')ids.push('ft-on');await execute(ids);paintValues();}else{archChange=performance.now();paintValues();}}catch(e){notify(e.message,true);}};
/* Focused wall-time inspector, using the same validated representative trial. */
const splitModes={
 'py-seq':'Python · Sequential','py-thread':'Python · GIL threads','py-process':'Python · Processes',
 'ft-on':'Python FT · GIL on','ft-off':'Python FT · GIL off','rust-seq':'Rust · Sequential','rust-thread':'Rust · Threads'
};
const phaseDefs=[
 ['read','Read','#87999f','Read the exact same binary input file.'],
 ['convert','Decode','#b5a1c8','Decode binary fields and materialise Python tuples and ints or Rust inline typed rows.'],
 ['prepare','Prepare','#c5aa76','Partition input and prepare worker/executor structures.'],
 ['execute','Execute','#8fb4bc','Dispatch work, filter, calculate, group, aggregate and receive partial results. Process IPC is included.'],
 ['shutdown','Shutdown','#c6947e','Wait for and release worker pools.'],
 ['merge','Merge','#93b19b','Combine the partial group counts and sums.'],
 ['cleanup','Cleanup','#7a8b9c','Release materialised rows and input buffers. Includes relevant object destruction.'],
 ['other','Other','#a0a6a1','Residual wall time: total minus the measured phases.']
];
const pairedRust=()=>splitMode==='py-seq'?'rust-seq':'rust-thread';
function make(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
function phaseValue(e,id){if(!e)return null;if(id==='other')return Math.max(0,e.total-phaseDefs.slice(0,-1).reduce((a,[k])=>a+(e.phases[k]||0),0));return e.phases[id]??null;}
function compactMs(s){if(s==null)return '—';const v=s*1000;return v===0?'0':v<.01?'<0.01':v<10?v.toFixed(2):v<1000?v.toFixed(1):v.toLocaleString('en-US',{maximumFractionDigits:0});}
function modeStatus(id){return activeRuns.includes(id)?'Measuring…':get(id)?'Measured':source==='live'&&!available[id]?'Runtime unavailable':'Not measured';}
function phaseKey(def){const el=make('i','phase-key');el.style.setProperty('--phase',def[2]);return el;}
function setupPhaseUI(){
 for(const def of phaseDefs){const item=make('span');item.append(phaseKey(def),document.createTextNode(def[1]));$('mode-legend').append(item);const article=make('article');const label=make('strong');label.append(phaseKey(def),document.createTextNode(def[1]));article.append(label,make('p','',def[3]));$('phase-guide-grid').append(article);}
}
setupPhaseUI();
function selectSplit(id){splitMode=id;paintSplit();runSplit(true);}
function paintSplit(){
 const py=get(splitMode),rsId=pairedRust(),rs=get(rsId),worker=query?.workers||4;
 qa('[data-split]').forEach(b=>{const active=b.dataset.split===splitMode;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
 $('run-split').hidden=source!=='live';$('run-all').hidden=source!=='live';
 $('split-context-label').textContent=splitModes[splitMode]+'  /  '+splitModes[rsId]+' · '+(splitMode==='py-seq'?'1 worker each':worker+' workers each');
 $('split-validation').textContent=py&&rs&&engineMatch(py,rs)?'Identical aggregate results':py||rs?'Partial measurement':'Not measured';
 paintPhaseChart('split-chart','split',[[splitMode,'Python','py'],[rsId,'Rust','rs']]);
 const seq=get('py-seq');let delta=py&&seq&&seq.total>0?(1-py.total/seq.total)*100:null;
 $('split-delta').textContent=splitMode==='py-seq'?(py?'Baseline':'Not measured'):delta==null?'Not measured':Math.abs(delta).toFixed(1)+'% '+(delta>=0?'less time':'more time');
 const cpu=py&&Array.isArray(py.worker_cpu)&&py.phases.execute>0?py.worker_cpu.reduce((a,b)=>a+b,0)/py.phases.execute:null;
 $('split-cpu').textContent=cpu==null?'—':cpu.toFixed(2)+'× avg. cores';
 $('split-gc').textContent=py?.parent_gc_seconds==null?'—':compactMs(py.parent_gc_seconds)+' ms · '+py.parent_gc_events+' event'+(py.parent_gc_events===1?'':'s');
 const missing=[splitMode,rsId].filter(id=>source==='live'&&!available[id]);
 $('split-status').textContent=missing.length?missing.map(id=>splitModes[id]).join(' and ')+' unavailable. Check runtime setup.':!py||!rs?(busy?'Measuring the selected architecture…':'Run pair to measure the selected architecture. No replay numbers are substituted.'):'GC overlaps measured phases. Execute includes dispatch, computation and result transfer.';
 paintModes();
}
function paintPhaseChart(containerId,chartKey,items){
 const target=$(containerId),phase=selectedPhase[chartKey],def=phaseDefs.find(p=>p[0]===phase);
 const entries=items.map(([id,label,cls])=>({id,label,cls,e:get(id)}));
 const max=Math.max(...entries.map(v=>v.e?.total||0),.000001);
 const legend=make('div','phase-legend-buttons');
 for(const p of phaseDefs){
  const b=make('button',p[0]===phase?'active':'');b.type='button';b.dataset.phase=p[0];b.setAttribute('aria-pressed',String(p[0]===phase));b.append(phaseKey(p),document.createTextNode(p[1]));b.title=p[3];
  b.onclick=()=>{selectedPhase[chartKey]=p[0];paintPhaseChart(containerId,chartKey,items);target.querySelector('[data-phase="'+p[0]+'"]').focus();};legend.append(b);
 }
 legend.append(make('span','timeline-caption','Same time scale · ms'));
 const rows=entries.map(({id,label,cls,e})=>{
  const row=make('div','phase-timeline');row.dataset.mode=id;
  const name=make('div','timeline-name '+cls,label);
  const track=make('div','timeline-track'+(e?'':' empty'));track.setAttribute('role','img');
  if(e){
   for(const p of phaseDefs){const value=phaseValue(e,p[0]);if(!value)continue;const segment=make('span','timeline-segment');segment.dataset.stage=p[0];segment.style.setProperty('--phase',p[2]);segment.style.setProperty('--width',(100*value/max)+'%');segment.title=p[1]+': '+compactMs(value)+' ms';track.append(segment);}
   track.setAttribute('aria-label',label+': '+phaseDefs.map(p=>p[1]+' '+compactMs(phaseValue(e,p[0]))+' ms').join(', '));
  }else{track.textContent=modeStatus(id);track.setAttribute('aria-label',label+': '+modeStatus(id));}
  const total=make('div','timeline-total',compactMs(e?.total));if(e)total.append(make('small','','ms'));row.append(name,track,total);return row;
 });
 const phaseMax=Math.max(...entries.map(v=>phaseValue(v.e,phase)||0),.000001);
 const zoom=make('div','stage-zoom'),heading=make('div','zoom-heading');
 heading.append(make('span','','Selected phase · zoom'),make('strong','',def[1]));
 const values=make('div','zoom-values');values.style.setProperty('--count',entries.length);
 for(const {label,e} of entries){const v=phaseValue(e,phase),col=make('div','zoom-value'),line=make('div','zoom-label'),bar=make('div','zoom-track'),fill=make('span');
  line.append(make('span','',label),make('strong','',v==null?'—':compactMs(v)+' ms'));
  fill.style.setProperty('--phase',def[2]);fill.style.setProperty('--width',(100*(v||0)/phaseMax)+'%');bar.append(fill);col.append(line,bar);values.append(col);}
 zoom.append(heading,values);target.replaceChildren(legend,...rows,zoom);
}
function paintComparisonChart(){const w=query?.workers||4;paintPhaseChart('comparison-chart','comparison',[['ft-on','GIL enabled','py'],['ft-off','GIL disabled','accent'],['rust-thread','Rust · '+w+' workers','rs']]);}
function paintModes(){
 const max=Math.max(...Object.keys(splitModes).map(id=>get(id)?.total||0),.000001),seq=get('py-seq');
 const rows=Object.entries(splitModes).map(([id,label])=>{
  const e=get(id),row=make('div','mode-row'),isPy=!id.startsWith('rust-'),name=make(isPy?'button':'span','mode-name '+(isPy?'py':'rs'),label);
  if(isPy)name.onclick=()=>{$('modes-dialog').close();selectSplit(id);};
  const track=make('div','mode-track'+(e?'':' empty'));
  if(e){for(const def of phaseDefs){const v=phaseValue(e,def[0]);if(!v)continue;const segment=make('span');segment.style.width=(100*v/max)+'%';segment.style.setProperty('--phase',def[2]);segment.title=def[1]+': '+compactMs(v)+' ms';track.append(segment);}track.setAttribute('aria-label',label+' phase breakdown: '+phaseDefs.map(def=>def[1]+' '+compactMs(phaseValue(e,def[0]))+' ms').join(', '));}
  else track.textContent=modeStatus(id);
  const total=make('div','mode-total',e?compactMs(e.total)+' ms':'—');let d=e&&seq&&seq.total>0?(1-e.total/seq.total)*100:null;
  const delta=make('span','mode-delta',id==='py-seq'?(e?'Baseline':'—'):d==null?'—':Math.abs(d).toFixed(1)+'% '+(d>=0?'less':'more')+' time');
  row.append(name,track,total,delta);return row;
 });$('mode-bars').replaceChildren(...rows);
 const n=Object.keys(splitModes).filter(id=>get(id)).length;
 $('modes-status').textContent=n+' / 7 modes measured · % relative to Python sequential. Select a Python variation for exact stage timings.';
}
qa('[data-split]').forEach(b=>b.onclick=()=>{if(!busy)selectSplit(b.dataset.split);});
$('arch-split').onclick=()=>{selectSplit(arch);show(1);};
$('all-modes').onclick=()=>{paintModes();$('modes-dialog').showModal();};
$('close-modes').onclick=()=>$('modes-dialog').close();
$('phase-info').onclick=()=>$('phase-dialog').showModal();
$('close-phase').onclick=()=>$('phase-dialog').close();$('final-guide').onclick=()=>$('phase-dialog').showModal();
async function runSplit(onlyMissing=false){if(busy||source!=='live')return;const id=splitMode,ids=[id,pairedRust()].filter(k=>!onlyMissing||(!get(k)&&available[k]));if(!ids.length)return;try{await execute(ids);if(id==='py-seq')baseline={py:get('py-seq'),rs:get('rust-seq')};renderValues();}catch(e){renderValues();notify(e.message,true);}}
$('run-split').onclick=()=>runSplit(false);

$('run-all').onclick=async()=>{if(busy||source!=='live')return;$('modes-dialog').close();try{await execute(Object.keys(splitModes));baseline={py:get('py-seq'),rs:get('rust-seq')};renderValues();if(scene===1)$('modes-dialog').showModal();}catch(e){notify(e.message,true);}};
/* Conceptual animation renderer. The timing labels are instrumented results; animation is deliberately schematic. */
const colors={};function readPalette(){const css=getComputedStyle(document.body);for(const [k,v] of Object.entries({ink:'--ink',muted:'--muted',blue:'--blue',orange:'--orange',purple:'--purple',mint:'--mint',line:'--line',panel:'--panel',bg:'--bg'}))colors[k]=css.getPropertyValue(v).trim();}
readPalette();
const contexts={};
for(const id of ['pipeline','architecture-canvas']){const c=$(id),w=Number(c.getAttribute('width')),h=Number(c.getAttribute('height'));c.width=w*2;c.height=h*2;const x=c.getContext('2d');x.scale(2,2);contexts[id]={x,w,h};}
function rect(x,a,b,w,h,r,fill,stroke){x.beginPath();if(x.roundRect)x.roundRect(a,b,w,h,r);else x.rect(a,b,w,h);if(fill){x.fillStyle=fill;x.fill();}if(stroke){x.strokeStyle=stroke;x.lineWidth=1.4;x.stroke();}}
function txt(x,t,a,b,size=25,color=colors.ink,weight=700,align='left'){x.font=weight+' '+size+'px Manrope, sans-serif';x.textAlign=align;x.textBaseline='middle';x.fillStyle=color;x.fillText(t,a,b);}
function line(x,a,b,c,d,color=colors.line,width=1.6){x.beginPath();x.moveTo(a,b);x.lineTo(c,d);x.strokeStyle=color;x.lineWidth=width;x.stroke();}
function dot(x,a,b,r,c,alpha=1){x.globalAlpha=alpha;x.beginPath();x.arc(a,b,r,0,2*Math.PI);x.fillStyle=c;x.fill();x.globalAlpha=1;}
function alpha(x,v,fn){x.save();x.globalAlpha=v;fn();x.restore();}
function drawRowPacket(x,cx,cy,color,form){
 const w=form==='object'?41:form==='packed'?36:31,h=form==='object'?27:19;
 rect(x,cx-w/2,cy-h/2,w,h,5,colors.panel,color);if(form==='object'){rect(x,cx-w/2+3,cy-h/2+3,8,h-6,2,color,null);line(x,cx-4,cy-4,cx+w/2-6,cy-4,color,1.4);line(x,cx-4,cy+4,cx+w/2-9,cy+4,color,1.4);}
 else for(let j=0;j<4;j++)rect(x,cx-w/2+4+j*(w-6)/4,cy-4,4,8,1.4,color,null);
}
function pipelineRow(x,y,id,color,t){
 const e=get(id==='rs'?pairedRust():splitMode),decode=e?.phases.convert,execute=e?.phases.execute,rs=id==='rs';
 const xs=[274,554,940,1305],cy=y+66;
 txt(x,id==='py'?'Python':'Rust',26,y+19,28,color,700);
 txt(x,'Raw records',xs[0],y+19,24,colors.muted,700,'center');
 txt(x,rs?'Decode typed rows':'Decode / objects',xs[1],y+19,25,colors.ink,700,'center');
 txt(x,'Compute / dispatch',xs[2],y+19,25,colors.ink,700,'center');
 txt(x,'64 groups',xs[3],y+19,24,colors.muted,700,'center');
 line(x,160,cy,1365,cy,colors.line,2);
 for(const [cx,w] of [[xs[0],145],[xs[1],245],[xs[2],250],[xs[3],172]])rect(x,cx-w/2,cy-27,w,54,13,colors.bg,colors.line);
 // Raw bytes, object metadata or typed representation, execution waves and group totals are clearly distinct.
 for(let j=0;j<6;j++){const bx=xs[0]-52+j*18;rect(x,bx,cy-17,13,11,2,colors.line,null);rect(x,bx,cy+2,13,11,2,color,null);}
 for(let j=0;j<3;j++)drawRowPacket(x,xs[1]-70+j*70,cy,rs?color:colors.purple,rs?'packed':'object');
 for(let j=0;j<4;j++){const px=xs[2]-82+j*55;rect(x,px,cy-15,32,30,5,colors.panel,colors.line);line(x,px+7,cy,px+25,cy,color,2);if(!reduced()){const wave=(Math.sin(t*2.2-j*.8)+1)/2;alpha(x,.15+.55*wave,()=>rect(x,px+3,cy-12,26,24,4,color,null));}}
 for(let j=0;j<5;j++){const ht=[13,24,17,29,21][j];rect(x,xs[3]-54+j*24,cy+18-ht,17,ht,3,colors.mint,null);}
 // A travelling packet visibly changes from raw bytes to object/packed data after the decode stage.
 const phase=reduced()?.45:((t/(rs?2.7:5.2))%1);
 for(let i=0;i<5;i++){let u=(phase+i*.19)%1;let px=170+u*1200;
  const inBox=(Math.abs(px-xs[0])<78||Math.abs(px-xs[1])<128||Math.abs(px-xs[2])<130||Math.abs(px-xs[3])<91);
  if(inBox)continue;
  drawRowPacket(x,px,cy,px>xs[1]&&!rs?colors.purple:color,px<xs[1]?'raw':rs?'packed':'object');
 }
 txt(x,decode==null?'Not measured':ms(decode*1000),xs[1],y+112,28,rs?color:colors.purple,700,'center');
 txt(x,execute==null?'Not measured':ms(execute*1000),xs[2],y+112,28,color,700,'center');
}
function drawPipeline(t){const {x,w,h}=contexts.pipeline;x.clearRect(0,0,w,h);pipelineRow(x,1,'py',colors.blue,t);line(x,24,134,w-24,134,colors.line,1);pipelineRow(x,135,'rs',colors.orange,t);}
function architectureFrame(t,dt){
 const {x,w,h}=contexts['architecture-canvas'];x.clearRect(0,0,w,h);
 const n=Math.min(4,query?.workers||4);const ys=Array.from({length:n},(_,i)=>79+i*(249/Math.max(1,n-1)));
 const target=arch==='py-thread'?0:1,procTarget=arch==='py-process'?1:0;const k=reduced()?1:Math.min(1,dt*3.8);gateOpen+=(target-gateOpen)*k;processMix+=(procTarget-processMix)*k;
 const active=Math.floor(t/.85)%n,gateX=400,sourceX=55,splitX=180,workerX=627,outX=877;
 txt(x,arch==='py-process'?'Separate interpreters':arch==='ft-off'?'Shared memory · gate open':'Shared memory · GIL gate',w/2,25,26,colors.ink,700,'center');
 const mid=ys.reduce((a,b)=>a+b,0)/n;
 rect(x,12,mid-32,87,64,13,colors.panel,colors.line);txt(x,'input',55,mid,18,colors.muted,700,'center');
 rect(x,842,mid-32,82,64,13,colors.panel,colors.line);txt(x,'merge',883,mid,18,colors.mint,700,'center');
 line(x,99,mid,splitX,mid,colors.line,2);
 line(x,splitX,ys[0],splitX,ys[n-1],colors.line,2);
 line(x,820,ys[0],820,ys[n-1],colors.line,2);
 line(x,820,mid,outX-35,mid,colors.line,2);
 for(let i=0;i<n;i++){
  const y=ys[i],isActive=arch!=='py-thread'||i===active;
  line(x,splitX,y,820,y,colors.line,2);
  alpha(x,.22+.78*gateOpen,()=>{if(arch==='py-process')rect(x,446,y-28,355,56,10,colors.panel,colors.purple);});
  if(!isActive&&gateOpen<.7){for(let j=0;j<4;j++)drawRowPacket(x,gateX-24-j*47,y,colors.blue,'object');}
  else {for(let j=0;j<5;j++){const u=((t*.34+j*.19+i*.12)%1);const px=splitX+u*(workerX-splitX);drawRowPacket(x,px,y,arch==='py-process'?colors.purple:colors.blue,'object');}
    for(let j=0;j<3;j++){const u=((t*.55+j*.3+i*.07)%1);dot(x,workerX+u*190,y,4.6,colors.mint,.65+.35*Math.sin(u*Math.PI));}}
  rect(x,workerX,y-26,161,52,12,colors.panel,isActive?colors.mint:colors.line);
  txt(x,(arch==='py-process'?'Process ':'Worker ')+(i+1),workerX+80,y-7,19,isActive?colors.mint:colors.muted,700,'center');
  txt(x,isActive?'computing':'waiting',workerX+80,y+13,15,colors.muted,400,'center');
 }
 // Gate panels shrink away continuously as shared-memory parallelism becomes possible.
 if(gateOpen<.98){const gateH=(ys[n-1]-ys[0]+32)*(1-gateOpen);const gy=(ys[0]+ys[n-1])/2;alpha(x,1-gateOpen,()=>{rect(x,gateX-8,gy-gateH/2-12,16,gateH+24,8,colors.orange,null);for(let i=0;i<n;i++)if(i===active){rect(x,gateX-14,ys[i]-17,28,34,7,colors.bg,colors.mint);dot(x,gateX,ys[i],7,colors.mint);}});}
 if(arch==='py-process'){alpha(x,processMix,()=>txt(x,'copy / IPC',gateX,55,18,colors.purple,700,'center'));}
 else txt(x,arch==='ft-off'?'no GIL gate':'GIL',gateX,55,19,arch==='ft-off'?colors.mint:colors.orange,700,'center');
}
let last=performance.now();
function animate(now){const dt=Math.min(.08,(now-last)/1000);last=now;const t=reduced()?1:now/1000;if(scene===1)drawPipeline(t);if(scene===2)architectureFrame(reduced()?1:Math.max(0,(now-archChange)/1000),dt);requestAnimationFrame(animate);}
requestAnimationFrame(animate);
(async()=>{
 try{const embedded=$('embedded-sample');const d=embedded?JSON.parse(embedded.textContent):await (await fetch('sample.json')).json();loadSample(d);setSource('replay');}catch(e){notify('Recorded sample unavailable: '+e.message,true);}
 if(!$('embedded-sample'))try{const r=await fetch('/api/status');if(r.ok){const d=await r.json();live=d.available===true;available=d.engines||{};}}catch{}
 $('source-select').querySelector('[value="live"]').disabled=!live;
 if(live)$('source-label').textContent='Replay · local runner ready';
 updateSetup();
})();

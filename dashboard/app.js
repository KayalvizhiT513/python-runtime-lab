'use strict';
const $=id=>document.getElementById(id);
const el=(tag,cls,txt)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(txt!==undefined&&txt!==null)x.textContent=txt;return x;};
const num=n=>Number(n).toLocaleString('en-US');
const time=s=>s==null?'—':s>=1?s.toFixed(2)+' s':(s*1000).toFixed(s<.01?2:1)+' ms';
const ratio=(a,b)=>a!=null&&b!=null&&b>0?(a/b).toFixed(2)+'×':'—';
const modes={
 'py-seq':{name:'Sequential',family:'Python',desc:'One thread processes every row. Python object handling and interpreter work remain in the loop.',lane:'plain'},
 'py-thread':{name:'GIL-enabled threads',family:'Python',desc:'Threads share objects, but only one can execute Python bytecode at a time. This is a conceptual schedule.',lane:'gated'},
 'py-process':{name:'Multiprocessing',family:'Python',desc:'Separate Python interpreters can run in parallel. Partition copies, pickling, process startup and result transfer add work.',lane:'process'},
 'ft-off':{name:'Free-threaded (GIL off)',family:'Python',desc:'Threads can execute Python code in parallel in one process. Dynamic objects, interpretation and synchronisation still remain.',lane:'free'},
 'ft-on':{name:'Free-threaded build (GIL on)',family:'Python',desc:'The same free-threaded binary with GIL enabled, used as a controlled reference.',lane:'gated'},
 'rust-seq':{name:'Sequential',family:'Rust',desc:'One thread repeatedly executes compiled operations directly on fixed-width numeric fields.',lane:'plain'},
 'rust-thread':{name:'Native threads',family:'Rust',desc:'Threads process disjoint slices of the same typed data and merge their independent aggregates.',lane:'plain'}
};
const phases=[
 {id:'read',name:'Read input',color:'#91a0b5',desc:'Read the shared binary dataset.'},
 {id:'convert',name:'Decode / materialise',color:'#9472d1',desc:'Python: tuples + integer objects. Rust: inline u32 fields. Includes binary decoding.'},
 {id:'prepare',name:'Prepare workers',color:'#ebba66',desc:'Partition data and initialise executor structures.'},
 {id:'execute',name:'Compute / dispatch',color:'#4089d0',desc:'Filter, calculate, group and aggregate. Includes dispatch, process IPC and returned results.'},
 {id:'shutdown',name:'Shutdown workers',color:'#e08b75',desc:'Wait for and release worker pools.'},
 {id:'merge',name:'Merge results',color:'#44a98a',desc:'Combine partial sums and counts.'},
 {id:'cleanup',name:'Release data',color:'#667b97',desc:'Release input buffers and materialised rows.'},
 {id:'other',name:'Other overhead',color:'#c8d0dc',desc:'Measured total minus the instrumented stages.'}
];
let live=false, caps={}, replayData=null, replayLabel='', runs=[], busy=false, poll=null;
const current=()=>runs.at(-1);
const baseline=()=>runs[0];
const selected=family=>document.querySelector('input[name="'+family+'-mode"]:checked').value;
const queryFields=['rows','days','region','grouping','rounds','repeats'];
function query(){
 const q={};for(const k of queryFields){const v=$('workload').elements[k].value;q[k]=k==='grouping'?v:Number(v);}
 q.workers=Number($('workers').value);return q;
}
function setQuery(q){
 for(const k of queryFields){
  const field=$('workload').elements[k],v=String(q[k]);
  if(![...field.options].some(x=>x.value===v)){field.append(new Option(k==='rows'?num(v):v,v));}
  field.value=v;
 }
 const w=String(q.workers);
 if(![...$('workers').options].some(x=>x.value===w))$('workers').append(new Option(w,w));
 $('workers').value=w;
}
function setMode(family,id){const input=document.querySelector('input[name="'+family+'-mode"][value="'+id+'"]');if(input)input.checked=true;}
function updateFlow(){
 const q=query();$('flow-input').textContent=num(q.rows)+' records';$('flow-filter').textContent='Day < '+q.days;
 $('flow-region').textContent=q.region===-1?'All regions':'Region '+q.region;
 $('flow-rounds').textContent=q.rounds+' rounds / row';$('flow-group').textContent=q.grouping==='region'?'Region → Category':'Category → Region';
}
function architecture(id,root){
 const mode=modes[id],n=id.endsWith('-seq')?1:Math.max(1,Number($('workers').value)),shown=Math.min(n,6);
 const flow=el('div','arch-flow');
 const a=el('div','data-block');a.append(el('strong','',mode.family==='Python'?'Objects':'u32 rows'),document.createTextNode(mode.family==='Python'?'tuple data':'typed data'));
 const lanes=el('div','lane-area');
 for(let i=0;i<shown;i++){
  const row=el('div','worker-lane');const name=el('label','',mode.lane==='process'?'P'+(i+1):'T'+(i+1));
  const track=el('div','lane-track');const b=el('span','lane-block '+mode.lane);
  if(mode.lane==='gated'){b.style.width=(100/shown)+'%';b.style.setProperty('--offset',(i*100/shown)+'%');}
  track.append(b);row.append(name,track);lanes.append(row);
 }
 if(n>shown)lanes.append(el('span','lane-more','+'+(n-shown)+' workers'));
 const out=el('div','data-block out');out.append(el('strong','','Σ'),document.createTextNode('64 groups'));
 flow.append(a,el('span','arr','→'),lanes,el('span','arr','→'),out);
 const label=mode.lane==='gated'?'GIL constrains simultaneous Python bytecode':mode.lane==='process'?'Separate processes with transfer overhead':mode.lane==='free'?'Parallel Python threads':n===1?'Single execution lane':'Parallel native threads';
 root.replaceChildren(flow,el('div','lane-caption',label+' · conceptual'));
}
function activeCaps(){
 if(replayData)return Object.fromEntries(replayData.engines.map(e=>[e.id,true]));
 return caps;
}
function syncControls(){
 const a=activeCaps();
 for(const input of document.querySelectorAll('input[name$="-mode"]')){
  // Leave unavailable runtime visible and selectable during live mode so the reason is apparent.
  input.disabled=busy;
  const note=input.closest('.choice').querySelector('small');
  if(!note.dataset.original)note.dataset.original=note.textContent;
  note.textContent=note.dataset.original+(a[input.value]===false||replayData&&!a[input.value]?' · unavailable':'');
 }
 const py=selected('python'),rs=selected('rust');
 architecture(py,$('py-arch'));architecture(rs,$('rust-arch'));
 $('py-explain').textContent=modes[py].desc;$('rust-explain').textContent=modes[rs].desc;
 const status=(id,mode)=>{const x=$(id),v=a[mode];x.className='runtime-status '+(v?'ready':v===false||replayData?'missing':'');x.textContent=v?'Ready':v===false||replayData?'Unavailable':'Not connected';};
 status('py-availability',py);status('rust-availability',rs);
 const locked=runs.length>0||!!replayData;
 for(const k of queryFields)$('workload').elements[k].disabled=locked||busy;
 $('workers').disabled=busy||!!replayData;
 $('lock-note').textContent=locked?'Workload locked for a fair comparison':'Identical input for both engines';
 $('run').disabled=busy||(!live&&!replayData)||(!a[py]&&!a[rs]);
 $('run').replaceChildren(el('span','play','▶'),document.createTextNode(busy?' Running…':replayData?(runs.length?' Replay architecture':' Replay comparison'):(runs.length?' Rerun & compare':' Run both engines')));
 $('run-heading').textContent=runs.length?'Change the architecture and rerun':replayData?'Replay recorded measurements':'Run the same logic in both languages';
 $('run-note').textContent=replayData?'Replay uses previously measured results, not a new computation. Missing engines remain unavailable.':runs.length?'The original workload and baseline are retained. Change the runtime mode or number of workers.':'The first run establishes your baseline. Engines run one after the other to avoid CPU contention.';
 $('replay').textContent=replayData?'Exit replay':'Replay sample';
 $('replay').disabled=busy;$('reset').disabled=busy;$('import').disabled=busy;
 $('export').disabled=!current()||busy;
 updateFlow();
}
function showNotice(s,error=false){$('notice').hidden=!s;$('notice').textContent=s||'';$('notice').classList.toggle('error',error);}
function clearExperiment(){runs=[];$('result-content').hidden=true;$('empty').hidden=false;$('progress').hidden=true;showNotice('');syncControls();}
function phaseValue(e,id){
 if(!e)return null;
 if(id==='other')return Math.max(0,e.total-phases.slice(0,-1).reduce((s,p)=>s+e.phases[p.id],0));
 return e.phases[id];
}
function valid(d){
 return !!(d&&d.kind==='measured'&&d.schema_version===1&&d.validated===true&&d.query&&queryFields.every(k=>k==='grouping'?['region','category'].includes(d.query[k]):Number.isFinite(d.query[k]))&&Number.isFinite(d.query.workers)&&d.machine&&typeof d.created_at==='string'&&Array.isArray(d.engines)&&d.engines.length&&d.engines.every(e=>modes[e.id]&&Number.isFinite(e.total)&&e.total>=0&&Number.isFinite(e.median_total)&&e.phases&&phases.slice(0,-1).every(p=>Number.isFinite(e.phases[p.id])&&e.phases[p.id]>=0)&&Array.isArray(e.counts)&&e.counts.length===64&&Array.isArray(e.sums)&&e.sums.length===64));
}
const get=(d,id)=>d.engines.find(e=>e.id===id)||null;
function equivalent(a,b){return a&&b&&a.counts.every((x,i)=>x===b.counts[i])&&a.sums.every((x,i)=>x===b.sums[i]);}
function representative(entry){return entry.py||entry.rs;}
function addRun(data,pyId,rsId,source){
 if(!valid(data))throw new Error('Invalid or unsupported measured benchmark report.');
 const py=get(data,pyId),rs=get(data,rsId);
 if(!py&&!rs)throw new Error('Neither selected architecture was measured.');
 const entry={data,py,rs,pyId,rsId,source};
 if(baseline()){
  const base=baseline();
  if(queryFields.some(k=>k!=='repeats'&&base.data.query[k]!==data.query[k]))throw new Error('Workload changed. Start a new experiment.');
  if(!equivalent(representative(base),representative(entry)))throw new Error('Result mismatch with baseline; comparison rejected.');
 }
 if(py&&rs&&!equivalent(py,rs))throw new Error('Python and Rust result mismatch; comparison rejected.');
 runs.push(entry);render();syncControls();
 const missing=[!py?'Python':null,!rs?'Rust':null].filter(Boolean);
 if(missing.length)showNotice(missing.join(' and ')+' not measured for this selection. '+(Object.values(data.skipped||{}).join(' ')||'No recorded result for this mode.'));
 else showNotice('');
}
function render(){
 const entry=current();if(!entry)return;
 $('empty').hidden=true;$('result-content').hidden=false;
 const {data,py,rs}=entry;
 $('validation').classList.toggle('warn',!py||!rs);
 $('validation').textContent=py&&rs?'✓ 64 group results match':'Partial result · one engine measured';
 $('result-source').textContent=entry.source+' · '+(data.machine.architecture||'')+' · '+data.query.repeats+' trial(s)';
 $('result-workload').textContent=num(data.query.rows)+' rows · '+num(data.matched_records)+' matched';
 $('result-cards').replaceChildren(resultCard(entry,'py'),resultCard(entry,'rs'));
 const verdict=$('verdict');verdict.hidden=!(py&&rs);
 if(py&&rs){
  const rustWins=rs.total<py.total, faster=rustWins?rs:py, slower=rustWins?py:rs;
  $('verdict-title').textContent=(rustWins?'Rust':py.total===rs.total?'Both engines':'Python')+(py.total===rs.total?' tied':' was '+ratio(slower.total,faster.total)+' faster');
  $('verdict-detail').textContent=time(Math.abs(py.total-rs.total))+' difference in total wall time on this run.';
 }
 renderBreakdown(entry);renderMetrics(entry);renderImprovement();renderHistory();
}
function changeText(before,after){
 if(!before||!after||before.total<=0)return null;
 const delta=(after.total/before.total-1)*100;
 const cls=Math.abs(delta)<.05?'same':delta>0?'slower':'';
 return {text:Math.abs(delta)<.05?'No measured change':Math.abs(delta).toFixed(1)+'% '+(delta>0?'slower':'less time'),cls};
}
function resultCard(entry,key){
 const e=entry[key],id=entry[key+'Id'],family=key==='py'?'Python':'Rust';
 const root=el('article','result-card panel '+(key==='rs'?'rust':''));
 const top=el('div','result-top'),name=el('div');name.append(el('h3','',family+' · '+modes[id].name),el('small','',e?e.runtime+' · '+e.workers+' worker(s)':'Selected mode not measured'));top.append(name);
 const change=runs.length>1?changeText(baseline()[key],e):null;
 if(change)top.append(el('span','change '+change.cls,change.text+' vs baseline'));
 root.append(top);
 const total=el('div','total');total.append(el('strong','',e?time(e.total):'—'),el('span','',e?'total wall time':'Unavailable'));root.append(total);
 if(!e){root.append(el('div','largest','Install the runtime or import a measured report for this architecture.'));return root;}
 const sub=el('div','result-sub');sub.append(el('span','','Median '+time(e.median_total)),el('span','','Range '+time(e.min_total)+' – '+time(e.max_total)));root.append(sub);
 const strip=el('div','phase-strip');appendSegments(strip,e,Math.max(e.total,.0000001));root.append(strip);
 const biggest=phases.reduce((a,b)=>phaseValue(e,a.id)>phaseValue(e,b.id)?a:b);
 root.append(el('div','largest','Largest stage: '+biggest.name+' · '+time(phaseValue(e,biggest.id))+' ('+(e.total?100*phaseValue(e,biggest.id)/e.total:0).toFixed(1)+'%)'));
 return root;
}
function appendSegments(track,e,max){
 for(const p of phases){const v=phaseValue(e,p.id);if(!v)continue;const segment=el('span','segment');segment.style.width=(100*v/max)+'%';segment.style.background=p.color;segment.title=p.name+': '+time(v);track.append(segment);}
}
function renderBreakdown(entry){
 const {py,rs}=entry;const max=Math.max(py?.total||0,rs?.total||0,.0000001);
 $('split-legend').replaceChildren(...phases.map(p=>{const l=el('span'),i=el('i');i.style.background=p.color;l.append(i,document.createTextNode(p.name));return l;}));
 $('compare-bars').replaceChildren(...[['Python',py],['Rust',rs]].map(([name,e])=>{const row=el('div','bar-row'),label=el('div','name',name),track=el('div','bar-track');label.append(el('small','',e?modes[e.id].name:'Not measured'));if(e)appendSegments(track,e,max);row.append(label,track,el('span','bar-num',time(e?.total)));return row;}));
 $('compare-axis').replaceChildren(...[0,.25,.5,.75,1].map(f=>el('span','',time(max*f))));
 $('stage-table').replaceChildren(...[...phases,{id:'total',name:'Total wall time',desc:'Representative measured trial nearest the median.',color:'#172334'}].map(p=>{
  const tr=el('tr'),name=el('td'),swatch=el('i','swatch');swatch.style.background=p.color;name.append(swatch,el('strong','',p.name),el('small','',p.desc));tr.append(name);
  const a=p.id==='total'?py?.total:phaseValue(py,p.id),b=p.id==='total'?rs?.total:phaseValue(rs,p.id);
  for(const v of [time(a),time(b),ratio(a,b)]){const td=el('td');td.append(el('b','',v));tr.append(td);}return tr;
 }));
}
function metric(parent,label,value){const row=el('div','metric-line');row.append(el('span','',label),el('strong','',value));parent.append(row);}
function renderMetrics(entry){
 const {py,rs,data}=entry,g=$('gil-detail'),m=$('memory-detail');g.replaceChildren();m.replaceChildren();
 metric(g,'Python workers',py?String(py.workers):'—');metric(g,'Python GIL state',py?py.gil_enabled?'Enabled':'Disabled':'—');
 const cpu=py&&Array.isArray(py.worker_cpu)&&py.phases.execute>0?py.worker_cpu.reduce((a,b)=>a+b,0)/py.phases.execute:null;
 metric(g,'Average active kernel cores',cpu==null?'—':cpu.toFixed(2));
 const on=get(data,'ft-on'),off=get(data,'ft-off');
 if(on&&off){metric(g,'Same build · GIL on',time(on.total));metric(g,'Same build · GIL off',time(off.total));metric(g,'GIL on / off speed ratio',ratio(on.total,off.total));metric(g,'Execute-only speed ratio',ratio(on.phases.execute,off.phases.execute));}
 else if(runs.length>1&&baseline().py&&py){metric(g,'Baseline execute time',time(baseline().py.phases.execute));metric(g,'Current execute time',time(py.phases.execute));}
 g.append(el('p','','GIL effects show up as constrained overlap, not an additive slice of time. Worker CPU ÷ execute wall time estimates active cores in the kernel only.'));
 metric(m,'Python decode / materialise',time(py?.phases.convert));metric(m,'Rust decode / materialise',time(rs?.phases.convert));
 metric(m,'Decode speed ratio (Python / Rust)',ratio(py?.phases.convert,rs?.phases.convert));
 metric(m,'Python parent peak RSS',py?.parent_peak_rss_bytes==null?'—':(py.parent_peak_rss_bytes/1048576).toFixed(1)+' MiB');
 metric(m,'Python parent cyclic GC',py?.parent_gc_events==null?'—':py.parent_gc_events+' events · '+time(py.parent_gc_seconds));
 m.append(el('p','','Object creation and binary decoding are measured together. Object arithmetic, reference counting and allocator overhead inside the kernel are not individually timed. GC overlaps the shown stages.'));
}
function renderImprovement(){
 const box=$('improve');box.hidden=runs.length<2;if(box.hidden)return;
 const base=baseline(),now=current(),body=$('improve-body');body.replaceChildren();
 const cards=el('div','improve-summary');
 for(const key of ['py','rs']){
  const a=base[key],b=now[key],t=el('div','improve-tile'),family=key==='py'?'Python':'Rust';
  t.append(el('h3','',family+' · '+modes[base[key+'Id']].name+' → '+modes[now[key+'Id']].name));
  if(a&&b){const change=changeText(a,b);t.append(el('strong',change?.cls||'',ratio(a.total,b.total)),el('p','',time(a.total)+' → '+time(b.total)+' · '+change.text));}
  else t.append(el('strong','','—'),el('p','','Missing baseline or current measurement.'));
  cards.append(t);
 }
 body.append(cards);
 if(base.py&&now.py){
  const desc=el('p','','Python stage change (current minus baseline). Left means less time; right means more time.');desc.style.marginTop='15px';body.append(desc);
  const diffs=phases.map(p=>({...p,delta:phaseValue(now.py,p.id)-phaseValue(base.py,p.id)}));
  const scale=Math.max(...diffs.map(p=>Math.abs(p.delta)),.0000001);
  const bars=el('div','delta-bars');
  for(const p of diffs){const row=el('div','delta-row'),track=el('div','delta-track'),fill=el('div','delta-fill '+(p.delta>0?'worse':''));const width=50*Math.abs(p.delta)/scale;fill.style.width=width+'%';fill.style.left=(p.delta<0?50-width:50)+'%';track.append(fill);row.append(el('span','',p.name),track,el('span','delta-label',(p.delta>0?'+':p.delta<0?'−':'')+time(Math.abs(p.delta))));bars.append(row);}body.append(bars);
 }
 if(now.py&&now.rs){const p=el('p','','Current Python / Rust wall-time ratio: '+ratio(now.py.total,now.rs.total)+'. The result describes this workload and run, not a universal language ranking.');p.style.marginTop='15px';body.append(p);}
}
function renderHistory(){
 $('history-table').replaceChildren(...runs.map((e,i)=>{const tr=el('tr',i===runs.length-1?'current':'');for(const s of [i===0?'1 · Baseline':String(i+1),modes[e.pyId].name+(e.py?' · '+e.py.workers+'w':''),time(e.py?.total),modes[e.rsId].name+(e.rs?' · '+e.rs.workers+'w':''),time(e.rs?.total)])tr.append(el('td','',s));return tr;}));
}
function progress(p){
 const x=$('progress');
 if(!busy)return;
 x.hidden=false;
 const label=p.stage==='dataset'?'Generating shared input data':p.stage==='running'?'Running '+p.label:p.stage==='validated'?'Validated '+p.label:p.stage==='complete'?'Finalising result comparison':'Preparing runtime';
 $('progress-label').textContent=label;$('progress-counter').textContent=p.total?p.completed+' / '+p.total+' trials':'';
 $('progress-bar').style.width=(p.total?100*p.completed/p.total:0)+'%';
 $('progress-detail').textContent=p.trial?'Trial '+p.trial+' of '+p.repeats+' · actual engine progress':'No simulated timings are displayed while computation runs.';
}
async function run(){
 if(busy)return;
 const py=selected('python'),rs=selected('rust');
 if(replayData){try{addRun(replayData,py,rs,replayLabel+' · replay')}catch(e){showNotice(e.message,true)}return;}
 if(!live)return;
 busy=true;showNotice('');syncControls();progress({stage:'preparing'});
 const q=query(),ids=[py,rs];if(py==='ft-off')ids.push('ft-on');
 poll=setInterval(async()=>{try{const r=await fetch('/api/progress');if(r.ok)progress(await r.json());}catch{}},450);
 try{
  const r=await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...q,engine_ids:ids})});
  const d=await r.json();if(!r.ok)throw new Error(d.error||'Benchmark failed');
  addRun(d,py,rs,'Live measurement');
 }catch(e){showNotice('Run failed: '+e.message,true)}
 finally{clearInterval(poll);busy=false;$('progress').hidden=true;syncControls();}
}
function enterReplay(d,label){
 if(!valid(d))throw new Error('This file is not a supported measured-result JSON report.');
 replayData=d;replayLabel=label;setQuery(d.query);
 const py=d.engines.find(e=>e.id==='py-seq')||d.engines.find(e=>e.id.startsWith('py-')||e.id==='ft-off');
 const rs=d.engines.find(e=>e.id==='rust-seq')||d.engines.find(e=>e.id.startsWith('rust-'));
 setMode('python',py?.id||'py-seq');setMode('rust',rs?.id||'rust-seq');
 clearExperiment();addRun(d,selected('python'),selected('rust'),label+' · replay');syncControls();
}
$('workload').addEventListener('change',updateFlow);$('workers').onchange=syncControls;
 document.querySelectorAll('input[name$="-mode"]').forEach(input=>input.onchange=syncControls);
$('run').onclick=run;
$('change-architecture').onclick=()=>{$('architecture-title').scrollIntoView({behavior:'smooth',block:'start'});document.querySelector('input[name="python-mode"]:checked').focus({preventScroll:true});};
$('reset').onclick=()=>{clearExperiment();if(replayData)showNotice('Replay data stays loaded. Exit replay to change the input workload.');};
$('replay').onclick=async()=>{
 if(replayData){replayData=null;replayLabel='';clearExperiment();return;}
 try{const r=await fetch('sample.json');if(!r.ok)throw new Error('No recorded sample');enterReplay(await r.json(),'Recorded GitHub Actions sample (Linux)');}
 catch(e){showNotice(e.message,true);}
};
$('import').onclick=()=>$('file').click();
$('file').onchange=async()=>{try{enterReplay(JSON.parse(await $('file').files[0].text()),'Imported report')}catch(e){showNotice(e.message,true)}$('file').value='';};
$('export').onclick=()=>{const e=current();if(!e)return;const url=URL.createObjectURL(new Blob([JSON.stringify(e.data,null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download='runtime-lab-run-'+runs.length+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
(async()=>{
 syncControls();
 try{const r=await fetch('/api/status');if(r.ok){const d=await r.json();live=d.available===true;caps=d.engines||{};}}catch{}
 $('connection').replaceChildren(el('i'),document.createTextNode(live?'Local runner connected':'Replay mode · no runner'));
 $('connection').classList.toggle('live',live);syncControls();
 if(!live)showNotice('Start python3 serve.py for real runs, or replay/import a measured JSON report. The bundled replay contains all seven engines from GitHub Actions.');
 else if(!caps['rust-seq'])showNotice('Rust binary not available. Install Rust and restart serve.py; Python measurements can still run.');
})();

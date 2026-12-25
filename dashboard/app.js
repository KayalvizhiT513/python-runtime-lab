'use strict';
const $=id=>document.getElementById(id);
const phases=[['read','Read','#7c8b9e'],['convert','Decode / objects','#bba2ee'],['prepare','Prepare','#e2b36e'],['execute','Execute','#69bc96'],['shutdown','Shutdown','#eb947d'],['merge','Merge','#7ea7e7'],['cleanup','Cleanup','#546580'],['other','Other','#a4acb7']];
let data=null, chartMode='total', live=false, paused=false, source='Recorded sample';
const ms=s=>s==null?'—':s*1000>=1000?(s).toFixed(2)+' s':(s*1000).toFixed(s*1000<10?2:1)+' ms';
const num=n=>Number(n).toLocaleString('en-US');
const el=(tag,cls,txt)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(txt!=null)x.textContent=txt;return x;};
function message(s,error=false){$('status').textContent=s;$('status').classList.toggle('error',error)}
function validResult(d){return d&&d.kind==='measured'&&d.schema_version===1&&d.validated===true&&d.query&&Array.isArray(d.engines)&&d.engines.length&&d.engines.every(e=>typeof e.label==='string'&&Number.isFinite(e.total)&&e.total>=0&&Number.isFinite(e.median_total)&&e.phases&&phases.slice(0,-1).every(([k])=>Number.isFinite(e.phases[k])&&e.phases[k]>=0));}
function load(d,label){
 if(!validResult(d))throw new Error('Unsupported or invalid measured-result JSON');
 data=d;source=label;$('export').disabled=false; render();
}
function render(){
 if(!data)return;
 const engines=data.engines, fastest=engines.reduce((a,b)=>a.median_total<b.median_total?a:b);
 $('records').textContent=num(data.query.rows);$('matched').textContent=num(data.matched_records)+' matched';
 $('fastest').textContent=ms(fastest.median_total);$('fastest-name').textContent=fastest.label;
 $('valid').textContent='Match'; $('valid-note').textContent='All '+engines.length+' available engines';
 const skipped=Object.entries(data.skipped||{}).map(([k,v])=>k+': '+v).join(' ');
 message(source+' · '+data.machine.architecture+' · '+data.query.workers+' workers · '+data.query.repeats+' trial(s) · '+data.created_at.slice(0,10)+(skipped?' · Unavailable: '+skipped:''));
 renderBars();renderComparisons();renderMemory();
}
function renderBars(){
 const engines=data.engines;
 let shown=chartMode==='total'?phases:[phases[3]];
 $('legend').replaceChildren(...shown.map(([k,label,c])=>{let x=el('span');let i=el('i');i.style.background=c;x.append(i,document.createTextNode(label));return x}));
 const max=Math.max(...engines.map(e=>chartMode==='total'?e.total:e.phases.execute),.000001);
 $('bars').replaceChildren(...engines.map(e=>{
   const row=el('div','bar-row');const label=el('div','bar-label',e.label);
   label.append(el('small','',e.runtime+' · '+e.workers+' worker'+(e.workers===1?'':'s')));
   const track=el('div','track');const stageSum=phases.slice(0,-1).reduce((s,[k])=>s+e.phases[k],0);
   for(const [k,name,c] of shown){const v=k==='other'?Math.max(0,e.total-stageSum):e.phases[k];if(!v)continue;const seg=el('div','seg');seg.style.width=(100*v/max)+'%';seg.style.background=c;seg.title=name+': '+ms(v);track.append(seg);}
   const v=chartMode==='total'?e.total:e.phases.execute;
   row.append(label,track,el('div','bar-value',ms(v)));return row;
 }));
 $('axis').replaceChildren(...[0,.25,.5,.75,1].map(f=>el('span','',ms(f*max))));
 $('chart-note').textContent=chartMode==='total'?'Total includes read, materialisation, worker lifecycle and reduction. Execute includes dispatch, worker compute and result transfer. Hover a segment for its measured value.':'Execute isolates the complete dispatch-to-results window, not pure arithmetic. Worker compute intervals may overlap.';
}
function renderComparisons(){
 const get=id=>data.engines.find(e=>e.id===id);
 const items=[['GIL-constrained threading','py-seq','py-thread','GIL-enabled Python'],['Multiprocessing','py-seq','py-process','Sequential → separate processes'],['Remove the GIL','ft-on','ft-off','Same free-threaded CPython build'],['Remaining runtime gap','ft-off','rust-thread','Free-threaded Python → Rust'],['Native vs interpreted','py-seq','rust-seq','Sequential → sequential']];
 $('comparisons').replaceChildren(...items.map(([title,a,b,note])=>{let row=el('div','comparison'),desc=el('div','',title);desc.append(el('small','',note));const x=get(a),y=get(b);let ratio=x&&y&&y.median_total>0?x.median_total/y.median_total:null;row.append(desc,el('strong','',ratio===null?'—':ratio.toFixed(2)+'×'));return row}));
 $('cores').replaceChildren(...data.engines.map(e=>{const core=el('div','core-row');const value=Array.isArray(e.worker_cpu)&&e.phases.execute>0?e.worker_cpu.reduce((a,b)=>a+b,0)/e.phases.execute:null;const track=el('div','core-track'),fill=el('div','core-fill');fill.style.width=value===null?'0%':Math.min(100,100*value/Math.max(1,e.workers))+'%';track.append(fill);core.append(el('span','',e.label.replace('Free-threaded build','FT build')),track,el('span','core-number',value===null?'—':value.toFixed(2)));return core}));
}
function renderMemory(){
 $('memory').replaceChildren(...data.engines.map(e=>{
 const tr=el('tr');for(const v of [e.label,ms(e.phases.convert),e.parent_peak_rss_bytes==null?'—':(e.parent_peak_rss_bytes/1048576).toFixed(1)+' MiB',e.parent_gc_events??'—',ms(e.parent_gc_seconds)])tr.append(el('td','',v));return tr;}));
}
document.querySelectorAll('.nav').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('.nav').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('.page').forEach(x=>x.classList.toggle('hidden',x.id!==b.dataset.tab))}));
for(const [id,mode] of [['total-mode','total'],['compute-mode','execute']])$(id).addEventListener('click',()=>{chartMode=mode;$('total-mode').classList.toggle('active',mode==='total');$('compute-mode').classList.toggle('active',mode==='execute');if(data)renderBars()});
$('import').onclick=()=>$('file').click();
$('file').onchange=async()=>{try{load(JSON.parse(await $('file').files[0].text()),'Imported measurements')}catch(e){message(e.message,true)}$('file').value=''};
$('export').onclick=()=>{if(!data)return;const u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=el('a');a.href=u;a.download='runtime-lab-results.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
$('query').onsubmit=async ev=>{
 ev.preventDefault();if(!live)return;
 const q=Object.fromEntries(new FormData(ev.target));for(const k in q)if(k!=='grouping')q[k]=Number(q[k]);
 $('run').disabled=true;$('run').textContent='Running benchmark…';message('Running all available engines. A larger workload may take several minutes. Earlier results remain visible until validation completes.');
 try{const r=await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(q)});const d=await r.json();if(!r.ok)throw new Error(d.error||'Benchmark failed');load(d,'Live measurements')}catch(e){message('Run failed: '+e.message,true)}finally{$('run').disabled=false;$('run').textContent='▶ Run benchmark'}
};
function lanes(){const n=Number($('lanes').value);for(const id of ['serial-lanes','parallel-lanes']){const root=$(id);root.classList.toggle('parallel',id==='parallel-lanes');root.classList.remove('serial-2','serial-4','serial-8');if(id==='serial-lanes')root.classList.add('serial-'+n);root.classList.toggle('paused',paused);root.replaceChildren(...Array.from({length:n},(_,i)=>{const lane=el('div','lane'),line=el('div','lane-line'),block=el('div','lane-block');block.style.setProperty('--delay',id==='serial-lanes'?(-i*4/n)+'s':'0s');if(id==='serial-lanes'){block.style.animationDuration=4+'s';block.style.width=(70/n)+'%';}line.append(block);lane.append(el('span','','T'+(i+1)),line);return lane}))}}
$('lanes').onchange=lanes;$('pause').onclick=()=>{paused=!paused;for(const id of ['serial-lanes','parallel-lanes'])$(id).classList.toggle('paused',paused);$('pause').textContent=paused?'Resume animation':'Pause animation'};lanes();
(async()=>{
 try{const r=await fetch('/api/status');live=r.ok&&(await r.json()).available===true}catch{}
 if(live){$('run').disabled=false;$('connection').textContent='Local runner';$('run-note').textContent='Live cap: 2M rows. Use the CLI for large runs.';try{const r=await fetch('/api/latest');if(r.ok){load(await r.json(),'Last local run');return}}catch{}}
 try{const r=await fetch('sample.json');if(!r.ok)throw new Error('No sample');load(await r.json(),'Recorded sample')}catch{message('No results loaded. Import a measured JSON file or run locally.')}
})();

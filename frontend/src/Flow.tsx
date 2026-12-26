import {useMemo,useEffect,useState} from 'react'
import {ReactFlow,Handle,Position, type Node, type Edge, type NodeProps, type NodeTypes, type EdgeTypes, BaseEdge, getStraightPath, type EdgeProps} from '@xyflow/react'
import {motion, useReducedMotion} from 'motion/react'
import '@xyflow/react/dist/style.css'
import {type EngineId,type Engine,type PhaseId,type Query,PHASES,phase,time,isRust,gated,one,workers,labels} from './model'
type GlyphProps={id:EngineId;stage:PhaseId;count:number}
export function WorkerGlyph({id,count,large=false}:{id:EngineId;count:number;large?:boolean}){
 const n=Math.min(count,4),lock=gated(id),proc=id==='py-process',reduce=useReducedMotion(),[active,setActive]=useState(0)
 useEffect(()=>{setActive(0);if(!lock||reduce||n<=1)return;const timer=window.setInterval(()=>setActive(a=>(a+1)%n),800);return()=>clearInterval(timer)},[lock,reduce,n])
 return <div className={'workers '+(large?'workers-large ':'')+(lock?'gated ':proc?'process ':'parallel ')+(n===1?'single':'')} aria-label={lock?'GIL allows one worker at a time':proc?'Independent processes':'Independent execution lanes'}>
 {lock&&<motion.div className="gil-gate" layout/>}
 {Array.from({length:n},(_,i)=><div className="worker-lane" key={i}><span className="worker-input"/><motion.span className="worker-unit" initial={false} animate={lock?{opacity:i===active?1:.23}:reduce?{opacity:1}:{opacity:[.7,1,.7]}} transition={reduce?{duration:0}:lock?{duration:.15}:{duration:1.8,repeat:Infinity,delay:i*.12}}><i/><i/><i/></motion.span><span className="worker-output"/></div>)}
 </div>
}
export function Glyph({id,stage,count}:GlyphProps){
 const rust=isRust(id),proc=id==='py-process',reduce=useReducedMotion()
 if(stage==='execute')return <WorkerGlyph id={id} count={count}/>
 if(stage==='read')return <div className="binary-grid">{Array.from({length:12},(_,i)=><motion.i key={i} animate={reduce?{}:{opacity:[.35,1,.35]}} transition={{repeat:Infinity,duration:2,delay:i*.08}}/>)}</div>
 if(stage==='convert'||stage==='cleanup')return <div className="packet-stack">{[0,1,2].map(i=><motion.div layout key={i} className={'data-packet '+(rust?'typed':'object')} animate={reduce?{}:stage==='cleanup'?{opacity:[1,.15,1],scale:[1,.8,1]}:{opacity:[.55,1,.55]}} transition={{repeat:Infinity,duration:2.2,delay:i*.25}}><i/><i/><i/><i/></motion.div>)}</div>
 if(stage==='prepare')return <div className={'partition-glyph '+(proc?'process-partition':'')}><span className="input-block"/><div className="branch"/><div className="partition-stack">{Array.from({length:Math.min(count,4)},(_,i)=><motion.i key={i} animate={reduce?{}:{x:[-4,0,-4],opacity:[.5,1,.5]}} transition={{repeat:Infinity,duration:2,delay:i*.2}}/>)}</div></div>
 if(stage==='shutdown')return <div className="shutdown-glyph"><div className="partition-stack">{Array.from({length:Math.min(count,4)},(_,i)=><i key={i}/>)}</div><div className="branch reverse"/><motion.div className="check-mark" animate={reduce?{}:{opacity:[.55,1,.55]}} transition={{repeat:Infinity,duration:2}}>✓</motion.div></div>
 return <div className="groups-glyph">{[18,31,23,38,27].map((h,i)=><motion.i key={i} style={{height:h}} animate={reduce?{}:{opacity:[.5,1,.5]}} transition={{repeat:Infinity,duration:2,delay:i*.16}}/>)}</div>
}
const caption=(id:EngineId,p:PhaseId,n:number)=>p==='read'?'Binary bytes':p==='convert'?isRust(id)?'Inline typed rows':'Tuple + int objects':p==='prepare'?one(id)?'Single partition':id==='py-process'?'Process partitions':'Shared partitions':p==='execute'?one(id)?'One worker':gated(id)?'One at a time':id==='py-process'?'Isolated interpreters':isRust(id)?'Native threads':'GIL disabled':p==='shutdown'?n===1?'No worker pool':'Join / release':p==='merge'?'64 output groups':isRust(id)?'Release buffers':'Release objects'
type StageData={engine:EngineId;stage:PhaseId;result?:Engine;count:number;compact:boolean;selected:boolean}
type FlowNode=Node<StageData,'stage'>
function StageNode({data}:NodeProps<FlowNode>){
 const p=PHASES.find(p=>p.id===data.stage)!
 return <motion.div layout initial={{opacity:0,y:5}} animate={{opacity:1,y:0}} transition={{duration:.24}} className={'flow-node '+(isRust(data.engine)?'rust-node':'python-node')+(data.selected?' selected':'')+(data.compact?' compact':'')} style={{'--phase':p.color} as React.CSSProperties}>
 <Handle type="target" position={Position.Left} className="invisible-handle"/>
 <span className="node-title">{p.name}</span><div className="glyph-box"><Glyph id={data.engine} stage={data.stage} count={data.count}/></div><span className="node-time">{time(phase(data.result,data.stage))}</span><span className="node-caption">{caption(data.engine,data.stage,data.count)}</span><Handle type="source" position={Position.Right} className="invisible-handle"/>
 </motion.div>
}
type LabelNode=Node<{id:EngineId;result?:Engine;status:string;count:number},'runtime'>
function RuntimeLabel({data}:NodeProps<LabelNode>){return <div className={'runtime-node '+(isRust(data.id)?'rust':'python')}><strong>{labels[data.id]}</strong><b>{time(data.result?.total)}</b><span>{data.result?data.count+' worker'+(data.count===1?'':'s')+(data.count>4?' · 4 drawn':''):data.status}</span></div>}
function PacketEdge(props:EdgeProps){
 const [path]=getStraightPath(props)
 return <><BaseEdge id={props.id} path={path} style={{stroke:'var(--line)',strokeWidth:1.6}}/><circle r="4" fill="var(--mint)" className="flow-particle"><animateMotion dur="1.7s" repeatCount="indefinite" path={path}/></circle></>
}
const nodeTypes:NodeTypes={stage:StageNode,runtime:RuntimeLabel}
const edgeTypes:EdgeTypes={packet:PacketEdge}
export function Flow({ids,results,query,status,selected,onSelect,compact=false}:{ids:EngineId[];results:Partial<Record<EngineId,Engine>>;query:Query;status:(id:EngineId)=>string;selected:PhaseId;onSelect:(phase:PhaseId)=>void;compact?:boolean}){
 const rowHeight=compact?146:178
 const {nodes,edges}=useMemo(()=>{
 const nodes:Node[]=[],edges:Edge[]=[]
 ids.forEach((id,r)=>{
 const y=r*rowHeight+10,w=workers(id,query)
 nodes.push({id:id+'-label',type:'runtime',position:{x:15,y:y+13},data:{id,result:results[id],status:status(id),count:w},draggable:false,selectable:false})
 PHASES.slice(0,-1).forEach((p,i)=>{
 const nid=id+'-'+p.id;nodes.push({id:nid,type:'stage',position:{x:178+i*184,y},data:{engine:id,stage:p.id,result:results[id],count:w,compact,selected:selected===p.id},draggable:false,selectable:false})
 if(i)edges.push({id:id+'-edge-'+i,type:'packet',source:id+'-'+PHASES[i-1].id,target:nid})
 })
 })
 return {nodes,edges}
 },[ids,results,query,status,selected,compact,rowHeight])
 return <div className={'graph-area '+(compact?'graph-compact':'')} style={{height:ids.length*rowHeight+8}}><ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} defaultViewport={{x:0,y:0,zoom:1}} minZoom={1} maxZoom={1} panOnDrag={false} panOnScroll={false} zoomOnScroll={false} zoomOnDoubleClick={false} zoomOnPinch={false} nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} proOptions={{hideAttribution:true}} onNodeClick={(_,n)=>{if(n.type==='stage')onSelect((n.data as StageData).stage)}} /></div>
}

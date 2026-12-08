import * as T from 'three';
import type {Worn} from './looks';
import type {SolverTrace} from '../src/trace';

const get=(id:string)=>document.getElementById(id)!;
function neighborhood(canvas:HTMLCanvasElement,index:number,neighbors:number[]){
  const g=canvas.getContext('2d')!,cx=canvas.width/2,cy=canvas.height/2;
  g.clearRect(0,0,canvas.width,canvas.height);
  const points=neighbors.map((id,i)=>{
    const angle=2*Math.PI*i/neighbors.length-Math.PI/2;
    return {id,x:cx+Math.cos(angle)*(cx-43),y:cy+Math.sin(angle)*(cy-19)};
  });
  g.strokeStyle='#a7bba8';g.lineWidth=2;g.beginPath();
  for(const p of points){g.moveTo(cx,cy);g.lineTo(p.x,p.y);}g.stroke();
  g.textAlign='center';g.textBaseline='middle';g.font='600 17px ui-monospace, monospace';
  for(const p of [...points,{id:index,x:cx,y:cy}]){
    const selected=p.id===index;
    g.fillStyle=selected?'#f7bd96':'#dceacf';g.beginPath();g.roundRect(p.x-27,p.y-13,54,26,12);g.fill();
    g.fillStyle=selected?'#632f1d':'#2c4538';g.fillText(String(p.id),p.x,p.y);
  }
  canvas.setAttribute('aria-label','정점 '+index+'에 연결된 이웃 '+neighbors.join(', '));
}
function heatmap(canvas:HTMLCanvasElement,values:Float32Array,channel:number){
  const g=canvas.getContext('2d')!,w=canvas.width/16,h=canvas.height/6;
  g.clearRect(0,0,canvas.width,canvas.height);
  values.forEach((v,i)=>{
    const a=Math.min(Math.abs(v)/3,1),base=[231,233,221],end=v<0?[51,111,161]:[180,90,44];
    g.fillStyle='rgb('+base.map((b,j)=>Math.round(b+(end[j]-b)*a)).join(',')+')';
    g.fillRect(i%16*w,Math.floor(i/16)*h,w-2,h-2);
  });
  if(channel>=0){
    g.strokeStyle='#1c3529';g.lineWidth=3;
    g.strokeRect(channel%16*w+1.5,Math.floor(channel/16)*h+1.5,w-5,h-5);
  }
  canvas.setAttribute('aria-label','96개 출력 특징. 최솟값 '+Math.min(...values).toFixed(2)+', 최댓값 '+Math.max(...values).toFixed(2));
}
function graph(canvas:HTMLCanvasElement,trace:SolverTrace,selected:number){
  const g=canvas.getContext('2d')!,w=canvas.width,h=canvas.height;
  const values=trace.iterations.map(s=>s.rms),max=Math.max(...values,1e-10)*1.1;
  const px=(i:number)=>52+(w-70)*i/Math.max(1,values.length-1);
  const py=(v:number)=>h-23-(h-36)*v/max;
  g.clearRect(0,0,w,h);g.font='16px ui-monospace, monospace';
  for(const v of [0,max*.5,max]){
    g.fillStyle='#4b5b51';g.fillText(v.toPrecision(2),2,Math.max(15,py(v)-4),47);
    g.strokeStyle='#d9ded4';g.beginPath();g.moveTo(52,py(v));g.lineTo(w-9,py(v));g.stroke();
  }
  g.font='15px ui-monospace, monospace';g.fillStyle='#4b5b51';g.textAlign='center';
  for(let i=0;i<values.length;i++)g.fillText(String(i+1),px(i),h-5);
  g.textAlign='left';g.lineWidth=3;g.strokeStyle='#375e46';g.beginPath();
  values.forEach((v,i)=>i?g.lineTo(px(i),py(v)):g.moveTo(px(i),py(v)));g.stroke();
  values.forEach((v,i)=>{g.beginPath();g.fillStyle=i===selected?'#c4532b':'#375e46';g.arc(px(i),py(v),i===selected?7:4,0,2*Math.PI);g.fill();});
  canvas.setAttribute('aria-label',values.map((v,i)=>(i+1)+'회 '+v.toPrecision(3)+' N').join(', '));
}
export function inspector(scene:T.Scene){
  const panel=get('network') as HTMLDetailsElement;
  const heat=get('activation') as HTMLCanvasElement,chart=get('residual') as HTMLCanvasElement;
  const buttons=Array.from({length:5},(_,i)=>{
    const b=document.createElement('button');b.type='button';b.textContent=(i+1)+'회';
    b.onclick=()=>{selected=i;paint();};get('iterations').append(b);return b;
  });
  const lines=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color:0x20634d,depthTest:false}));
  const dots=new T.Points(new T.BufferGeometry(),new T.PointsMaterial({color:0xbafa85,size:.012,depthTest:false}));
  const focus=new T.Mesh(new T.SphereGeometry(.008,10,8),new T.MeshBasicMaterial({color:0xf27139,depthTest:false}));
  const overlay=new T.Group();overlay.add(lines,dots,focus);[lines,dots,focus].forEach((o,i)=>{o.frustumCulled=false;o.renderOrder=10+i;});scene.add(overlay);overlay.visible=false;
  let active:Worn|null=null,index=-1,neighbors:number[]=[],representative=new Int32Array(0);
  let trace:SolverTrace|null=null,lastTime=0,selected=0,hold=false,channel=-1;
  function paint(){
    buttons.forEach((b,i)=>{b.setAttribute('aria-pressed',String(i===selected));b.disabled=!trace;});
    const iter=trace?.iterations[selected];if(!iter||!trace)return;
    (get('hold-trace') as HTMLButtonElement).disabled=false;
    heatmap(heat,iter.features,channel);graph(chart,trace,selected);
    if(channel>=0)get('feature-value').textContent='특징 '+(channel+1)+' / 96 · 값 '+iter.features[channel].toFixed(3);
    get('local-update').textContent=(selected+1)+'회 · 이 점의 보정 '+(iter.displacement*1000).toFixed(3)+' mm · 전체 잔차 '+iter.rms.toPrecision(3)+' N';
  }
  heat.onpointerdown=e=>{
    const r=heat.getBoundingClientRect();
    const x=Math.min(15,Math.max(0,Math.floor(16*(e.clientX-r.left)/r.width)));
    const y=Math.min(5,Math.max(0,Math.floor(6*(e.clientY-r.top)/r.height)));
    channel=y*16+x;paint();
  };
  heat.onkeydown=e=>{
    const moves:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-16,ArrowDown:16};
    if(!(e.key in moves))return;
    e.preventDefault();channel=Math.max(0,Math.min(95,channel<0?0:channel+moves[e.key]));paint();
  };
  function pending(){
    trace=null;hold=false;lastTime=-Infinity;buttons.forEach(b=>b.disabled=true);
    for(const canvas of [heat,chart])canvas.getContext('2d')!.clearRect(0,0,canvas.width,canvas.height);
    for(const canvas of [heat,chart])canvas.setAttribute('aria-label','측정 대기 중');
    get('local-update').textContent='다음 계산을 기다리는 중…';
    get('feature-value').textContent='칸을 누르거나 방향키로 특징값을 살펴보세요.';
    (get('hold-trace') as HTMLButtonElement).disabled=true;
    get('hold-trace').textContent='측정값 고정';get('hold-trace').setAttribute('aria-pressed','false');
  }
  function select(w:Worn,meshVertex:number){
    const v=w.cloth.solverIndex[w.cloth.vertexMap[meshVertex]];
    if(v<0 || (w===active && v===index))return;
    const model=w.cloth.model;index=v;pending();
    neighbors=Array.from(model.neighbors.subarray(model.neighborOffsets[v],model.neighborOffsets[v+1])).filter(n=>n!==v);
    lines.geometry.dispose();lines.geometry=new T.BufferGeometry();
    dots.geometry.dispose();dots.geometry=new T.BufferGeometry();
    lines.geometry.setAttribute('position',new T.Float32BufferAttribute(new Float32Array(neighbors.length*6),3));
    dots.geometry.setAttribute('position',new T.Float32BufferAttribute(new Float32Array(neighbors.length*3),3));
    neighborhood(get('neighbors') as HTMLCanvasElement,index,neighbors);
    get('node-info').textContent='정점 '+v+' · 이웃 '+neighbors.length+'개 · 주황색이 선택점';
  }
  function bind(w:Worn){
    active=w;index=-1;const c=w.cloth;representative=new Int32Array(c.model.vertexCount);
    const pos=w.mesh.geometry.getAttribute('position');let best=-1,score=-Infinity;
    for(let i=0;i<c.vertexMap.length;i++){
      const v=c.solverIndex[c.vertexMap[i]];if(v<0)continue;representative[v]=i;
      if(w.permanent.has(i))continue;
      const s=pos.getZ(i)-Math.abs(pos.getX(i))*.4-Math.abs(pos.getY(i)-.84)*.10;if(s>score){score=s;best=i;}
    }
    if(best>=0)select(w,best);
  }
  function prepare(w:Worn){
    if(active!==w)bind(w);
    const now=performance.now(),capture=panel.open&&!hold&&now-lastTime>=160;
    w.cloth.traceVertex=capture?index:-1;if(capture)lastTime=now;
  }
  function update(w:Worn){
    overlay.visible=panel.open&&active===w&&index>=0;if(!overlay.visible)return;
    const pos=w.mesh.geometry.getAttribute('position');
    focus.position.fromBufferAttribute(pos,representative[index]);
    const a=lines.geometry.getAttribute('position') as T.BufferAttribute,b=dots.geometry.getAttribute('position') as T.BufferAttribute;
    neighbors.forEach((v,i)=>{const j=representative[v];a.setXYZ(2*i,focus.position.x,focus.position.y,focus.position.z);
      a.setXYZ(2*i+1,pos.getX(j),pos.getY(j),pos.getZ(j));b.setXYZ(i,pos.getX(j),pos.getY(j),pos.getZ(j));});
    a.needsUpdate=b.needsUpdate=true;
    const measured=w.cloth.solver.trace;
    if(!hold && measured && measured!==trace && measured.vertex===index){trace=measured;paint();}
  }
  get('hold-trace').onclick=()=>{if(!trace)return;hold=!hold;get('hold-trace').textContent=hold?'실시간으로 돌아가기':'측정값 고정';get('hold-trace').setAttribute('aria-pressed',String(hold));};
  get('open-inspect').onclick=()=>{panel.open=true;};
  panel.ontoggle=()=>{overlay.visible=panel.open&&active!==null;if(panel.open)lastTime=-Infinity;};
  if(location.hash==='#network')panel.open=true;
  paint();
  return {prepare,update,select,bind};
}

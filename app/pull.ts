import * as T from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Worn } from './looks';

export function pullTool(canvas:HTMLCanvasElement,camera:T.Camera,orbit:OrbitControls,actor:T.SkinnedMesh[],
                         garment:()=>Worn|null,report:(message:string)=>void, select:(w:Worn,index:number)=>void) {
  const ray=new T.Raycaster(),pointer=new T.Vector2(),plane=new T.Plane(),normal=new T.Vector3();
  const marker=document.createElement('span');marker.className='grip';marker.hidden=true;
  marker.setAttribute('aria-hidden','true');canvas.parentElement!.append(marker);
  const pos=new T.Vector3(),delta=new T.Vector3(),target=new T.Vector3();
  let pull:{id:number;worn:Worn;index:number;start:T.Vector3;hit:T.Vector3;desired:T.Vector3;
    applied:T.Vector3;members:{i:number;offset:T.Vector3}[];pinned:boolean;released:boolean}|null=null;
  function cast(e:PointerEvent){
    const rect=canvas.getBoundingClientRect();pointer.set((e.clientX-rect.left)*2/rect.width-1,1-(e.clientY-rect.top)*2/rect.height);
    ray.setFromCamera(pointer,camera);
  }
  function pick(w:Worn){
    const hit=ray.intersectObject(w.mesh,false)[0];
    if(!hit?.face)return null;
    const f=hit.face,indices=[f.a,f.b,f.c].filter(v=>!w.permanent.has(v));
    if(!indices.length)return null;
    // A nearer limb should shield fabric on the far side of the character.
    const bodyHit=ray.intersectObjects(actor,false)[0];
    if(bodyHit && bodyHit.distance+.018<hit.distance)return null;
    const attr=w.mesh.geometry.getAttribute('position');
    indices.sort((a,b)=>pos.fromBufferAttribute(attr,a).distanceToSquared(hit.point)-pos.fromBufferAttribute(attr,b).distanceToSquared(hit.point));
    return {index:indices[0],neighbors:indices.slice(1),hit:hit.point};
  }
  function finish(){
    if(!pull)return;
    pull.released=true;orbit.enabled=true;canvas.style.cursor='grab';
    if(canvas.hasPointerCapture(pull.id))canvas.releasePointerCapture(pull.id);
  }
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0||!e.isPrimary||pull)return;
    const w=garment();if(!w)return;
    cast(e);const p=pick(w);
    if(!p){canvas.style.cursor='grabbing';return;}
    e.stopImmediatePropagation();e.preventDefault();orbit.enabled=false;
    canvas.setPointerCapture(e.pointerId);canvas.style.cursor='grabbing';canvas.dataset.pull='holding';
    const attr=w.mesh.geometry.getAttribute('position'),start=new T.Vector3().fromBufferAttribute(attr,p.index);
    camera.getWorldDirection(normal);plane.setFromNormalAndCoplanarPoint(normal,p.hit);
    select(w,p.index);
    const members=[{i:p.index,offset:new T.Vector3()}];
    for(const i of p.neighbors){
      const offset=new T.Vector3().fromBufferAttribute(attr,i).sub(start);
      if(offset.length()<.038 && !members.some(m=>w.cloth.vertexMap[m.i]===w.cloth.vertexMap[i]))
        members.push({i,offset});
    }
    pull={id:e.pointerId,worn:w,index:p.index,start,hit:p.hit,desired:start.clone(),applied:start.clone(),members,pinned:false,released:false};
    report('당기는 중 · 손을 놓으면 천이 풀립니다');
  },true);
  canvas.addEventListener('pointermove',e=>{
    const w=garment();if(!w)return;
    cast(e);
    if(!pull){if(!e.buttons && e.pointerType==='mouse')canvas.style.cursor=pick(w)?'grab':'move';return;}
    if(pull.id!==e.pointerId||pull.released)return;
    e.stopImmediatePropagation();e.preventDefault();
    if(ray.ray.intersectPlane(plane,pos)){
      delta.copy(pos).sub(pull.hit).clampLength(0,.38);
      pull.desired.copy(pull.start).add(delta);
    }
  },true);
  function end(e:PointerEvent){if(pull?.id===e.pointerId)finish();}
  for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,e=>end(e as PointerEvent),true);
  window.addEventListener('blur',finish);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)finish();});
  function advance(dt:number){
    if(!pull)return;
    const p=pull,attr=p.worn.mesh.geometry.getAttribute('position');
    if(p.released){
      if(p.pinned)for(const m of p.members)p.worn.cloth.setGrabPin(m.i,false,pos.fromBufferAttribute(attr,m.i));
      canvas.dataset.pull='free';marker.hidden=true;pull=null;report('옷자락을 잡아당겨 보세요');return;
    }
    if(!p.pinned){
      for(const m of p.members)p.worn.cloth.setGrabPin(m.i,true,pos.fromBufferAttribute(attr,m.i));
      p.pinned=true;
    }
    delta.copy(p.desired).sub(p.applied).clampLength(0,1.25*dt);p.applied.add(delta);
    for(const m of p.members)p.worn.cloth.setPinPosition(m.i,target.copy(p.applied).add(m.offset));
  }
  function markAfterStep(){
    if(!pull||pull.released)return;
    const a=pull.worn.mesh.geometry.getAttribute('position');
    pos.fromBufferAttribute(a,pull.index);
    canvas.dataset.pullCm=(100*pos.distanceTo(pull.start)).toFixed(1);
    pos.project(camera);marker.hidden=false;
    marker.style.left=((pos.x+1)*50)+'%';marker.style.top=((1-pos.y)*50)+'%';
  }
  return {advance,markAfterStep,cancel:()=>{finish();advance(0);}};
}

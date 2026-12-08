import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {clone as cloneRig} from 'three/addons/utils/SkeletonUtils.js';
import {legContacts} from './legs';
import {Drape} from '../src/index';
import {addBody,closeLoop} from './garments';
import {colors,drawSwatch,fit,looks,type Look,type Worn} from './looks';
import {inspector} from './inspect';
import {pullTool} from './pull';

const el=(id:string)=>document.getElementById(id)!;
const stage=el('stage'), load=el('loading');
const btn=(id:string)=>el(id) as HTMLButtonElement;
const lookBtns=Array.from(document.querySelectorAll<HTMLButtonElement>('[data-look]'));
const motionBtns=Array.from(document.querySelectorAll<HTMLButtonElement>('[data-motion]'));
const report=(s:string)=>{el('hint').textContent=s;};
const packed=(window as Window&{wardrobeAssets?:Record<string,string>}).wardrobeAssets;
const asset=(path:string)=> packed?.[path]??new URL(path,document.baseURI).href;
function showError(e:unknown){
  console.error(e);load.hidden=false;load.replaceChildren();
  load.append(document.createTextNode('시뮬레이터를 열 수 없어요. '+(e instanceof Error?e.message:String(e))));
  if(!location.search.includes('cpu')){
    const a=document.createElement('a'),url=new URL(location.href);url.searchParams.set('backend','cpu');a.href=url.href;a.textContent='CPU 호환 모드로 다시 열기';load.append(a);
  }
}
for(const b of lookBtns)drawSwatch(b.querySelector('canvas')!,b.dataset.look as Look);
async function main(){
  const scene=new T.Scene();scene.background=new T.Color(0xdce0d8);scene.fog=new T.FogExp2(0xdce0d8,.145);
  const camera=new T.PerspectiveCamera(31,1,.035,55);
  const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.13;
  stage.append(renderer.domElement);
  const orbit=new OrbitControls(camera,renderer.domElement);
  orbit.enablePan=false;orbit.enableDamping=true;orbit.minDistance=1.15;orbit.maxDistance=4.7;
  orbit.maxPolarAngle=Math.PI*.50;orbit.minPolarAngle=.28;
  function home(){camera.position.set(1.43,1.22,2.68);orbit.target.set(0,.92,0);orbit.update();}
  btn('camera').onclick=home;home();
  const resize=()=>{const w=stage.clientWidth,h=stage.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.fov=Math.max(34,2*Math.atan(Math.tan(12*Math.PI/180)/camera.aspect)*180/Math.PI);camera.updateProjectionMatrix();};
  new ResizeObserver(resize).observe(stage);resize();
  const env=new T.PMREMGenerator(renderer), room=new RoomEnvironment(), envTarget=env.fromScene(room,.05);
  scene.environment=envTarget.texture;scene.environmentIntensity=.48;env.dispose();room.dispose();
  scene.add(new T.HemisphereLight(0xfff9ea,0x849696,1.5));
  const key=new T.DirectionalLight(0xfff5df,2.25);key.position.set(-3,4,3);key.castShadow=true;
  Object.assign(key.shadow.camera,{left:-1.7,right:1.7,top:2.2,bottom:-1.7,near:.1,far:12});
  key.shadow.mapSize.set(1024,1024);key.shadow.normalBias=.004;key.shadow.bias=-.00018;scene.add(key);
  const rim=new T.DirectionalLight(0xe1edff,1.7);rim.position.set(2,3,-2);scene.add(rim);
  const floor=new T.Mesh(new T.PlaneGeometry(55,55),new T.MeshStandardMaterial({color:0xc7d0c4,roughness:.91}));
  floor.rotation.x=-Math.PI/2;floor.position.y=-.045;floor.receiveShadow=true;scene.add(floor);
  const disk=new T.Mesh(new T.CylinderGeometry(.88,.91,.033,96),new T.MeshStandardMaterial({color:0xc2c9ba,roughness:.7}));
  disk.position.y=-.022;disk.receiveShadow=true;scene.add(disk);
  const backend=new URLSearchParams(location.search).get('backend')==='cpu'?'cpu':'auto';
  const [gltf,drape]=await Promise.all([new GLTFLoader().loadAsync(asset('assets/Xbot.glb')),
    Drape.create({weights:asset('assets/nedo-weights.bin'),backend,params:{dt:1/180,iterations:5,damping:.9,velocitySmoothing:.045,windDrag:.9,selfContact:false}})]);
  const gpu=drape.backend==='webgpu', segments=gpu?36:22, nsteps=gpu?3:2;
  el('backend').textContent=gpu?'NeDO · WebGPU':'NeDO · CPU 호환';
  const actor=gltf.scene,skin:T.SkinnedMesh[]=[],bones:T.Bone[]=[];
  const clay=new T.MeshStandardMaterial({color:0x827d73,roughness:.6,metalness:.04});
  actor.traverse(o=>{
    if((o as T.SkinnedMesh).isSkinnedMesh){const m=o as T.SkinnedMesh;skin.push(m);m.material=clay;m.castShadow=m.receiveShadow=true;m.frustumCulled=false;}
    if((o as T.Bone).isBone)bones.push(o as T.Bone);
  });
  // Only the completed body/cloth pair is presented. The collision rig can already be
  // evaluating the next animated pose while WebGPU is still solving that frame's cloth.
  const shown=cloneRig(actor),displaySkin:T.SkinnedMesh[]=[],displayBones:T.Bone[]=[];
  shown.traverse(o=>{if((o as T.Bone).isBone)displayBones.push(o as T.Bone);
    if((o as T.SkinnedMesh).isSkinnedMesh)displaySkin.push(o as T.SkinnedMesh);});
  scene.add(shown);shown.updateMatrixWorld(true);actor.updateMatrixWorld(true);
  function presentPose(){
    displayBones.forEach((b,i)=>{b.position.copy(bones[i].position);b.quaternion.copy(bones[i].quaternion);b.scale.copy(bones[i].scale);});
    shown.updateMatrixWorld(true);
  }
  const knees=legContacts(drape,bones);
  const rest=bones.map(b=>({p:b.position.clone(),q:b.quaternion.clone(),s:b.scale.clone()}));
  const mixer=new T.AnimationMixer(actor), actions=new Map<string,T.AnimationAction>();
  for(const c of gltf.animations){if(['idle','walk','run'].includes(c.name)){closeLoop(c);actions.set(c.name,mixer.clipAction(c));}}
  const clearHands=addBody(drape,actor,segments);drape.addPlane(new T.Vector3(0,1,0),0);
  const shoulderBones=['Left','Right'].map(s=>[
    bones.find(b=>b.name.endsWith(s+'Arm')),bones.find(b=>b.name.endsWith(s+'ForeArm'))]);
  const hips=bones.find(b=>b.name.endsWith('Hips')),neck=bones.find(b=>b.name.endsWith('Neck'));
  function sleeveRoom(){
    if(!hips||!neck)return;actor.updateMatrixWorld(true);
    const base=hips.getWorldPosition(new T.Vector3()),up=neck.getWorldPosition(new T.Vector3()).sub(base).normalize();
    for(const [arm,elbow] of shoulderBones){
      if(!arm||!elbow)continue;
      const origin=arm.getWorldPosition(new T.Vector3()),dir=elbow.getWorldPosition(new T.Vector3()).sub(origin).normalize();
      const side=origin.sub(base);side.addScaledVector(up,-side.dot(up)).normalize();
      const angle=Math.asin(T.MathUtils.clamp(dir.dot(side),-1,1));
      if(angle>=.30||dir.dot(up)>0)continue;
      const worldTurn=new T.Quaternion().setFromAxisAngle(dir.cross(side).normalize(),.30-angle);
      const parent=arm.parent!.getWorldQuaternion(new T.Quaternion());
      arm.quaternion.premultiply(parent.clone().invert().multiply(worldTurn).multiply(parent));
    }
  }
  let worn:Worn|null=null, currentLook:Look='dress', desired:Look='dress',motion='run',frozen=false;
  let rebuilding=true,needFit=true,stepping=false,failed=false,stepCount=0;
  let current:T.AnimationAction|undefined;
  const shades:Record<Look,string>=Object.fromEntries(Object.entries(looks).map(([k,p])=>[k,p.color])) as Record<Look,string>;
  const inspect=inspector(scene);
  const hand=pullTool(renderer.domElement,camera,orbit,displaySkin,()=>rebuilding?null:worn,report,inspect.select);
  const swatches=colors.map(([name,value])=>{
    const b=document.createElement('button');b.setAttribute('aria-label',name);b.title=name;b.style.backgroundColor=value;
    b.onclick=()=>{shades[currentLook]=value;worn?.material.color.set(value);sync();};
    el('colors').append(b);return b;
  });
  function sync(){
    lookBtns.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.look===desired)));
    motionBtns.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.motion===motion)));
    swatches.forEach((b,i)=>b.setAttribute('aria-pressed',String(colors[i][1]===shades[currentLook])));
    btn('still').setAttribute('aria-pressed',String(frozen));btn('still').textContent=frozen?'자세 고정 해제':'현재 자세 고정';
    el('motion-label').textContent=frozen?'자세 고정':({run:'달리기',walk:'걷기',idle:'서기'}[motion]??'');
    el('look').textContent=looks[currentLook].name;
  }
  function chooseMotion(name:string){
    frozen=false;motion=name;
    const next=actions.get(name)!;
    if(next!==current){current?.fadeOut(.36);next.reset().fadeIn(.36).play();current=next;}
    sync();
  }
  motionBtns.forEach(b=>b.onclick=()=>chooseMotion(b.dataset.motion!));
  btn('still').onclick=()=>{frozen=!frozen;sync();};
  function queueFit(look:Look){desired=look;needFit=true;sync();}
  lookBtns.forEach(b=>b.onclick=()=>queueFit(b.dataset.look as Look));
  btn('reset').onclick=()=>queueFit(currentLook);
  async function refit(){
    rebuilding=true;needFit=false;const newLook=desired;
    load.hidden=false;load.textContent=looks[newLook].name+' 입히는 중…';hand.cancel();
    if(worn){drape.removeCloth(worn.cloth);worn.surface.dispose();worn.mesh.geometry.dispose();worn.material.dispose();worn=null;}
    mixer.stopAllAction();current=undefined;
    bones.forEach((b,i)=>{b.position.copy(rest[i].p);b.quaternion.copy(rest[i].q);b.scale.copy(rest[i].s);});
    actor.updateMatrixWorld(true);knees.move();drape.placeColliders();presentPose();
    worn=await fit(drape,actor,skin,newLook,segments,shades[newLook]);scene.add(worn.surface.mesh);currentLook=newLook;inspect.bind(worn);
    current=actions.get(motion)!;current.reset().fadeIn(.60).play();frozen=false;
    el('stage').dataset.look=newLook;
    load.hidden=true;rebuilding=false;sync();report('옷자락을 잡아당겨 보세요');
    for(const id of ['wardrobe','moves','fabric'])(el(id) as HTMLFieldSetElement).disabled=false;
    btn('reset').disabled=false;
  }
  async function step(){
    stepping=true;
    try {
      if(needFit){await refit();return;}
      if(!worn)return;
      const dt=drape.params.dt*nsteps;
      if(!frozen){
        mixer.update(dt);
        if(currentLook==='tee')sleeveRoom();
        if(currentLook==='pants')knees.makeTrouserRoom();
        clearHands();actor.updateMatrixWorld(true);
      }
      knees.move();
      worn.attachment.apply(worn.cloth);hand.advance(dt);
      inspect.prepare(worn);
      await drape.step(dt);
      const points=worn.mesh.geometry.getAttribute('position').array;
      if(!points.every(Number.isFinite))throw Error('천의 좌표를 계산하지 못했습니다.');
      presentPose();worn.surface.update();
      if(currentLook==='pants')knees.keepSurfaceOutside(worn.surface.mesh.geometry);
      hand.markAfterStep();inspect.update(worn);stage.dataset.steps=String(++stepCount);
    }catch(e){failed=true;showError(e);}finally{stepping=false;}
  }
  function loop(){
    if(!document.hidden){if(!failed&&!stepping)void step();orbit.update();renderer.render(scene,camera);}
    requestAnimationFrame(loop);
  }
  loop();
}
main().catch(showError);

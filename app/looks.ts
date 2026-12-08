import * as T from 'three';
import { Attachment,buildDress,buildShirt,sampleBody } from './garments';
import { Drape,SmoothSurface } from '../src/index';

import {buildPants} from './pants';

export const looks={
  pants:{name:'스트레이트 팬츠',color:'#394b6d',hem:.155,flare:0,neck:1.09},
  dress:{name:'미디 원피스',color:'#586ba6',hem:.53,flare:.34,neck:1.36},
  skirt:{name:'플레어 스커트',color:'#719880',hem:.62,flare:.56,neck:1.145},
  tee:{name:'반소매 티셔츠',color:'#bb7967',hem:1.01,flare:0,neck:0},
  gown:{name:'롱 원피스',color:'#8a658d',hem:.34,flare:.47,neck:1.36},
};
export type Look=keyof typeof looks;
export const colors=[['데님','#394b6d'],['인디고','#586ba6'],['세이지','#719880'],['테라코타','#bb7967'],['플럼','#8a658d'],['아이보리','#e4ddc7']];

export function makeFabric(color:string){
  const mat = new T.MeshPhysicalMaterial({color,roughness:.78,sheen:.56,sheenColor:0xe1dcd4,
    sheenRoughness:.8,side:T.DoubleSide,vertexColors:true});
  return mat;
}

export async function fit(drape:Drape,actor:T.Object3D,skin:T.SkinnedMesh[],look:Look,segments:number,color:string) {
  const preset=looks[look], body=sampleBody(skin);
  let geometry:T.BufferGeometry,pins:number[],start:Float32Array|undefined,attachment:Attachment;
  if(look==='pants'){
    const cut=buildPants(body.positions,segments);geometry=cut.geometry;pins=cut.pinned;
    attachment=new Attachment(pins,geometry.getAttribute('position').array,body);
  }else if(look==='tee'){
    const arm=new T.Vector3();
    actor.traverse(o=>{if(/LeftArm$/.test(o.name))o.getWorldPosition(arm);});
    const shirt=buildShirt(drape.backend==='cpu'?.03:.023,arm,preset.hem);
    geometry=shirt.geometry; pins=shirt.hung; start=shirt.worn;
    const upper=sampleBody(skin,/(Spine1|Spine2|LeftShoulder|RightShoulder)$/);
    for(const v of pins){
      let top=-Infinity;
      for(let i=0;i<upper.positions.length;i+=3){
        if(Math.hypot(upper.positions[i]-start[v*3],upper.positions[i+2]-start[v*3+2])<.025)
          top=Math.max(top,upper.positions[i+1]);
      }
      if(top>0)start[v*3+1]=Math.min(top,arm.y+.06)+.012;
    }
    attachment=new Attachment(pins,start,upper);
  }else{
    const cut=buildDress(body,{segments,hem:preset.hem,flare:preset.flare,ease:.019,neckline:preset.neck});
    geometry=cut.geometry; pins=cut.pinned;
    attachment=new Attachment(pins,geometry.getAttribute('position').array,body);
  }
  const material=makeFabric(color);
  const mesh=new T.Mesh(geometry,material);mesh.castShadow=mesh.receiveShadow=true;mesh.frustumCulled=false;
  const cloth=await drape.addCloth(mesh,{pin:pins,material:{density:.29,stretchStiffness:7,areaStiffness:15,
    bendStiffness:look==='skirt'?.0022:.00135,friction:.32},...(start?{start:{positions:start},contactRadius:.004}:{})});
  const surface=new SmoothSurface(mesh,1);
  // Weave and edging follow the vertices, so the trim stays sewn to the garment when pulled.
  const fine=surface.mesh.geometry, pos=fine.getAttribute('position');
  const shades=new Float32Array(pos.count*3);
  let bottom=Infinity;
  for(let i=0;i<pos.count;i++)bottom=Math.min(bottom,pos.getY(i));
  for(let i=0;i<pos.count;i++){
    const above=pos.getY(i)-bottom;
    const tint=above<.014?.69:above<.028?.89:1;
    shades.set([tint,tint,tint],3*i);
  }
  fine.setAttribute('color',new T.BufferAttribute(shades,3));
  return {cloth,mesh,surface,attachment,material,permanent:new Set(pins)};
}
export type Worn=Awaited<ReturnType<typeof fit>>;
export function drawSwatch(canvas:HTMLCanvasElement,look:Look){
  const g=canvas.getContext('2d')!;g.clearRect(0,0,120,66);g.save(); g.translate(60,3);
  const skirt=look==='skirt',tee=look==='tee',long=look==='gown';
  const outline=look==='pants'?[[-16,4],[16,4],[20,56],[5,56],[0,27],[-5,56],[-20,56]]:tee?[[-12,3],[-22,7],[-34,17],[-27,26],[-19,21],[-20,50],[20,50],[19,21],[27,26],[34,17],[22,7],[12,3],[7,8],[-7,8]]:
    skirt?[[-13,10],[-16,17],[-31,49],[-17,52],[0,53],[17,52],[31,49],[16,17],[13,10]]:
    [[-14,3],[-12,15],[-10,23],[-(long?29:25),long?57:48],[-9,long?60:52],[10,long?60:52],[long?29:25,long?57:48],[10,23],[12,15],[14,3],[5,5],[-5,5]];
  g.beginPath();outline.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.closePath();
  g.fillStyle=looks[look].color;g.fill();g.lineWidth=1.3;g.strokeStyle='#364641';g.stroke();g.clip();
  g.strokeStyle='#ffffff56';for(const x of [-10,-4,3,10]){g.beginPath();g.moveTo(x,skirt?15:23);g.lineTo(x*1.9,61);g.stroke();}g.restore();
}

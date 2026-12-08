import * as T from 'three';
import { Drape } from '../src/index';

// Xbot is articulated at the knee. Track both adjacent segments as well as the joint;
// the endpoint circles describe the space swept by the kneecap, not just its pivot.
export function legContacts(drape:Drape,bones:T.Bone[]) {
  const sides=['Left','Right'].map(side=>{
    function bone(suffix:string) {
      const found=bones.find(b=>b.name.endsWith(side+suffix));
      if(!found)throw new Error(side+' 다리 뼈를 찾을 수 없습니다.');
      return found;
    }
    const hip=bone('UpLeg'),knee=bone('Leg'),foot=bone('Foot');
    return [
      {from:knee,to:hip,at:.18,radius:.100},
      {from:knee,to:hip,at:.005,radius:.106},
      {from:knee,to:foot,at:.17,radius:.101},
    ];
  }).flat();
  const a=new T.Vector3(),b=new T.Vector3();
  function locate(anchor:typeof sides[number]){
    return anchor.from.getWorldPosition(a).lerp(anchor.to.getWorldPosition(b),anchor.at);
  }
  const spheres=sides.map(anchor=>drape.addSphere(locate(anchor),anchor.radius,true));
  // When two knees pass, leave room for both trouser tubes. Change only the
  // lateral thigh angle and only while the two padded knee volumes overlap.
  const thighs=[sides[0].to,sides[3].to], joints=[sides[0].from,sides[3].from];
  const left=new T.Vector3(),right=new T.Vector3(),axis=new T.Vector3();
  const direction=new T.Vector3(),target=new T.Vector3(),turn=new T.Quaternion(),parent=new T.Quaternion();
  function makeTrouserRoom(){
    joints[0].getWorldPosition(left);joints[1].getWorldPosition(right);
    thighs[0].getWorldPosition(a);thighs[1].getWorldPosition(b);axis.subVectors(a,b).normalize();
    const separation=left.sub(right),across=separation.dot(axis);
    const alongSq=Math.max(0,separation.lengthSq()-across*across);
    const clearance=.225;
    const extra=(Math.sqrt(Math.max(0,clearance*clearance-alongSq))-across)*.5;
    if(extra<=0)return;
    thighs.forEach((thigh,i)=>{
      direction.subVectors(joints[i].getWorldPosition(a),thigh.getWorldPosition(b));
      target.copy(direction).addScaledVector(axis,i===0?extra:-extra).normalize();
      turn.setFromUnitVectors(direction.normalize(),target);thigh.parent!.getWorldQuaternion(parent);
      thigh.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent));
    });
  }
  const triangle=new T.Triangle(), closest=new T.Vector3();
  function keepSurfaceOutside(geometry:T.BufferGeometry) {
    // Loop subdivision rounds sharp folds inward. Resolve the closest point of each
    // drawn triangle as well, including faces whose three corners miss the knee.
    const pos=geometry.getAttribute('position') as T.BufferAttribute, indices=geometry.index!;
    let changed=false;
    for(let pass=0;pass<4;pass++){
      let contacts=0;
      for(const {center,radius} of spheres){
        const r=radius-.005;
        for(let f=0;f<indices.count;f+=3){
          const ia=indices.getX(f),ib=indices.getX(f+1),ic=indices.getX(f+2);
          const ya=pos.getY(ia),yb=pos.getY(ib),yc=pos.getY(ic);
          if(Math.min(ya,yb,yc)>center.y+r || Math.max(ya,yb,yc)<center.y-r)continue;
          triangle.a.fromBufferAttribute(pos,ia);triangle.b.fromBufferAttribute(pos,ib);triangle.c.fromBufferAttribute(pos,ic);
          const {a,b,c}=triangle;
          if(Math.min(a.x,b.x,c.x)>center.x+r||Math.max(a.x,b.x,c.x)<center.x-r||
             Math.min(a.z,b.z,c.z)>center.z+r||Math.max(a.z,b.z,c.z)<center.z-r)continue;
          triangle.closestPointToPoint(center,closest).sub(center);
          let dist=closest.length();if(dist>=r-.0003)continue;
          if(dist<1e-8){triangle.getNormal(closest);dist=0;}else closest.multiplyScalar(1/dist);
          // Project intruding corners onto the supporting tangent at the contact.
          for(const [v,point] of [[ia,a],[ib,b],[ic,c]] as const){
            const depth=r-closest.dot(point)+closest.dot(center);
            if(depth>0){point.addScaledVector(closest,depth);pos.setXYZ(v,point.x,point.y,point.z);}
          }
          contacts++;
        }
      }
      if(!contacts)break;
      changed=true;
    }
    if(changed){pos.needsUpdate=true;geometry.computeVertexNormals();geometry.computeBoundingSphere();}
  }
  return {makeTrouserRoom,move:()=>sides.forEach((anchor,i)=>spheres[i].center.copy(locate(anchor))),keepSurfaceOutside};
}

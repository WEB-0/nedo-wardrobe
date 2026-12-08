import * as T from 'three';

/** Continuous trousers mesh: a waistband loop forks at a shared crotch saddle into
 * two separate leg loops. Each circumference is fitted to the model in its rest pose. */
export function buildPants(body:Float32Array,resolution:number) {
  const perLeg=2*Math.ceil(resolution*.32), around=2*perLeg;
  const xyz:number[]=[], faces:number[]=[], pinned:number[]=[];
  const crotch=.835, waist=1.09, cuff=.155;
  function section(h:number,side:number){
    const sample:number[][]=[];
    for(let i=0;i<body.length;i+=3){
      const x=body[i],y=body[i+1],z=body[i+2];
      if(Math.abs(y-h)<.028 && (side===0||side*x>.001))sample.push([x,z]);
    }
    if(!sample.length)throw Error('바지 단면을 만들 수 없습니다.');
    const xs=sample.map(p=>p[0]),zs=sample.map(p=>p[1]);
    const minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
    const cx=(minX+maxX)/2, cz=(minZ+maxZ)/2, rx=(maxX-minX)/2,rz=(maxZ-minZ)/2;
    const cover=Math.max(1,...sample.map(([x,z])=>Math.hypot((x-cx)/rx,(z-cz)/rz)));
    const ease=side===0?.014:.018+.010*Math.max(0,(.68-h)/.525);
    return {cx,cz,rx:Math.max(side ? .065 : 0,rx*cover)+ease,rz:Math.max(side ? .073 : 0,rz*cover)+ease};
  }
  function vertex(x:number,y:number,z:number,hold=false){const i=xyz.length/3;xyz.push(x,y,z);if(hold)pinned.push(i);return i;}
  function join(a:number[],b:number[],row:number){
    for(let s=0;s<a.length;s++){
      const n=(s+1)%a.length;
      if((s+row)%2)faces.push(a[s],b[s],a[n],a[n],b[s],b[n]);
      else faces.push(a[s],b[s],b[n],a[s],b[n],a[n]);
    }
  }
  const hipRows=8;let upper:number[]=[];
  for(let r=0;r<hipRows;r++){
    const h=waist+(crotch-waist)*r/hipRows, cut=section(h,0);
    const ring=Array.from({length:around},(_,s)=>{
      const theta=s*2*Math.PI/around-Math.PI/2;
      return vertex(cut.cx+cut.rx*Math.cos(theta),h,cut.cz+cut.rz*Math.sin(theta),r<=1);
    });
    if(upper.length)join(upper,ring,r);upper=ring;
  }
  const legRows=Math.round((crotch-cuff)/(.78/resolution));
  const bridge=vertex(0,crotch,section(crotch,0).cz);
  const fork:number[][]=[];
  for(const side of [1,-1]){
    let last:number[]=[];
    for(let r=0;r<=legRows;r++){
      const h=crotch+(cuff-crotch)*r/legRows,cut=section(h,side);
      const guideRow=[.73,.57,.25].some(y=>r===Math.round((crotch-y)/(crotch-cuff)*legRows));
      const ring=Array.from({length:perLeg},(_,s)=>{
        if(r===0 && s===0)return bridge;
        const theta=2*Math.PI*s/perLeg+(side===1?Math.PI:0);
        const joinEase=Math.max(0,1-r/3);
        const rx=T.MathUtils.lerp(cut.rx,Math.abs(cut.cx),joinEase);
        // Two isolated side-seam tacks guide each leg; the front of each knee stays free.
        const hold=guideRow && (s===Math.round(.34*perLeg)||s===Math.round(.66*perLeg));
        return vertex(cut.cx+rx*Math.cos(theta),h,cut.cz+cut.rz*Math.sin(theta),hold);
      });
      if(r===0)fork.push(ring);else join(last,ring,r);
      last=ring;
    }
  }
  join(upper,fork[0].concat(fork[1]),hipRows);
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geometry.setIndex(faces);geometry.computeVertexNormals();
  return {geometry,pinned};
}

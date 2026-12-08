import type {ColliderData} from './types';

/** Swept point vs translating sphere in relative coordinates. Use the entry tangent
 * when crossing so a fast point cannot emerge on the other side in one substep. */
export function guardSphere(point:Float64Array,old:Float64Array,i:number,c:ColliderData) {
  const x=point[i]-c.a[0], y=point[i+1]-c.a[1], z=point[i+2]-c.a[2];
  const ax=old[i]-c.a[0]+c.motion[0], ay=old[i+1]-c.a[1]+c.motion[1], az=old[i+2]-c.a[2]+c.motion[2];
  const dx=x-ax,dy=y-ay,dz=z-az, l2=dx*dx+dy*dy+dz*dz;
  const start=ax*ax+ay*ay+az*az-c.r*c.r, inward=ax*dx+ay*dy+az*dz;
  let nx=x,ny=y,nz=z;
  if(start>=0 && inward<0 && l2>1e-14){
    const disc=inward*inward-l2*start;
    if(disc>=0){
      const t=(-inward-Math.sqrt(disc))/l2;
      if(t>=0 && t<=1){nx=ax+t*dx;ny=ay+t*dy;nz=az+t*dz;}
    }
  }
  let length=Math.hypot(nx,ny,nz);
  if(length<1e-9){nx=0;ny=0;nz=1;length=1;}
  const push=(c.r-(nx*x+ny*y+nz*z)/length)/length;
  if(push>0){point[i]+=push*nx;point[i+1]+=push*ny;point[i+2]+=push*nz;}
}

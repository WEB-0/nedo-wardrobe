export interface IterationSample {
  /** Free-vertex energy gradient RMS before this iteration's update. */
  rms:number;
  /** Displacement actually applied to the watched vertex inside the optimizer loop. */
  displacement:number;
  /** Watched vertex, after graph aggregation, residual MLP and output normalization. */
  features:Float32Array;
}
export interface SolverTrace { vertex:number; iterations:IterationSample[]; }

export const TRACE_STRIDE=416; // RMS at 0, xyz update at 16, 96 features at 32.
export function decodeTrace(buffer:ArrayBuffer,vertex:number,count:number,half:boolean):SolverTrace {
  const view=new DataView(buffer);
  function f16(offset:number){
    const bits=view.getUint16(offset,true),sign=bits&0x8000?-1:1,e=(bits>>10)&31,m=bits&1023;
    if(e===31)return m?NaN:sign*Infinity;
    return sign*(e?(1+m/1024)*2**(e-15):m*2**-24);
  }
  const iterations=Array.from({length:count},(_,i)=>{
    const b=i*TRACE_STRIDE;
    return {rms:view.getFloat32(b,true),
      displacement:Math.hypot(...[16,20,24].map(k=>view.getFloat32(b+k,true))),
      features:Float32Array.from({length:96},(_,k)=>half?f16(b+32+2*k):view.getFloat32(b+32+4*k,true))};
  });
  return {vertex,iterations};
}

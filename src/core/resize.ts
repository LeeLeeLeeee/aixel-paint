// Accumulate covered area in premultiplied alpha, then return straight RGBA.
export function area(src:Uint8Array|Uint8ClampedArray, w:number,h:number,width:number,height:number){
  const out=new Uint8ClampedArray(width*height*4)
  if(w===width&&h===height){out.set(src);return out}
  const dx=w/width,dy=h/height
  for(let y=0;y<height;y++){
    const t=y*dy,b=Math.min(h,(y+1)*dy)
    for(let x=0;x<width;x++){
      const l=x*dx,r=Math.min(w,(x+1)*dx)
      let red=0,green=0,blue=0,a=0
      for(let j=Math.floor(t);j<b;j++){
        const weight=Math.min(b,j+1)-Math.max(t,j)
        for(let i=Math.floor(l);i<r;i++){
          const k=4*(j*w+i)
          const alpha=src[k+3]*weight*(Math.min(r,i+1)-Math.max(l,i))
          a+=alpha;red+=alpha*src[k];green+=alpha*src[k+1];blue+=alpha*src[k+2]
        }
      }
      if(!a)continue
      const p=4*(y*width+x)
      out[p]=Math.round(red/a);out[p+1]=Math.round(green/a);out[p+2]=Math.round(blue/a);out[p+3]=Math.round(a/(dx*dy))
    }
  }
  return out
}

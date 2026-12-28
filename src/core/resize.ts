import { turnHeight } from './turn'

// A four-way frame keeps room for swings: the body fills only turnHeight() of it.
export function characterHeight(reference: number | undefined, top: boolean, max: number) {
  const height = reference === undefined ? (top ? 576 : 384) : top ? reference / turnHeight(1) : reference
  return Math.min(max, Math.max(1, Math.round(height)))
}

export function initialPropHeight(reference: number | undefined, max: number) {
  return characterHeight(reference === undefined ? undefined : reference * 5 / 3, false, max)
}

export function propHeight(picture: {width:number;height:number}, height:number, tile:number) {
  return Math.max(1, Math.min(height, Math.floor(8 * tile * picture.height / picture.width)))
}

export type SamplingGrid={dx:number;dy:number;x:number;y:number;left:number;top:number}
// Accumulate covered area in premultiplied alpha, then return straight RGBA.
export function area(src:Uint8Array|Uint8ClampedArray, w:number,h:number,width:number,height:number,grid?:SamplingGrid){
  const out=new Uint8ClampedArray(width*height*4)
  if(!grid&&w===width&&h===height){out.set(src);return out}
  const {dx,dy,x:ox,y:oy,left,top}=grid??{dx:w/width,dy:h/height,x:0,y:0,left:0,top:0}
  for(let y=0;y<height;y++){
    const t=Math.max(0,top+(y-oy)*dy),b=Math.min(h,top+(y-oy+1)*dy)
    for(let x=0;x<width;x++){
      const l=Math.max(0,left+(x-ox)*dx),r=Math.min(w,left+(x-ox+1)*dx)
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

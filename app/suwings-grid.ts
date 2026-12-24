// The narrow recognition vocabulary keeps this pass small enough to run again
// on a Worker. Each descriptor is an ink-density grid (two cells per byte).
export type Region={x:number;y:number;w:number;h:number}
export function inkBounds(p:Uint8Array,stride:number,x0:number,y0:number,x1:number,y1:number,threshold=128):Region{
 let left=x1,right=x0-1,top=y1,bottom=y0-1
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)if(p[y*stride+x]<threshold){
  if(x<left)left=x
  if(x>right)right=x
  if(y<top)top=y
  if(y>bottom)bottom=y
 }
 return {x:left,y:top,w:Math.max(0,right-left+1),h:Math.max(0,bottom-top+1)}
}
export function features(p:Uint8Array,stride:number,b:Region,cols:number,rows:number){
 const cells=new Float32Array(cols*rows)
 if(!b.w||!b.h)return cells
 // Resample the area of every cell. A one-pixel translation in the original
 // screenshot should not destroy a thin stroke.
 const dx=b.w/cols,dy=b.h/rows
 for(let r=0;r<rows;r++){
  const y0=r*dy,y1=(r+1)*dy
  for(let c=0;c<cols;c++){
   const x0=c*dx,x1=(c+1)*dx
   let sum=0
   for(let y=Math.floor(y0);y<Math.min(b.h,Math.ceil(y1));y++){
    const height=Math.min(y1,y+1)-Math.max(y0,y)
    for(let x=Math.floor(x0);x<Math.min(b.w,Math.ceil(x1));x++){
     const ink=255-p[(b.y+y)*stride+b.x+x]
     sum+=ink*height*(Math.min(x1,x+1)-Math.max(x0,x))
    }
   }
   cells[r*cols+c]=sum/(dx*dy*255)
  }
 }
 return cells
}
export function decodeGrid(encoded:string){
 const bytes=atob(encoded),cells=new Float32Array(bytes.length*2)
 for(let i=0;i<bytes.length;i++){
  const b=bytes.charCodeAt(i)
  cells[2*i]=(b>>4)/15
  cells[2*i+1]=(b&15)/15
 }
 return cells
}

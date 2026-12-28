import {inkBounds} from './suwings-grid.ts'

// Share the exact destination rectangles with the cropper. The white space
// around each rectangle is padding, not evidence of a light background.
export const reviewFields=[0,1].flatMap(k=>[
 {row:k*6,label:true,x:40,y:3+k*112,w:240,h:42},
 {row:k*6,label:false,x:16,y:52+k*112,w:288,h:56}
])

export function reviewPixels(rgba:Uint8ClampedArray){
 const pixels=new Uint8Array(320*224).fill(255)
 let darkMode=false
 for(const {x,y,w,h,label} of reviewFields){
  // Some mobile browsers darken only the value cells. Decide separately
  // for each field, before the light-mode contrast curve clips the strokes.
  let dark=0
  for(let j=y;j<y+h;j++)for(let i=j*320+x;i<j*320+x+w;i++){
   if((3*rgba[4*i]+6*rgba[4*i+1]+rgba[4*i+2])<1280)dark++
  }
  const invert=dark>w*h*.6
  if(invert)darkMode=true
  for(let j=y;j<y+h;j++)for(let i=j*320+x;i<j*320+x+w;i++){
   const v=(3*rgba[4*i]+6*rgba[4*i+1]+rgba[4*i+2])/10
   const tone=invert?(255-v)*1.25:label?(v-65)*1.88:(v-15)*1.12
   pixels[i]=Math.max(0,Math.min(255,Math.round(tone)))
  }
 }
 return {pixels,darkMode}
}

// The operator, never this check, decides eligibility for hand-picked cells.
// Reject blank, incomplete or flooded regions before saving any review card.
export function hasReviewCells(p:Uint8Array){
 if(p.length!==320*224)return false
 return [[0,48,14],[48,112,62],[112,160,32],[160,224,16]].every(([top,end,min])=>{
  const {w,h}=inkBounds(p,320,0,top,320,end,155)
  if(w<min||h<7)return false
  let dark=0
  for(let i=top*320;i<end*320;i++)if(p[i]<155)dark++
  return dark>=min*2&&dark<w*h*.85
 })
}

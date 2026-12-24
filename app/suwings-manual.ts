import {inkBounds} from './suwings-grid.ts'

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

import {marks,digitSets,inactive} from './suwings-model.js'
import {features,inkBounds,decodeGrid} from './suwings-grid.ts'
import type {Region} from './suwings-grid.ts'

const templates=marks.map(row=>row.map(decodeGrid))
const otherStatus=inactive.map(decodeGrid)
const fonts=digitSets.map(font=>font.map(decodeGrid))
// Correlate shape rather than absolute brightness. Reject constant patches.
function score(a:Float32Array,b:Float32Array){
 let x=0,y=0,xx=0,yy=0,xy=0
 for(let i=0;i<a.length;i++){
  x+=a[i];y+=b[i];xx+=a[i]*a[i];yy+=b[i]*b[i];xy+=a[i]*b[i]
 }
 const n=a.length
 const denom=(xx-x*x/n)*(yy-y*y/n)
 return denom>0?(xy-x*y/n)/Math.sqrt(denom):0
}

function segments(p:Uint8Array,t:number){
 const parts:Region[]=[]
 let start=-1,top=112,bottom=47
 for(let x=0;x<320;x++){
  let ink=false
  for(let y=48;y<112;y++)if(p[y*320+x]<t){
   ink=true;top=Math.min(top,y);bottom=Math.max(bottom,y)
  }
  if(ink&&start===-1)start=x
  if(!ink&&start!==-1){
   parts.push({x:start,y:top,w:x-start,h:bottom-top+1})
   if(parts.length>10)return []
   start=-1;top=112;bottom=47
  }
 }
 return start<0&&parts.length===10?parts:[]
}

function readID(p:Uint8Array,row:Region){
 // Fine serif strokes can be only one pixel wide in the mobile webview.
 // Try a second threshold only if the first could not separate ten digits.
 let parts=segments(p,128)
 if(!parts.length)parts=segments(p,165)
 if(!parts.length)return ''
 let number=''
 for(const [i,part] of parts.entries()){
  const ratio=part.w/part.h
  if(part.h<row.h*.78||ratio<.16||ratio>1.03||
   Math.abs(part.x+part.w/2-(row.x+row.w*(i+.5)/10))>row.w*.043)return ''
  // A very narrow serif 1 loses both ends at low resolutions. Check the
  // entire vertical stem rather than stretching a tiny region into a glyph.
  if(ratio<.33){
   let solid=0
   for(let y=part.y;y<part.y+part.h;y++){
    let dark=false
    for(let x=part.x;x<part.x+part.w;x++)if(p[y*320+x]<140)dark=true
    if(dark)solid++
   }
   if(solid<.83*part.h)return ''
   number+='1'
   continue
  }
  const grid=features(p,320,part,12,18)
  let best=-1,second=-1,digit=-1
  for(let j=0;j<10;j++){
   let confidence=-1
   for(const font of fonts)confidence=Math.max(confidence,score(grid,font[j]))
   if(confidence>best){second=best;best=confidence;digit=j}
   else if(confidence>second)second=confidence
  }
  if(best<.64||best-second<.085)return ''
  number+=digit
 }
 return number
}

type Reading={state:'invalid'|'ineligible'|'review'|'approved';number:string}
const invalid:Reading={state:'invalid',number:''}
const ineligible:Reading={state:'ineligible',number:''}
const bounds=(p:Uint8Array,top:number,bottom:number)=>inkBounds(p,320,0,top,320,bottom)
function half(grid:Float32Array,side:number){
 const a=new Float32Array(14*16)
 for(let y=0;y<16;y++){
  const start=y*28+side*14
  a.set(grid.subarray(start,start+14),y*14)
 }
 return a
}

// Re-read the actual cropped cells on the server. No OCR text or status
// supplied by the client is trusted. Only one exact value is eligible.
export function inspectSuwings(p:Uint8Array):Reading{
 if(p.length!==320*224)return invalid
 const numberLabel=bounds(p,0,48),id=bounds(p,48,112)
 const statusLabel=bounds(p,112,160),value=bounds(p,160,224)
 if(numberLabel.w<30||numberLabel.w>65||statusLabel.w<65||statusLabel.w>119||
  id.w<120||id.w>254||id.h<12||id.h>43||value.h<11||value.h>46||value.w<31)return invalid
 const label=features(p,320,numberLabel,24,14)
 const status=features(p,320,statusLabel,48,14)
 const form=Math.max(...templates.map(([a,b])=>Math.min(score(label,a),score(status,b))))
 if(form<.5)return invalid
 // Match the entire value, and each syllable separately. '휴학' shares its
 // second syllable with 재학. ‘학적변동상태’ never enters this image.
 const token=features(p,320,value,28,16)
 const positive=Math.max(...templates.map(([, ,yes])=>Math.min(
  score(token,yes),score(half(token,0),half(yes,0)),score(half(token,1),half(yes,1))
 )))
 const negative=Math.max(...otherStatus.map(no=>score(token,no)))
 if((negative>=.58&&negative>positive+.05)||value.w>100)return ineligible
 const number=readID(p,id)
 const clear=form>=.76&&positive>=.8&&positive>negative+.12&&value.w>=50&&value.w<=88&&
  value.w/value.h>=1.75&&value.w/value.h<=3.1&&Math.abs(value.x+value.w/2-160)<13&&number.length===10
 return {state:clear?'approved':'review',number}
}

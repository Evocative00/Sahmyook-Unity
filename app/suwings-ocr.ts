import {marks,digitSets,inactive} from './suwings-model.js'
import {features,inkBounds,decodeGrid} from './suwings-grid.ts'
import type {Region} from './suwings-grid.ts'

import {marksExtra,inactiveExtra,digitsExtra,oldStyleDigits} from './suwings-prototypes.js'
import type {ReviewReason} from './suwings-reasons'

// Zero-mean vectors turn correlation into a dot product. Normalize the fixed
// descriptors once, not once per comparison on every Worker request.
function unit(grid:Float32Array){
 const v=new Float32Array(grid.length)
 let sum=0,norm=0
 for(let i=0;i<grid.length;i++)sum+=grid[i]
 const mean=sum/grid.length
 for(let i=0;i<v.length;i++){v[i]=grid[i]-mean;norm+=v[i]*v[i]}
 if(norm>0){
  const scale=1/Math.sqrt(norm)
  for(let i=0;i<v.length;i++)v[i]*=scale
 }
 return v
}
function score(a:Float32Array,b:Float32Array){
 let xy=0
 // All template dimensions contain a multiple of four cells.
 for(let i=0;i<a.length;i+=4)xy+=a[i]*b[i]+a[i+1]*b[i+1]+a[i+2]*b[i+2]+a[i+3]*b[i+3]
 return xy
}

// Compare the original strokes and a second, slightly smoothed rendering.
// A one-pixel offset can otherwise disproportionately penalize thin fonts.
function describe(grid:Float32Array,width:number){
 const smooth=new Float32Array(grid.length)
 for(let i=0;i<grid.length;i++){
  const col=i%width
  smooth[i]=(grid[i]*4+(col?grid[i-1]:grid[i])+(col+1<width?grid[i+1]:grid[i])+
   (grid[i-width]??grid[i])+(grid[i+width]??grid[i]))/8
 }
 return {raw:unit(grid),smooth:unit(smooth)}
}
type Glyph=ReturnType<typeof describe>
function similarity(a:Glyph,b:Glyph){
 return .35*score(a.raw,b.raw)+.65*score(a.smooth,b.smooth)
}
function statusWord(grid:Float32Array){
 return [describe(grid,28),describe(half(grid,0),14),describe(half(grid,1),14)]
}

// The dashboard also imports this module. Decode the fixed templates only
// after a crop passes the geometry checks, then reuse them across readings.
function buildModel(){
 const templates=[...marks,...marksExtra].map(([id,status,yes])=>({
  id:describe(decodeGrid(id),24),status:describe(decodeGrid(status),48),yes:statusWord(decodeGrid(yes))
 }))
 const otherStatus=[...inactive,...inactiveExtra].map(s=>describe(decodeGrid(s),28))
 const fonts=[...digitSets,...digitsExtra].map(font=>font.map(s=>unit(decodeGrid(s))))
 const oldStyle=oldStyleDigits.map(font=>font.map(s=>unit(decodeGrid(s))))
 return {templates,otherStatus,fonts,oldStyle}
}
let cachedModel:ReturnType<typeof buildModel>|undefined
function getModel(){
 return cachedModel??=buildModel()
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
 // Fine strokes can vanish on mobile, or bleed into the next digit after
 // compression. Retry segmentation only, never an ambiguous digit match.
 let parts=segments(p,128)
 if(!parts.length)parts=segments(p,165)
 if(!parts.length)parts=segments(p,96)
 if(!parts.length)parts=segments(p,72)
 if(!parts.length)return ''
 // Old-style figures have ascenders, descenders and shorter 0/1/2.
 // Require this pattern across the whole line, with its own templates and
 // higher confidence. Don't relax the geometry of ordinary lining figures.
 const varied=parts.some(r=>r.h<row.h*.78)
 const {oldStyle,fonts}=getModel()
 const candidates=varied?oldStyle:fonts
 let number=''
 for(const [i,part] of parts.entries()){
  const ratio=part.w/part.h
  if(part.h<row.h*(varied ? .52 : .78)||ratio<.16||ratio>(varied?1.3:1.03)||
   Math.abs(part.x+part.w/2-(row.x+row.w*(i+.5)/10))>row.w*.043)return ''
  // A very narrow serif 1 loses both ends at low resolutions. Check the
  // entire vertical stem rather than stretching a tiny region into a glyph.
  if(ratio<.33){
   if(varied)return ''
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
  const grid=unit(features(p,320,part,12,18))
  let best=-1,second=-1,digit=-1
  for(let j=0;j<10;j++){
   let confidence=-1
   for(const font of candidates)confidence=Math.max(confidence,score(grid,font[j]))
   if(confidence>best){second=best;best=confidence;digit=j}
   else if(confidence>second)second=confidence
  }
  if(best<(varied ? .76 : .64)||best-second<.085)return ''
  if(varied){
   const ascender=digit===6||digit===8,descender=digit>2&&!ascender
   const top=(part.y-row.y)/row.h,bottom=(part.y+part.h-row.y)/row.h
   if(Math.abs(top-(ascender?0:.2))>.14||Math.abs(bottom-(descender?1:.8))>.14)return ''
  }
  number+=digit
 }
 return number
}

type Reading={state:'invalid'|'ineligible'|'approved';number:string;reason?:never}|
 {state:'review';number:string;reason:ReviewReason}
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

function readStatus(p:Uint8Array,value:Region){
 // Check the entire value and both syllables with the same font.
 // 휴학 shares the second syllable. Never match a substring of 재학예정.
 const {templates,otherStatus}=getModel()
 const token=statusWord(features(p,320,value,28,16))
 const positive=Math.max(...templates.map(({yes})=>Math.min(
  similarity(token[0],yes[0]),similarity(token[1],yes[1]),similarity(token[2],yes[2])
 )))
 const negative=Math.max(...otherStatus.map(no=>similarity(token[0],no)))
 const geometry=value.w>=50&&value.w<=88&&value.w/value.h>=1.75&&value.w/value.h<=3.1&&Math.abs(value.x+value.w/2-160)<13
 return {positive,negative,geometry}
}

// Re-read the actual cropped cells on the server. No OCR text or status
// supplied by the client is trusted. Only one exact value is eligible.
export function inspectSuwings(p:Uint8Array):Reading{
 if(p.length!==320*224)return invalid
 const numberLabel=bounds(p,0,48),id=bounds(p,48,112)
 const statusLabel=bounds(p,112,160),value=bounds(p,160,224)
 if(numberLabel.w<30||numberLabel.w>65||statusLabel.w<65||statusLabel.w>119||
  id.w<120||id.w>254||id.h<12||id.h>43||value.h<11||value.h>46||value.w<31)return invalid
 const {templates}=getModel()
 const label=describe(features(p,320,numberLabel,24,14),24)
 const status=describe(features(p,320,statusLabel,48,14),48)
 const form=Math.max(...templates.map(t=>Math.min(similarity(label,t.id),similarity(status,t.status))))
 if(form<.5)return invalid
 if(value.w>100)return ineligible
 const {positive,negative,geometry}=readStatus(p,value)
 const other=negative>=.65&&negative>positive+.1
 let recognized=geometry&&positive>=.8&&positive>negative+.12
 // Thin strokes on the perimeter can disappear at the first threshold.
 // Only expand the bounds, never trim a prefix/suffix. A conflicting
 // classification may prompt a retake but cannot lead to auto-approval.
 if(!recognized){
  const wide=inkBounds(p,320,0,160,320,224,190)
  const retry=wide.w!==value.w||wide.h!==value.h?readStatus(p,wide):null
  const recovered=retry?.geometry&&retry.positive>=.86&&retry.positive>retry.negative+.15
  if(other&&!recovered)return ineligible
  recognized=!!recovered&&!other&&positive>=.6&&positive>negative
 }
 const number=readID(p,id)
 const reason=form<.76?'labels':!recognized?(geometry?'status':'position'):number.length!==10?'digits':null
 return reason?{state:'review',number,reason}:{state:'approved',number}
}

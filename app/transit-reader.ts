import type {Reader} from './receipt-reader'

export type TransitRow={amount:number;vehicle:'bus'|'subway'|'mixed';date:string;time:string}
type Bounds={left:number;top:number;width:number;height:number}
type Line={text:string;y:number;height:number;bounds?:Bounds}

const notRide=/잔액|충전|입금|환불|취소|반환|환급|적립|쿠폰|포인트|마일리지|보증금|할인액|할인금액|예치금|한도|누적|총액|합계|정기권|무제한|기후동행|예상|예정|실패|미승인|미결제|승인거절|택시|고속버스|시외버스|KTX|환전|balance|refund|cancel|deposit|topup|reward|cashback/i
const clean=(s:string)=>s.normalize('NFKC').replace(/[−–—]/g,'-')
 .replace(/\.\s*(?=\d{1,2}:)/g,'|').replace(/(\d)\s+(?=\d)/g,'$1|').replace(/\s+/g,'')
function vehicleOf(s:string):TransitRow['vehicle']|''{
 const bus=/버스|(?:^|[^a-z])bus(?![a-z])/i.test(s),subway=/지하철|전철|도시철도|[1-9]호선|subway|metro/i.test(s)
 return bus&&subway?'mixed':bus?'bus':subway?'subway':''
}

// Keep zero fares and credits as boundaries so their labels never attach to the next fare.
function fares(s:string){
 const values:number[]=[]
 // A space or OCR substitution inside a number must not turn its tail into a fare.
 const broken=/\d[|oIl]\d{2,3}(?:원|krw)/i.test(s)&&!/\d:\d\d\|\d{2,3}(?:원|krw)/i.test(s)
 const labelled=/요금|운임|이용금액|차감액|결제금액/.test(s)
 for(const m of s.matchAll(/([+-]?)([₩\\w]?)([+-]?)(\d[\d,.]*)(원|krw)?/gi)){
  const [,prefix,currency,sign,value,unit]=m
  if(!currency&&!unit&&!(labelled&&/^\d{1,3},\d{3}$/.test(value)))continue
  const amount=Number(value.replace(/[,.]/g,''))
  const valid=!broken&&/^[1-9](?:\d{1,5}|\d{0,2}[,.]\d{3})$/.test(value)&&prefix!=='+'&&sign!=='+'
  values.push(valid&&amount<=100000?amount:0)
 }
 return values
}

const pad=(s:string)=>s.padStart(2,'0')
function stamps(s:string){
 const dates=new Set<string>(),times=new Set<string>()
 for(const m of s.matchAll(/(?:^|[^\d./-])(?:(20\d{2}|\d\d)[년./-])?(\d\d?)[월./-](\d\d?)일?(?!\d|[./-]\d)/g)){
  const suffix=pad(m[2])+'-'+pad(m[3])
  const full=(m[1]?(m[1].length===2?'20':'')+m[1]:'2000')+'-'+suffix
  const date=new Date(full+'T00:00:00Z')
  if(Number.isFinite(date.getTime())&&date.toISOString().startsWith(full))dates.add(m[1]?full:suffix)
 }
 for(const m of s.replace(/오전|오후/g,'|$&').matchAll(/(?:^|[^\d:])(오전|오후)?(\d\d?)[:시]([0-5]\d)(?!\d)/g)){
  let hour=Number(m[2])
  if(m[1]){
   if(!hour||hour>12)continue
   hour=hour%12+(m[1]==='오후'?12:0)
  }
  if(hour<24)times.add(pad(String(hour))+':'+m[3])
 }
 return {date:dates.size===1?[...dates][0]:'',time:times.size===1?[...times][0]:''}
}

// Sparse OCR separates left and right columns. Rebuild lines by baseline proximity.
function layout(tsv:string):Line[]{
 const words=[]
 for(const item of tsv.split('\n').slice(0,3500)){
  const cells=item.split('\t')
  if(cells[0]!=='5'||!cells[11]?.trim())continue
  const x=Number(cells[6]),height=Number(cells[9]),y=Number(cells[7])+height/2
  const width=Number(cells[8])
  if(width>0&&height>0&&Number.isFinite(x+y+width))words.push({x,y,width,height,text:cells[11].trim()})
 }
 words.sort((a,b)=>a.y-b.y)
 const groups:typeof words[]=[]
 for(const word of words){
  const group=groups[groups.length-1]
  if(group&&word.y-group[0].y<=Math.min(group[0].height,word.height)*.6)group.push(word)
  else groups.push([word])
 }
 return groups.map(group=>{
  const {y,height}=group[0]
  group.sort((a,b)=>a.x-b.x)
  let top=Infinity,bottom=0,right=0
  const left=group[0].x
  for(const w of group){
   top=Math.min(top,w.y-w.height/2);bottom=Math.max(bottom,w.y+w.height/2);right=Math.max(right,w.x+w.width)
  }
  return {y,height,text:clean(group.map(w=>w.text).join(' ')),bounds:{left,top,width:right-left,height:bottom-top}}
 })
}

// Compare normalized ink contours. A repeated tiny label may lose one
// syllable after JPEG resampling. This never supplies or changes digits.
function labelMatch(ctx:CanvasRenderingContext2D,a:Bounds,b:Bounds){
 if(b.width<3||b.height<3||Math.abs(a.left-b.left)>a.height*.5||Math.abs(a.height-b.height)>a.height*.25||
    Math.abs(a.width-b.width)>a.width*.18)return false
 const first=ctx.getImageData(a.left,a.top,a.width,a.height).data
 const second=ctx.getImageData(b.left,b.top,b.width,b.height).data
 // Solid masks and empty crops carry no evidence, even when identical.
 const hasInk=(pixels:Uint8ClampedArray)=>{
  let ink=0
  for(let i=0;i<pixels.length;i+=4)if(pixels[i]<128)ink++
  const ratio=ink*4/pixels.length
  return ratio>.08&&ratio<.92
 }
 if(!hasInk(first)||!hasInk(second))return false
 let best=0
 for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
  let common=0,total=0
  for(let y=0;y<a.height;y++)for(let x=0;x<a.width;x++){
   const bx=Math.round(x*(b.width-1)/(a.width-1))+dx,by=Math.round(y*(b.height-1)/(a.height-1))+dy
   const v=255-first[(y*a.width+x)*4]
   const w=bx<0||by<0||bx>=b.width||by>=b.height?0:255-second[(by*b.width+bx)*4]
   common+=Math.min(v,w);total+=v+w
  }
  if(total>0)best=Math.max(best,2*common/total)
 }
 return best>=.75
}

function repeatedLabels(lines:Line[],canvas:HTMLCanvasElement,scale:number){
 const known=lines.filter(l=>/^(지하철|시내버스|마을버스|도시철도|광역버스)$/.test(l.text)&&l.bounds)
 if(!known.length)return
 const ctx=canvas.getContext('2d')
 if(!ctx)return
 let budget=10
 for(const line of lines){
  const box=line.bounds
  if(!box||box.height>14*scale||box.width>6*box.height||box.height<3||box.width<3||
     !/^[가-힣]{3,4}$/.test(line.text)||vehicleOf(line.text)||notRide.test(line.text))continue
  for(const other of known){
   if(other.text.length!==line.text.length||[...other.text].filter((ch,i)=>ch!==line.text[i]).length!==1)continue
   if(budget--<=0)return
   if(other.bounds&&labelMatch(ctx,box,other.bounds)){line.text=other.text;break}
  }
 }
}

function extract(lines:Line[]){
 const entries=lines.slice(0,500).map((line,i)=>({...line,i,amounts:fares(line.text),vehicle:vehicleOf(line.text),blocked:notRide.test(line.text)}))
 const amounts=entries.filter(e=>e.amounts.length)
 // Consecutive two-line entries can be equidistant. Use unambiguous pairs
 // at the ends of the list to infer which side contains the secondary line.
 function side(test:(e:typeof entries[number])=>boolean){
  let score=0
  for(const line of amounts){
   if(line.blocked||test(line))continue
   for(const offset of [-1,1]){
    const other=entries[line.i+offset]
    if(other&&!other.blocked&&!other.amounts.length&&test(other))score+=offset
   }
  }
  return Math.sign(score)
 }
 const labelSide=side(e=>!!e.vehicle)
 const stampSide=side(e=>/\d[:시월./-]\d/.test(e.text))
 const rows:TransitRow[]=[]
 for(const line of amounts){
  if(line.blocked||line.amounts.length!==1||!line.amounts[0])continue
  const neighbors=entries.slice(Math.max(0,line.i-2),line.i+3).filter(e=>{
   if(e===line)return true
   const distance=Math.abs(e.y-line.y)
   if(distance>Math.min(e.height,line.height)*3.8||e.amounts.length)return false
   // A nearby fare on the same side owns its own label. Never borrow it.
   const preferred=e.vehicle?labelSide:stampSide
   return !amounts.some(other=>{
    if(other===line)return false
    const gap=Math.abs(e.y-other.y)
    return gap<distance||gap===distance&&Math.sign(e.y-line.y)!==preferred
   })
  })
  if(neighbors.some(e=>e.blocked&&(/환불|취소|환급|미결제|결제실패/.test(e.text)||Math.abs(e.i-line.i)===1)))continue
  const labels=neighbors.filter(e=>e.vehicle&&!e.blocked)
  if(!line.vehicle&&labels.length!==1)continue
  const vehicle=line.vehicle||labels[0]?.vehicle
  if(!vehicle)continue
  const details=neighbors.filter(e=>!e.blocked&&(!e.vehicle||e===line||!line.vehicle)&&
    !/(?:입금|충전|잔액|결제|승인|발급|조회|적립)(?:일|시|날짜)/.test(e.text))
  const {date,time}=stamps(details.map(e=>e.text).join('|'))
  rows.push({amount:line.amounts[0],vehicle,date,time})
  if(rows.length>=20)break
 }
 return rows
}

export function parseTransitRows(text:string,tsv?:string|null,sample?:{canvas:HTMLCanvasElement;scale:number}){
 if(tsv){
  const lines=layout(tsv)
  if(sample)repeatedLabels(lines,sample.canvas,sample.scale)
  return extract(lines)
 }
 const lines=text.slice(0,30000).split(/\r?\n/).map(clean).filter(Boolean)
 return extract(lines.map((text,y)=>({text,y,height:1})))
}

// Lift small, low-contrast secondary labels without amplifying colored icons.
function enhance(image:HTMLCanvasElement){
 const out=document.createElement('canvas')
 const scale=Math.min(3,3000/Math.max(image.width,image.height),Math.sqrt(6000000/(image.width*image.height)))
 out.width=Math.round(image.width*scale);out.height=Math.round(image.height*scale)
 const g=out.getContext('2d',{willReadFrequently:true})
 if(!g)return
 g.fillStyle='#fff';g.fillRect(0,0,out.width,out.height)
 g.imageSmoothingQuality='high';g.drawImage(image,0,0,out.width,out.height)
 const pixels=g.getImageData(0,0,out.width,out.height),p=pixels.data
 let light=0
 for(let i=0;i<p.length;i+=64)if(p[i]>128)light++
 const dark=light<p.length/128
 for(let i=0;i<p.length;i+=4){
  const hi=Math.max(p[i],p[i+1],p[i+2]),lo=Math.min(p[i],p[i+1],p[i+2])
  const value=dark?255-lo:hi
  p[i]=p[i+1]=p[i+2]=hi-lo>60?255:(value-210)*7+128
 }
 g.putImageData(pixels,0,0)
 return out
}

export async function readTransitRows(worker:Reader,image:HTMLCanvasElement,text:string,_eventDate:string):Promise<TransitRow[]>{
 const base=parseTransitRows(text)
 const enhanced=enhance(image)
 if(!enhanced)return base
 try{
  const {data}=await worker.recognize(enhanced,{tessedit_pageseg_mode:'11'},{text:true,tsv:true})
  const found=parseTransitRows(data.text,data.tsv,{canvas:enhanced,scale:enhanced.width/image.width})
  // Never combine money and time from two independent recognition passes.
  if(found.length!==base.length)return found.length>base.length?found:base
  const completeness=(rows:TransitRow[])=>rows.reduce((n,r)=>n+Number(!!r.date)+Number(!!r.time),0)
  return completeness(found)>=completeness(base)?found:base
 }finally{enhanced.width=enhanced.height=0}
}

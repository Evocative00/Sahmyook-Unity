import {parseBusText,type BusReading} from './bus-reader.ts'
import type {BusKind} from './bus-claim.ts'
import {validDate,validTime} from './kakao-rules.ts'
import {transportLabels,withLocalReader} from './receipt-reader.ts'
import {readCoach} from './coach-reader.ts'
import {readTransitRows,type TransitRow} from './transit-reader.ts'

type CoachFields=Partial<Pick<BusReading,'amount'|'vehicle'|'date'|'time'>>
type Scan={bus:BusReading;rows?:TransitRow[];wrongMode:boolean;railDetected:boolean}

// A generic "버스" token can be the only legible part of an intercity title.
// Keep the warning unless a printed ticket is independently confirmed.
export function possibleCoach(base:BusReading,text:string):BusReading{
 if(base.vehicle!=='bus'||!base.flags.includes('unreadable')||!base.flags.includes('wrong'))return base
 const compact=text.replace(/\s/g,'')
 if(/택시|KTX|SRT|무궁화호|새마을호|ITX|시내버스|마을버스|교통카드|지하철|전철/i.test(compact)||
  !/승객용|회수용|좌석|승차홈|seatno|platform/i.test(compact))return base
 return {...base,flags:base.flags.filter(f=>f!=='wrong')}
}

function blocked(base:BusReading){
 return base.flags.some(f=>f==='cancel'||f==='estimate'||f==='pass'||f==='wrong')
}

// The layout reader can distinguish a blank departure box from a timestamp
// printed on a different part of the ticket. Preserve an explicit blank.
export function coachReading(base:BusReading,fields:CoachFields):BusReading{
 if(blocked(base)||fields.vehicle!=='coach')return base
 const date=fields.date??base.date,time=fields.time??base.time
 const amount=fields.amount??base.amount
 const conflict=!!(base.amount&&fields.amount&&base.amount!==fields.amount)
 const flags=new Set<BusReading['flags'][number]>(base.flags)
 flags.delete('unreadable')
 if(conflict)flags.add('ambiguous')
 if(!(Number.isSafeInteger(amount)&&amount>0&&amount<=1000000))flags.add(date?'ambiguous':'unreadable')
 return {date:validDate(date)?date:'',time:validTime(time)?time:'',vehicle:'coach',nearby:false,
  amount:flags.size?0:amount,flags:[...flags]}
}

// Multiple rows stay in UI state. Do not infer a direction or promote one
// transaction, a wallet balance or the sum of the screen to a verified fare.
export function transitReading(base:BusReading,rows:TransitRow[]):Pick<Scan,'bus'|'rows'>{
 if(!rows.length||blocked(base))return {bus:base}
 if(rows.length===1&&base.amount===rows[0].amount&&!base.flags.length)return {bus:base}
 if(rows.length===1&&base.amount&&base.amount!==rows[0].amount){
  return {bus:{...base,amount:0,flags:['ambiguous']}}
 }
 const vehicle=rows.every(r=>r.vehicle===rows[0].vehicle)?rows[0].vehicle:'mixed'
 const multiple=rows.length>1||base.flags.includes('multiple')
 return {bus:{vehicle,date:'',time:'',amount:0,nearby:false,flags:[multiple?'multiple':'ambiguous']},rows}
}

function draw(bitmap:ImageBitmap,edge:number){
 const scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height))
 const canvas=document.createElement('canvas')
 canvas.width=Math.max(1,Math.round(bitmap.width*scale))
 canvas.height=Math.max(1,Math.round(bitmap.height*scale))
 const ctx=canvas.getContext('2d')
 if(!ctx)throw Error()
 ctx.fillStyle='#fff'
 ctx.fillRect(0,0,canvas.width,canvas.height)
 ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
 return canvas
}

async function originalImage(file:File){
 const bitmap=await createImageBitmap(file)
 try{return draw(bitmap,2400)}
 finally{bitmap.close()}
}

export async function scanBus(src:string,file:File|undefined,kind:BusKind,date:string,signal:AbortSignal):Promise<Scan>{
 if(!/^data:image\/(?:jpeg|png|webp);base64,/i.test(src))throw Error('이미지를 확인하세요.')
 let fallback:Scan|undefined
 try{
  return await withLocalReader(async worker=>{
   const text=(await worker.recognize(src)).data.text
   const base=parseBusText(text,kind,date)
   const labels=transportLabels(text)
   fallback={bus:base,...labels}
   const candidate=kind==='coach'?possibleCoach(base,text):base
   if(!file||signal.aborted||blocked(candidate)||labels.wrongMode||labels.railDetected||
     base.amount&&base.date&&base.time&&!base.flags.length)return fallback
   const canvas=await originalImage(file)
   try{
    if(signal.aborted)return fallback
    if(kind==='coach'){
     const fields=await readCoach(worker,canvas,text,date)
     if(!fields.vehicle||candidate!==base&&(!fields.date||!fields.amount))return fallback
     return {...labels,bus:coachReading(candidate,fields)}
    }
    return {...labels,...transitReading(base,await readTransitRows(worker,canvas,text,date))}
   }finally{canvas.width=canvas.height=0}
  },signal)
 }catch(error){
  // A failed second pass must not erase earlier warnings about this document.
  if(fallback&&!signal.aborted)return fallback
  throw error
 }
}

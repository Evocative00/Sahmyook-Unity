'use client'

import {useEffect,useMemo,useRef,useState} from 'react'
import {CheckCircle2,ClipboardCheck,ScanLine} from 'lucide-react'
import {suggestedFare} from './application-flow'
import {checkReceiptAmounts,ordinaryAmounts,sharedDirections,type ReceiptAllocation} from './receipt-amounts'
import {interpretReceipt,readText,transportLabels,receiptHash,reportsFor,type Reading} from './receipt-reader'

import {ktxFare,type ReceiptPic} from './receipt-files'
import type {BusReading} from './bus-reader'
import type {TransitRow} from './transit-reader'
import {assessBus,unreadableBus,type BusKind} from './bus-claim'
import {requiresCheckin} from './ktx-checkin'
import {ktxEvent} from './ktx'
import type {KakaoTrip} from './kakao-rules'
import {assessKakaoTrip,checkClaimReceipts} from './kakao-claim'
import {won} from './data'

type Result=Reading & {trip?:KakaoTrip;bus?:BusReading;rows?:TransitRow[];wrongMode?:boolean;railDetected?:boolean}
type Source={src:string;file?:File;busFile?:File;busKind?:BusKind;parking?:boolean}
const messages:Record<string,string>={
  unpaid:'결제 실패·취소 표시가 보여요. 실제 결제가 끝난 영수증인지 확인하세요.',
  estimate:'예상 요금 또는 호출 화면으로 보여요. 이용 완료 영수증을 올려 주세요.',
  amount:'사진 속 금액과 입력한 합계가 맞는지 확인하세요.',
  unclear:'결제 내역이나 금액이 분명하지 않아 운영자가 직접 확인합니다.',
  unreadable:'자동 판독이 어려워 운영자가 직접 확인합니다.',
  duplicate:'비슷한 사진이 두 장이에요. 같은 영수증을 두 번 올렸는지 확인하세요.',
}

async function scanPhoto({src,file,busKind,busFile,parking}:Source,signal:AbortSignal,date:string):Promise<Result>{
 const hash=await receiptHash(src).catch(()=>'')
 // A payment detail can have a processor's name and multiple totals. Keep
 // the similarity hint but leave the venue and net charge to the reviewer.
 if(parking)return {hash,flags:[],amounts:[]}
 if(file){
  // Read the selected screenshot before JPEG resizing. Only normalized fields
  // and the same masked photo shown in the preview may leave the browser.
  try{
   const {readKakaoTrip}=await import('./kakao-reader')
   if(signal.aborted)throw Error()
   const trip=await readKakaoTrip(file,signal)
   return {hash,flags:[],amounts:trip.amount?[trip.amount]:[],trip}
  }catch{return {hash,flags:['unreadable'],amounts:[]}}
 }
 if(busKind){
  const {scanBus}=await import('./bus-ocr')
  const result=await scanBus(src,busFile,busKind,date,signal)
  return {...result,hash,amounts:result.bus.amount?[result.bus.amount]:[],flags:[]}
 }
 const text=signal.aborted?'':await readText(src,signal).catch(()=>'')
 return {...interpretReceipt(text,hash),...transportLabels(text)}
}

export function useReceiptScan(pics:ReceiptPic[],inbound:number,outbound:number,date:string,ktxEnabled:boolean,practice=false,
 allocation?:ReceiptAllocation[]|Partial<ReceiptAllocation>,lateParking=false){
 const first=pics[0]?.src,second=pics[1]?.src,a=pics[0]?.taxi?.file,b=pics[1]?.taxi?.file
 const firstKind=pics[0]?.bus?.kind,secondKind=pics[1]?.bus?.kind
 const firstBus=pics[0]?.busFile,secondBus=pics[1]?.busFile
 const parking=pics[0]?.parking===true
 const images=useMemo(()=>[
  ...(first?[{src:first,file:a,busKind:firstKind,busFile:firstBus,parking}]:[]),
  ...(second?[{src:second,file:b,busKind:secondKind,busFile:secondBus}]:[]),
 ],[first,second,a,b,firstKind,secondKind,firstBus,secondBus,parking,date])
 const [result,setResult]=useState<{images:Source[];readings:Result[]}>()
 const [progress,setProgress]=useState(0)
 const interrupt=useRef<AbortController|null>(null)
 const cache=useRef(new WeakMap<File,{key:string;reading:Result}>())
 useEffect(()=>{
  if(!images.length){setResult(undefined);return}
  let stale=false
  const ctrl=new AbortController()
  interrupt.current=ctrl
  void (async()=>{
   const readings:Result[]=[]
   for(const image of images){
    if(stale)return
    setProgress(readings.length+1)
    const source=image.file||image.busFile
    const key=image.busKind?image.busKind+date:'taxi'
    const cached=source&&cache.current.get(source)
    const reading=cached?.key===key?cached.reading:await scanPhoto(image,ctrl.signal,date).catch(()=>({hash:'',amounts:[],flags:['unreadable']} as Result))
    if(stale)return
    if(source&&(reading.trip||reading.bus)&&!ctrl.signal.aborted)cache.current.set(source,{key,reading})
    readings.push(reading)
   }
   setResult({images,readings})
  })()
  return ()=>{stale=true;ctrl.abort();interrupt.current=null}
 },[images,date])
 // Never pair a previous reading with a new picture, even for the first render.
 const readings=result?.images===images?result.readings:[]
 const busy=readings.length!==images.length
 const scan=reportsFor(readings,inbound+outbound)
 const taxi=pics.some(p=>p.taxi)
 const ktx=pics.some(p=>p.ktx)
 const railPaid={inbound:ktxFare(pics,'inbound',inbound),outbound:ktxFare(pics,'outbound',outbound)}
 const coach=pics.some(p=>p.bus?.kind==='coach')
 const hasBus=pics.some(p=>p.bus)
 const otherPaid={...railPaid}
 for(const pic of pics)if(pic.bus){
  otherPaid.inbound+=pic.bus.inbound
  otherPaid.outbound+=pic.bus.outbound
 }
 const receipts=pics.map((p,i)=>{
  if(p.parking)return {kind:'parking' as const,amount:outbound}
  if(p.ktx){
   const {direction,station,date,time}=p.ktx
   return {kind:'ktx' as const,direction,station,date,time,amount:railPaid[direction]}
  }
  if(p.bus)return {...p.bus,reading:readings[i]?.bus??unreadableBus()}
  if(!p.taxi)return {kind:'other' as const}
  const trip=readings[i]?.trip
  return {kind:'kakao' as const,direction:p.taxi.direction,...(trip?{trip}:{manual:true as const})}
 })
 const buses=receipts.map(r=>r.kind==='coach'||r.kind==='transit'?assessBus(r,date):null)
 const totals={inbound,outbound}
 const guided=Array.isArray(allocation)
 const shared=practice||guided?[]:sharedDirections(receipts,totals)
 const checkedAmounts=practice||!pics.length||!inbound&&!outbound?null:
  guided?checkReceiptAmounts(allocation,receipts,totals):ordinaryAmounts(receipts,totals,allocation||{})
 const receiptAmounts=checkedAmounts&&'items' in checkedAmounts?checkedAmounts.items.map(({inbound,outbound},i)=>{
  // Only send one unambiguous price, never a list of guesses or the raw OCR text.
  const prices=readings[i]?.amounts
  const detected=prices?.length===1?prices[0]:0
  return {inbound,outbound,...(Number.isSafeInteger(detected)&&detected>0&&detected<=2000000?{detected}:{})}
 }):[]
 const amountMismatch=receiptAmounts.some(r=>r.detected!==undefined&&r.detected!==r.inbound+r.outbound)
 const issues=pics.map((p,i)=>{
  if(buses[i]&&!busy)return buses[i].reasons
  if(!p.taxi||busy)return []
  const trip=readings[i]?.trip,direction=p.taxi.direction
  if(!trip)return ['카카오 T의 ‘택시 이용 상세’ 화면이라면 그대로 제출해 주세요. 운영진이 직접 확인해요.']
  const amount=receiptAmounts[i]?.[direction]||Math.max(0,(direction==='inbound'?inbound:outbound)-otherPaid[direction])||trip.amount
  const reasons=assessKakaoTrip(trip,direction,date,amount).reasons
  if(pics.length===2&&pics.every(photo=>photo.taxi?.direction===direction))reasons.push('같은 방향의 택시 두 건을 운영진이 함께 확인해요.')
  return reasons
 })
 const manual=parking||amountMismatch||issues.some(list=>list.length)||hasBus&&scan.some(s=>s.flags.includes('duplicate'))
 const missingDirection=taxi&&pics.every(p=>p.taxi)&&(
  inbound>0&&!pics.some(p=>p.taxi?.direction==='inbound')?'오는 길':
  outbound>0&&!pics.some(p=>p.taxi?.direction==='outbound')?'귀갓길':'')
 const wrongTaxi=readings.some(r=>r.wrongMode)
 const wrongRail=date===ktxEvent&&readings.some((r,i)=>r.railDetected&&!pics[i]?.ktx)
 const needsCheckin=!practice&&!(lateParking&&parking&&receipts.length===1)&&requiresCheckin(date,receipts)
 const unavailable=!ktxEnabled&&(needsCheckin||ktx||coach||wrongRail)
 const wrongMode=wrongTaxi||wrongRail||unavailable
 const checked=ktx||hasBus||parking?checkClaimReceipts(receipts,{inbound,outbound,eventDate:date,photoCount:pics.length,group:false}):null
 const problem=unavailable?'총회 현장 인증이 중지되어 지금은 택시비만 신청할 수 있어요.':
  wrongTaxi?'택시 영수증이 보입니다. 해당 사진을 삭제하고 ‘카카오 T 택시’를 선택해 다시 첨부해 주세요.':
  wrongMode?'KTX 영수증이 보여요. 해당 사진을 삭제하고 ‘KTX’를 선택해 다시 첨부해 주세요.':
  checked&&'error' in checked?checked.error:
  pics.some(p=>p.taxi?.direction==='inbound'&&!inbound)?'오는 길 택시비를 입력하거나 사진의 방향을 확인해 주세요.':
  pics.some(p=>p.taxi?.direction==='outbound'&&!outbound)?'귀갓길 택시비를 입력하거나 사진의 방향을 확인해 주세요.':
  missingDirection?missingDirection+' 영수증을 추가하거나 신청 금액을 확인해 주세요.':
  checkedAmounts&&'error' in checkedAmounts?checkedAmounts.error:''
 return {scan,receipts,receiptAmounts,shared,amountMismatch,readings,busy,taxi,ktx,coach,buses,hasBus,parking,needsCheckin,railPaid,manual,issues,problem,progress,wrongMode,
  stop:()=>interrupt.current?.abort(),suggestion:taxi||ktx||hasBus||wrongMode?0:suggestedFare(readings)}
}

type Report=ReturnType<typeof useReceiptScan>

export function TaxiResult({report,index,amount,rail,apply,perPhoto=false}:{report:Report;index:number;amount:number;rail:number;apply:(value:number)=>void;perPhoto?:boolean}){
 const result=report.readings[index],issues=report.issues[index]
 if(!result)return null
 const t=result.trip
 return <div className={'ride-scan'+(issues.length?' review':'')} role="status">
  <strong>{issues.length?<ClipboardCheck size={19} aria-hidden="true"/>:<CheckCircle2 size={19} aria-hidden="true"/>}
   {!t?(perPhoto?'운영진이 직접 확인해요':'자동 판독이 어려워요'):issues.length?'운영진 확인이 필요해요':'카카오 T 이용 내역을 읽었어요'}</strong>
  {t&&<dl>
   <div><dt>이용 일시</dt><dd>{t.date||'확인 필요'} {t.start&&t.end?t.start+'–'+t.end:''}</dd></div>
   <div><dt>학교 위치</dt><dd>{t.origin.state==='campus'?'출발지 · 삼육대학교':t.destination.state==='campus'?'도착지 · 삼육대학교':'확인 필요'}</dd></div>
   <div><dt>결제 금액</dt><dd>{t.amount?won(t.amount):'확인 필요'}</dd></div>
  </dl>}
  {perPhoto&&!t?<p>이용 내역을 읽지 못했어요. 카카오 T ‘택시 이용 상세’가 맞다면 본인이 낸 금액을 입력하고 검토를 요청하세요.</p>
   :issues.map(text=><p key={text}>{text}</p>)}
  {t&&t.confirmed&&t.amount>0&&t.amount+rail<=1000000&&(!amount||(perPhoto||rail>0)&&amount!==t.amount)&&<button type="button" className="link"
   onClick={()=>apply(t.amount+rail)}>{rail>0&&'KTX 포함 합계 '}{won(t.amount+rail)} 입력하기</button>}
 </div>
}

export function Scan({report}:{report:Report}){
 const {busy,scan,receipts,progress,stop}=report
 if(!receipts.length)return null
 if(report.wrongMode)return <p className="error" role="alert">{report.problem}</p>
 if(report.parking)return busy?<p className="small" role="status">주차비 증빙을 준비하고 있어요.</p>:null
 const notes=[...new Set(scan.flatMap((r,i)=>receipts[i].kind!=='kakao'?r.flags:r.flags.filter(f=>f==='duplicate')))]
 if(!busy&&!notes.length&&report.taxi)return null
 return <div className="note" role="status" aria-live="polite">
  <ScanLine size={19}/>
  <div>
   {busy?<><b>{receipts[progress-1]?.kind==='kakao'?'카카오 T 이용 내역을 읽고 있어요':'기기에서 영수증 확인 중'} · {progress||1}/{receipts.length}</b>
    <p className="small">처음에는 판독 파일을 불러와 잠시 걸릴 수 있어요.</p>
    <button type="button" className="link" style={{paddingLeft:0}} onClick={stop}>판독을 멈추고 운영진 검토로 전환</button></>
   :<><b>{notes.length?'영수증 확인 안내':'영수증 자동 판독 완료'}</b>
    {notes.length?notes.map(key=><p className="small" key={key}>{messages[key]}</p>):
      <p className="small">입력한 금액을 다시 확인해 주세요. 제출 후 운영자가 검토합니다.</p>}</>}
  </div>
 </div>
}

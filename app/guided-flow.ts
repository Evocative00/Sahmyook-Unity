import {parseFare,type GuidedFare} from './application-flow.ts'
import {newKtxDraft,type ReceiptPic} from './receipt-files.ts'
import type {Direction} from './kakao-rules.ts'

export type Leg=GuidedFare&{photo?:ReceiptPic;departure?:{date:string;time:string}}
export const legNames={ktx:'KTX',kakao:'카카오 T 택시',other:'기타 철도 등',transit:'시내버스·지하철',coach:'시외·고속버스',parking:'교내 주차비'}
export const directionNames={inbound:'오는 길',outbound:'귀갓길'}

/** Keep each photo's uncapped expense, even when two transfers use the same direction. */
export function guidedAmounts(legs:Leg[]){
 return legs.filter(leg=>leg.photo&&leg.direction).map(leg=>{
  const {inbound,outbound}=guidedTotals([leg],0)
  return {inbound,outbound}
 })
}

// Keep each photo next to its fare. Only derive the two API totals at the boundary.
export function guidedTotals(legs:Leg[],limit:number){
 const paid={inbound:0,outbound:0}
 const photos:ReceiptPic[]=[]
 let problem=''
 for(const {direction,photo,fare,mode,returnFare,departure} of legs){
  if(!direction){problem='이동 방향을 선택해 주세요.';continue}
  if(!photo){problem='영수증을 첨부해 주세요.';continue}
  if(mode==='parking'&&(legs.length!==1||direction!=='outbound'||returnFare!==undefined)){
   problem='교내 주차비는 결제 내역 한 건만 따로 신청해 주세요.';continue
  }
  if(photo.parking&&mode!=='parking'){problem='주차비 증빙은 교내 주차비에서 신청해 주세요.';continue}
  const amount=parseFare(fare)
  if(!amount)problem=amount===null?'1~1,000,000원 사이의 정수로 입력해 주세요.':'본인이 낸 금액을 입력해 주세요.'
  paid[direction]+=amount||0
  const both=mode==='transit'&&returnFare!==undefined
  const second=both?parseFare(returnFare||'')||0:0
  if(both&&(direction!=='inbound'||!second))problem='왕복으로 신청하려면 오는 길과 귀갓길 금액을 각각 입력해 주세요.'
  paid.outbound+=second
  if(paid.inbound>1000000||paid.outbound>1000000)problem='한 방향의 교통비 합계는 1,000,000원까지 입력할 수 있어요.'
  if(mode==='parking'&&!photo.ktx&&!photo.taxi&&!photo.bus)photos.push({...photo,parking:true})
  else if(mode==='ktx'&&photo.ktx)photos.push({...photo,ktx:{...photo.ktx,direction,fare}})
  else if(mode==='kakao'&&photo.taxi)photos.push({...photo,taxi:{...photo.taxi,direction}})
  else if((mode==='transit'||mode==='coach')&&!photo.ktx&&!photo.taxi){
   photos.push({...photo,bus:{kind:mode,direction:both?'both':direction,
    inbound:direction==='inbound'?amount||0:0,outbound:direction==='outbound'?amount||0:second,
    date:departure?.date||'',time:departure?.time||''}})
  }
  else if(mode==='other'&&!photo.ktx&&!photo.taxi)photos.push(photo)
  else problem='교통수단과 영수증이 일치하지 않아요. 사진을 다시 선택해 주세요.'
 }
 const total=paid.inbound+paid.outbound
 return {...paid,total,amount:Math.min(total,limit),photos,problem}
}

export function changeDirection(leg:Leg,direction:Direction):Leg{
 if(leg.mode==='parking')return leg
 if(direction===leg.direction&&leg.returnFare===undefined)return leg
 const photo=leg.photo
 // Departure and arrival are different fields even on the same day.
 const fare=direction==='outbound'&&leg.returnFare!==undefined?leg.returnFare:leg.fare
 return {...leg,direction,fare,returnFare:undefined,departure:undefined,photo:photo?.ktx?{...photo,ktx:newKtxDraft(direction)}:photo}
}

// Store only typed fares in the current tab. Re-selecting does not restore images or consent.
export function draftAmounts(legs:Leg[],previous:GuidedFare[]=[]):GuidedFare[]{
 const draft=legs.map(({mode,direction,fare,returnFare})=>({mode,direction,fare,...(returnFare!==undefined?{returnFare}:{})}))
 // Re-attaching the first photo must not erase the second amount from an interrupted claim.
 if(draft.length===1&&draft[0].mode!=='parking'&&previous[1]&&previous[0].mode===draft[0].mode&&previous[0].direction===draft[0].direction)
  draft.push(previous[1])
 return draft
}

import {parseFare,type GuidedFare} from './application-flow.ts'
import {newKtxDraft,type ReceiptPic} from './receipt-files.ts'
import type {Direction} from './kakao-rules.ts'

export type Leg=GuidedFare&{photo?:ReceiptPic}
export const legNames={ktx:'KTX',kakao:'카카오 T 택시',other:'버스·지하철 등'}
export const directionNames={inbound:'오는 길',outbound:'귀갓길'}

// Keep each photo next to its fare. Only derive the two API totals at the boundary.
export function guidedTotals(legs:Leg[],limit:number){
 const paid={inbound:0,outbound:0}
 const photos:ReceiptPic[]=[]
 let problem=''
 for(const {direction,photo,fare,mode} of legs){
  if(!direction){problem='이동 방향을 선택해 주세요.';continue}
  if(!photo){problem='영수증을 첨부해 주세요.';continue}
  const amount=parseFare(fare)
  if(!amount)problem=amount===null?'1~1,000,000원 사이의 정수로 입력해 주세요.':'본인이 낸 금액을 입력해 주세요.'
  paid[direction]+=amount||0
  if(paid[direction]>1000000)problem='한 방향의 교통비 합계는 1,000,000원까지 입력할 수 있어요.'
  if(mode==='ktx'&&photo.ktx)photos.push({...photo,ktx:{...photo.ktx,direction,fare}})
  else if(mode==='kakao'&&photo.taxi)photos.push({...photo,taxi:{...photo.taxi,direction}})
  else if(mode==='other'&&!photo.ktx&&!photo.taxi)photos.push(photo)
  else problem='교통수단과 영수증이 일치하지 않아요. 사진을 다시 선택해 주세요.'
 }
 const total=paid.inbound+paid.outbound
 return {...paid,total,amount:Math.min(total,limit),photos,problem}
}

export function changeDirection(leg:Leg,direction:Direction):Leg{
 if(direction===leg.direction)return leg
 const photo=leg.photo
 // Departure and arrival are different fields even on the same day.
 return {...leg,direction,photo:photo?.ktx?{...photo,ktx:newKtxDraft(direction)}:photo}
}

// Store only typed fares in the current tab. Re-selecting does not restore images or consent.
export function draftAmounts(legs:Leg[],previous:GuidedFare[]=[]):GuidedFare[]{
 const draft=legs.map(({mode,direction,fare})=>({mode,direction,fare}))
 // Re-attaching the first photo must not erase the second amount from an interrupted claim.
 if(draft.length===1&&previous[1]&&previous[0].mode===draft[0].mode&&previous[0].direction===draft[0].direction)
  draft.push(previous[1])
 return draft
}

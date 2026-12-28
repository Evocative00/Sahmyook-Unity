import {isCampusLabel} from './kakao-campus.ts'
import {evaluateKakao,tripKey,validDate,validTime,type Direction,type KakaoTrip} from './kakao-rules.ts'
import {readBus,type BusClaim,type BusReview} from './bus-claim.ts'
import {ktxAt,ktxEvent,readKtx,type KtxReceipt} from './ktx.ts'

type ParkingReceipt={kind:'parking';amount:number}
export type ClaimReceipt=BusClaim|{kind:'other'}|{kind:'kakao';direction:Direction;trip?:KakaoTrip;manual?:true}|KtxReceipt|ParkingReceipt
/** Operator-only fields. Never persist the raw taxi trip, OCR, file name or street addresses. */
export type ReceiptReview=BusReview|{kind:'other'}|{kind:'kakao';direction:Direction;reasons:string[]}|KtxReceipt|ParkingReceipt
export type CheckedReceipt={receipt:ReceiptReview;comparison?:string}
type Claim={inbound:number;outbound:number;group:boolean;eventDate:string;photoCount:number}
type Validation={items:CheckedReceipt[]}|{error:string}
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const unreadable='판독 불가 · 운영진이 증빙 원본을 직접 확인해 주세요.'
export const kakaoCheck='카카오 T 택시 이용 상세 원본 대조 필요'

function endpoint(value:unknown):KakaoTrip['origin']|null{
 if(!object(value))return null
 if(value.state==='campus')return isCampusLabel(value.label)?{state:'campus',label:value.label}:null
 if('label' in value)return null
 if(value.state==='near'||value.state==='unknown'||value.state==='outside')return {state:value.state}
 return null
}
function normalizedTrip(value:unknown):KakaoTrip|null{
 if(!object(value))return null
 const {date,start,end,amount,confirmed}=value
 const origin=endpoint(value.origin),destination=endpoint(value.destination)
 if(!origin||!destination||typeof date!=='string'||typeof start!=='string'||typeof end!=='string'||
  typeof amount!=='number'||typeof confirmed!=='boolean')return null
 return {date,start,end,amount,confirmed,origin,destination,
  ...(value.paymentTimeMismatch===true?{paymentTimeMismatch:true as const}:{})}
}

// The browser may display these checks. Only the server chooses the comparison date and claimed amount.
export function assessKakaoTrip(value:unknown,direction:Direction,eventDate:string,amount:number){
 const trip=normalizedTrip(value)
 if(!trip)return {reasons:[unreadable]}
 const reasons=evaluateKakao(trip,direction,eventDate).reasons.map(reason=>reason.replace('연습 기준일','행사일'))
 if(trip.amount!==amount)reasons.push('판독 금액과 신청 금액이 달라요. 환승 등 합산 내역과 실제 부담액을 확인해 주세요.')
 return {reasons}
}

/** Validate the whole ordered set before storing any proof. An ordinary receipt can cover both legs. */
export function checkClaimReceipts(raw:unknown,c:Claim):Validation{
 if(!Array.isArray(raw)||!Number.isInteger(c.photoCount)||c.photoCount<1||c.photoCount>2||raw.length!==c.photoCount)
  return {error:'사진마다 영수증 종류를 선택하세요. 이전 화면이라면 새로고침 후 다시 신청해 주세요.'}
 if(c.group&&(raw.length!==1||(c.inbound>0)===(c.outbound>0)||raw[0]?.kind!=='kakao'||raw[0].direction!==(c.inbound?'inbound':'outbound')))
  return {error:'공동 택시비는 출발을 확정한 방향의 카카오 T 택시 이용 상세 한 장으로 신청해 주세요.'}
 // Store the single exit payment in outbound for accounting. The server
 // excludes all other claims for the payer, including shared taxi bills.
 if(raw.some(item=>item?.kind==='parking')){
  if(c.eventDate!==ktxEvent)return {error:'이번 행사에는 교내 주차비를 신청할 수 없어요.'}
  const item=raw[0]
  if(raw.length!==1||!object(item)||Object.keys(item).some(k=>k!=='kind'&&k!=='amount'))
   return {error:'교내 주차비는 다른 교통비와 합치지 말고 결제 내역 한 장만 제출해 주세요.'}
  const amount=item.amount
  if(c.inbound!==0||typeof amount!=='number'||!Number.isSafeInteger(amount)||amount<1||amount>1000000||amount!==c.outbound)
   return {error:'교내 주차비는 할인 후 실제로 낸 금액만 한 번 입력해 주세요.'}
  return {items:[{receipt:{kind:'parking',amount}}]}
 }
 // Deduct train fares before checking taxi amounts, regardless of attachment order.
 const tickets:(KtxReceipt|undefined)[]=[]
 const fares={inbound:c.inbound,outbound:c.outbound}
 for(const [i,entry] of raw.entries()){
  if(!object(entry)||entry.kind!=='ktx')continue
  const ticket=readKtx(entry,c.eventDate)
  if('error' in ticket)return ticket
  const {direction,amount}=ticket
  if(tickets.some(r=>r?.direction===direction))return {error:'KTX는 상경편과 귀가편을 각각 한 장씩만 첨부해 주세요.'}
  if(!c[direction])return {error:'KTX 이용 방향에 맞는 교통비를 입력해 주세요.'}
  if(amount>c[direction])return {error:'해당 방향의 교통비에 KTX 실결제 금액을 포함해 주세요.'}
  tickets[i]=ticket
  fares[direction]-=amount
 }
 const arrival=tickets.find(r=>r?.direction==='inbound'),departure=tickets.find(r=>r?.direction==='outbound')
 if(arrival&&departure&&ktxAt(arrival)>=ktxAt(departure))
  return {error:'귀가편 출발은 상경편 도착보다 늦어야 해요. KTX 날짜와 시각을 다시 확인해 주세요.'}
 // Allocate every explicitly declared fare before checking any taxi remainder.
 const buses:(BusReview|undefined)[]=[]
 for(const [i,entry] of raw.entries()){
  if(!object(entry)||entry.kind!=='transit'&&entry.kind!=='coach')continue
  const bus=readBus(entry,c.eventDate)
  if('error' in bus)return bus
  if(bus.inbound>fares.inbound||bus.outbound>fares.outbound)return {error:'방향별 교통비 합계와 증빙 금액이 일치하지 않아요.'}
  if(bus.kind==='coach'&&buses.some(b=>b?.kind==='coach'&&b.direction===bus.direction))
   return {error:'시외·고속버스 승차권은 방향별로 한 장씩 첨부해 주세요.'}
  fares.inbound-=bus.inbound
  fares.outbound-=bus.outbound
  buses[i]=bus
 }
 const items:CheckedReceipt[]=[]
 for(const [i,entry] of raw.entries()){
  if(!object(entry))return {error:'영수증 종류를 확인해 주세요.'}
  const bus=buses[i]
  if(bus){items.push({receipt:bus});continue}
  const ticket=tickets[i]
  if(ticket){
   items.push({receipt:ticket})
   continue
  }
  if(entry.kind==='other'&&Object.keys(entry).length===1){
   items.push({receipt:{kind:'other'}})
   continue
  }
  if(entry.kind!=='kakao'||Object.keys(entry).some(key=>!['kind','direction','manual','trip'].includes(key)))
   return {error:'이용한 교통수단에 맞는 증빙을 선택해 주세요.'}
  const {direction,manual,trip}=entry
  if(direction!=='inbound'&&direction!=='outbound')return {error:'카카오 T 이용 방향을 선택해 주세요.'}
  if(!c[direction])return {error:'카카오 T 이용 방향에 맞는 교통비를 입력해 주세요.'}
  if(!fares[direction])return {error:buses.length?'같은 방향의 택시 요금도 합산해 주세요.':'같은 방향의 KTX와 카카오 T 실결제 금액을 합쳐서 입력해 주세요.'}
  if(('manual' in entry&&manual!==true)||('trip' in entry&&!object(trip))||(manual!==true&&!object(trip)))
   return {error:'카카오 T 판독 결과를 확인하거나 운영진 검토를 요청해 주세요.'}
  const reasons=assessKakaoTrip(trip,direction,c.eventDate,fares[direction]).reasons
  if(manual&&!reasons.includes(unreadable))reasons.unshift(unreadable)
  const item:CheckedReceipt={receipt:{kind:'kakao',direction,reasons}}
  // This short-lived comparison key is fingerprinted by the server before persistence.
  const normalized=normalizedTrip(trip)
  if(normalized&&validDate(normalized.date)&&validTime(normalized.start)&&validTime(normalized.end)&&
    Number.isSafeInteger(normalized.amount)&&normalized.amount>0&&normalized.amount<=1000000)
   item.comparison=tripKey(normalized)
  items.push(item)
 }
 for(const direction of ['inbound','outbound'] as const){
  if(!c[direction])continue
  if(buses.length&&fares[direction]&&!items.some(({receipt:r})=>r.kind==='other'||r.kind==='kakao'&&r.direction===direction))
   return {error:'방향별 교통비 합계와 첨부한 증빙을 확인해 주세요.'}
  const hasTransfer=items.some(({receipt:r})=>r.kind==='other'||(r.kind==='kakao'&&r.direction===direction))
  if(fares[direction]&&!hasTransfer){
   if(tickets.some(r=>r?.direction===direction))
    return {error:'해당 방향의 교통비를 KTX 실결제 금액과 맞추거나 합산한 다른 영수증을 첨부해 주세요.'}
   return {error:'양쪽 금액을 신청하려면 오는 길과 귀갓길의 증빙을 모두 첨부해 주세요.'}
  }
  if(items.length===2&&items.every(({receipt:r})=>r.kind==='kakao'&&r.direction===direction)){
   for(const {receipt} of items)if(receipt.kind==='kakao')
    receipt.reasons.push('같은 방향의 택시 두 건이에요. 환승 구간과 합계, 중복 여부를 확인해 주세요.')
  }
 }
 return {items}
}

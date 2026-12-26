import {isCampusLabel} from './kakao-campus.ts'
import {evaluateKakao,tripKey,validDate,validTime,type Direction,type KakaoTrip} from './kakao-rules.ts'

export type ClaimReceipt={kind:'other'}|{kind:'kakao';direction:Direction;trip?:KakaoTrip;manual?:true}
/** Operator-only fields. Never persist the raw trip, OCR, file name or place labels. */
export type ReceiptReview={kind:'other'}|{kind:'kakao';direction:Direction;reasons:string[]}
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
 if(c.group&&(raw.length!==1||c.inbound!==0||raw[0]?.kind!=='kakao'||raw[0].direction!=='outbound'))
  return {error:'공동 택시비는 귀갓길 카카오 T 택시 이용 상세 한 장으로 신청해 주세요.'}
 const items:CheckedReceipt[]=[]
 for(const entry of raw){
  if(!object(entry))return {error:'영수증 종류를 확인해 주세요.'}
  if(entry.kind==='other'&&Object.keys(entry).length===1){
   items.push({receipt:{kind:'other'}})
   continue
  }
  if(entry.kind!=='kakao'||Object.keys(entry).some(key=>!['kind','direction','manual','trip'].includes(key)))
   return {error:'택시는 카카오 T, 나머지 교통수단은 일반 교통으로 선택해 주세요.'}
  const {direction,manual,trip}=entry
  if(direction!=='inbound'&&direction!=='outbound')return {error:'카카오 T 이용 방향을 선택해 주세요.'}
  if(!c[direction])return {error:'카카오 T 이용 방향에 맞는 교통비를 입력해 주세요.'}
  if(('manual' in entry&&manual!==true)||('trip' in entry&&!object(trip))||(manual!==true&&!object(trip)))
   return {error:'카카오 T 판독 결과를 확인하거나 운영진 검토를 요청해 주세요.'}
  const reasons=assessKakaoTrip(trip,direction,c.eventDate,c[direction]).reasons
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
  if(!items.some(({receipt:r})=>r.kind==='other'||r.direction===direction))
   return {error:'양쪽 금액을 신청하려면 오는 길과 귀갓길의 증빙을 모두 첨부해 주세요.'}
  if(items.length===2&&items.every(({receipt:r})=>r.kind==='kakao'&&r.direction===direction)){
   for(const {receipt} of items)if(receipt.kind==='kakao')
    receipt.reasons.push('같은 방향의 택시 두 건이에요. 환승 구간과 합계, 중복 여부를 확인해 주세요.')
  }
 }
 return {items}
}

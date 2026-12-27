import {validTime,type Direction} from './kakao-rules.ts'

/** Date and time refer to the Seoul/Yongsan arrival (inbound) or departure (outbound). */
export type KtxReceipt={
 kind:'ktx';direction:Direction;station:'서울'|'용산';date:string;time:string;amount:number
}
export const ktxEvent='2026-12-28'
export const ktxDates=(direction:Direction)=>direction==='inbound'?['2026-12-27',ktxEvent]:[ktxEvent,'2026-12-29']
export const ktxAt=(r:KtxReceipt)=>Date.parse(r.date+'T'+r.time+':00+09:00')

/** Only keep the declared fare and the Seoul-side stop for the operator to check against the photo. */
export function readKtx(entry:Record<string,unknown>,eventDate:string):KtxReceipt|{error:string}{
 if(eventDate!==ktxEvent)return {error:'이번 행사 날짜에는 KTX를 신청할 수 없어요.'}
 if(entry.kind!=='ktx'||Object.keys(entry).some(k=>!['kind','direction','station','date','time','amount'].includes(k)))
  return {error:'KTX 영수증 항목을 확인해 주세요.'}
 const {direction,station,date,time,amount}=entry
 if(direction!=='inbound'&&direction!=='outbound')return {error:'KTX 이용 방향을 선택해 주세요.'}
 const side=direction==='inbound'?'도착':'출발'
 if(station!=='서울'&&station!=='용산')return {error:'KTX '+side+'역은 서울역 또는 용산역을 선택해 주세요.'}
 if(typeof date!=='string'||!ktxDates(direction).includes(date))
  return {error:direction==='inbound'?'상경편은 12월 27~28일 도착하는 KTX만 신청할 수 있어요.':'귀가편은 12월 28~29일 출발하는 KTX만 신청할 수 있어요.'}
 if(typeof time!=='string'||!validTime(time))return {error:'KTX '+side+' 시각을 시와 분까지 입력해 주세요.'}
 if(typeof amount!=='number'||!Number.isSafeInteger(amount)||amount<=0||amount>1000000)
  return {error:'KTX 실결제 금액은 1~1,000,000원 사이의 정수로 입력해 주세요.'}
 return {kind:'ktx',direction,station,date,time,amount}
}

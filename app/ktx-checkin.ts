import {ktxAt,ktxEvent,type KtxReceipt} from './ktx.ts'

import type {BusReview} from './bus-claim.ts'

export type CheckinTicket=KtxReceipt|BusReview
const ticketAt=(r:CheckinTicket)=>r.kind==='ktx'?ktxAt(r):Date.parse(r.date+'T'+r.time+':00+09:00')

export const ktxPhotoMode='photo-v1'
// This is the rule for new applications. Switching off photos pauses intake
// for these receipts, it does not remove the requirement on accepted claims.
export function requiresCheckin(eventDate:string,receipts:readonly {kind:string}[]){
 return eventDate===ktxEvent&&receipts.some(r=>r.kind!=='kakao')
}
export const ktxGestures=['엄지손가락 올리기','손가락 두 개 펴기','손가락 세 개 펴기','주먹 쥐기','손바닥 펼치기'] as const
export const ktxMaxAttempts=3
export const ktxDuration=5*60_000
// The 15:00 assembly admits check-ins 30 minutes early. The end is exclusive.
const opensAt='14:30'
export const checkinClosesAt='23:00'
export const ktxWindow={
 start:Date.parse(ktxEvent+'T'+opensAt+':00+09:00'),
 end:Date.parse(ktxEvent+'T'+checkinClosesAt+':00+09:00')
}
export const checkinRange=opensAt+'~'+checkinClosesAt
export const ktxHours='12월 28일 '+checkinRange+' (한국 시간)'
export const inWindow=(now:number)=>now>=ktxWindow.start&&now<ktxWindow.end
export const missionExpiry=(issued:number)=>Math.min(ktxWindow.end,issued+ktxDuration)

export type KtxMission={
 id:string;rev:number;gesture:number;issued:number;expires:number;attempts:number
 state:'issued'|'pending'|'approved'|'rejected';submitted:number|null;note:string
}
export type KtxReview={id:string;rev:number;gesture:number;submitted:number;similar:number}

// Use the first approved photo's submission time, even if reviewed after departure.
export function ktxTimeConflict(tickets:CheckinTicket[],at:number){
 for(const r of tickets){
  const when=ticketAt(r)
  if(r.kind==='coach'&&r.direction==='inbound'&&when>at)return '오는 길 버스 출발이 현장 인증보다 늦어요. 승차권을 확인해 주세요.'
  if(r.kind==='coach'&&r.direction==='outbound'&&when<at)return '귀갓길 버스 출발이 현장 인증보다 빨라요. 승차권을 확인해 주세요.'
  if(r.direction==='inbound'&&when>at)return '상경편 도착 시각이 현장 인증보다 늦어요. 영수증을 확인해 주세요.'
  if(r.direction==='outbound'&&when<at)return '귀가편 출발 시각이 현장 인증보다 빨라요. 영수증을 확인해 주세요.'
 }
 return ''
}
export const checkinExpired='현장 인증 시간이 끝났어요. 운영진에게 문의해 주세요.'
export const checkinRequired='총회 현장 미션 사진으로 한 번 인증해 주세요.'
export function ktxHold(tickets:CheckinTicket[],at:number|null,now:number){
 if(!at||!inWindow(at))return now>=ktxWindow.end?checkinExpired:checkinRequired
 if(!Number.isSafeInteger(at)||at>now)return '현장 인증 시각을 다시 확인해 주세요.'
 // Local transit and other receipts require attendance, but have no trusted
 // arrival or departure timestamp. Only KTX and coach tickets enter this list.
 return ktxTimeConflict(tickets,at)||(tickets.some(r=>ticketAt(r)>now)?(tickets.some(r=>r.kind==='coach')?'승차권의 이용 시각이 지난 뒤 승인할 수 있어요.':'KTX 이용 시각이 지난 뒤 승인할 수 있어요.'):'')
}

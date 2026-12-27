import {ktxAt,ktxEvent,type KtxReceipt} from './ktx.ts'

export const ktxPhotoMode='photo-v1'
export const ktxGestures=['엄지손가락 올리기','손가락 두 개 펴기','손가락 세 개 펴기','주먹 쥐기','손바닥 펼치기'] as const
export const ktxMaxAttempts=3
export const ktxDuration=5*60_000
export const ktxWindow={
 start:Date.parse(ktxEvent+'T14:30:00+09:00'),
 end:Date.parse(ktxEvent+'T20:00:00+09:00')
}
export const ktxHours='12월 28일 14:30~20:00 (한국 시간)'
export const inWindow=(now:number)=>now>=ktxWindow.start&&now<ktxWindow.end
export const missionExpiry=(issued:number)=>Math.min(ktxWindow.end,issued+ktxDuration)

export type KtxMission={
 id:string;rev:number;gesture:number;issued:number;expires:number;attempts:number
 state:'issued'|'pending'|'approved'|'rejected';submitted:number|null;note:string
}
export type KtxReview={id:string;rev:number;gesture:number;submitted:number;similar:number}

// Use the first approved photo's submission time, even if reviewed after departure.
export function ktxTimeConflict(tickets:KtxReceipt[],at:number){
 for(const r of tickets){
  const when=ktxAt(r)
  if(r.direction==='inbound'&&when>at)return '상경편 도착 시각이 현장 인증보다 늦어요. 영수증을 확인해 주세요.'
  if(r.direction==='outbound'&&when<at)return '귀가편 출발 시각이 현장 인증보다 빨라요. 영수증을 확인해 주세요.'
 }
 return ''
}
export function ktxHold(tickets:KtxReceipt[],at:number|null,now:number){
 if(!at||!inWindow(at))return now>=ktxWindow.end?'현장 인증 시간이 끝났어요. 운영진에게 문의해 주세요.':'총회 현장 미션 사진으로 한 번 인증해 주세요.'
 return ktxTimeConflict(tickets,at)||(tickets.some(r=>ktxAt(r)>now)?'KTX 이용 시각이 지난 뒤 승인할 수 있어요.':'')
}

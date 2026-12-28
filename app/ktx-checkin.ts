import {ktxEvent} from './ktx.ts'

export const ktxPhotoMode='photo-v1'
// This is the rule for new applications. Switching off photos pauses intake
// for these receipts, it does not remove the requirement on accepted claims.
export function requiresCheckin(eventDate:string,receipts:readonly {kind:string}[]){
 return eventDate===ktxEvent&&receipts.some(r=>r.kind!=='kakao')
}
// Mission records store the index. Keep existing poses in their original order.
export const ktxGestures=['엄지 올리기 (따봉)','브이(V) 만들기','손가락 세 개 펴기','주먹 쥐기','손바닥 펼치기'] as const
export const ktxMaxAttempts=3
export const ktxDuration=5*60_000
// Once the event starts, the administrator's photo-v1 setting controls intake.
// Keep past submissions eligible for review even after intake is paused.
const opensAt='13:00'
export const ktxWindow={start:Date.parse(ktxEvent+'T'+opensAt+':00+09:00')}
export const checkinOpensAt='12월 28일 '+opensAt
export const checkinRange=opensAt+'부터 운영진 마감 전까지'
export const ktxHours=checkinOpensAt+'부터 운영진이 마감할 때까지'
export const inWindow=(now:number)=>Number.isSafeInteger(now)&&now>=ktxWindow.start
export const missionExpiry=(issued:number)=>issued+ktxDuration

export type KtxMission={
 id:string;rev:number;gesture:number;issued:number;expires:number;attempts:number
 state:'issued'|'pending'|'approved'|'rejected';submitted:number|null;note:string
}
export type KtxReview={id:string;rev:number;gesture:number;submitted:number;similar:number}

export const photoInviteTitle='현장 인증 사진을 제출해 주세요'
export function photoInviteDeadline(m:KtxMission|undefined){
 if(!m||m.state!=='issued'||m.submitted!=null)return 0
 return m.attempts>=ktxMaxAttempts?m.expires:Number.POSITIVE_INFINITY
}

export const checkinRequired='총회 현장 미션 사진으로 한 번 인증해 주세요.'
// Only the approved photo's submission time gates attendance. Operators
// review paid tickets independently, including return trips before departure.
export function checkinHold(at:number|null,now:number){
 if(!at||!inWindow(at))return checkinRequired
 if(at>now)return '현장 인증 시각을 다시 확인해 주세요.'
 return ''
}

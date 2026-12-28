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
// This event's photo window continues after midnight in Seoul. The end is exclusive.
const opensAt='13:00'
const closingDate='2026-12-29',closesAt='01:06'
export const checkinClosesAt=closingDate.slice(5,7)+'월 '+closingDate.slice(8)+'일 '+closesAt
export const ktxWindow={
 start:Date.parse(ktxEvent+'T'+opensAt+':00+09:00'),
 end:Date.parse(closingDate+'T'+closesAt+':00+09:00')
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

export const photoInviteTitle=checkinClosesAt+' 전에 현장 인증 사진을 제출해 주세요'
export function photoInviteDeadline(m:KtxMission|undefined){
 if(!m||m.state!=='issued'||m.submitted!=null)return 0
 return m.attempts>=ktxMaxAttempts?Math.min(m.expires,ktxWindow.end):ktxWindow.end
}

export const checkinExpired='현장 인증 시간이 끝났어요. 운영진에게 문의해 주세요.'
export const checkinRequired='총회 현장 미션 사진으로 한 번 인증해 주세요.'
// Only the approved photo's submission time gates attendance. Operators
// review paid tickets independently, including return trips before departure.
export function checkinHold(at:number|null,now:number){
 if(!at||!inWindow(at))return now>=ktxWindow.end?checkinExpired:checkinRequired
 if(!Number.isSafeInteger(at)||at>now)return '현장 인증 시각을 다시 확인해 주세요.'
 return ''
}

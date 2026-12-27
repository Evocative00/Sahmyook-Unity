import {ktxAt,ktxEvent,type KtxReceipt} from './ktx.ts'

// Building footprint centroid, © OpenStreetMap contributors, way 382309966.
// This is the auditorium, about 300 m from the generic KAKAO campus point.
const hall={latitude:37.643927,longitude:127.105538}
export const ktxWindow={
 start:Date.parse(ktxEvent+'T14:30:00+09:00'),
 end:Date.parse(ktxEvent+'T20:00:00+09:00'),
 radius:150,accuracy:100
}
export const ktxHours='12월 28일 14:30~20:00 (한국 시간)'
export const inWindow=(now:number)=>now>=ktxWindow.start&&now<ktxWindow.end
const rad=(degrees:number)=>degrees*Math.PI/180
export function distanceToHall(latitude:number,longitude:number){
 const a=Math.sin(rad(latitude-hall.latitude)/2)**2+
   Math.cos(rad(hall.latitude))*Math.cos(rad(latitude))*Math.sin(rad(longitude-hall.longitude)/2)**2
 return 6371000*2*Math.asin(Math.sqrt(Math.min(1,a)))
}
export function positionError(value:unknown,now:number){
 if(!inWindow(now))return '현장 인증은 '+ktxHours+'에만 가능해요.'
 const invalid='위치 정보를 확인할 수 없어요. 정확한 위치를 켜고 다시 시도해 주세요.'
 if(!value||typeof value!=='object'||Array.isArray(value))return invalid
 const {latitude,longitude,accuracy,measuredAt}=value as Record<string,unknown>
 if(typeof latitude!=='number'||!Number.isFinite(latitude)||Math.abs(latitude)>90||
    typeof longitude!=='number'||!Number.isFinite(longitude)||Math.abs(longitude)>180||
    typeof accuracy!=='number'||!Number.isFinite(accuracy)||accuracy<=0)return invalid
 if(typeof measuredAt!=='number'||!Number.isFinite(measuredAt)||!inWindow(measuredAt)||
    measuredAt<now-60000||measuredAt>now+10000)
  return '최신 위치가 필요해요. 휴대폰의 날짜와 시간을 자동으로 설정한 뒤 다시 시도해 주세요.'
 if(accuracy>ktxWindow.accuracy)return '위치 오차가 커요. 정확한 위치를 켜고 창가나 건물 입구에서 다시 시도해 주세요.'
 if(distanceToHall(latitude,longitude)>ktxWindow.radius)return '대강당 반경 150m 안에서 다시 시도해 주세요.'
 return ''
}

// Only pending KTX claims need this check. Use the server's original check-in time for both legs.
export function ktxTimeConflict(tickets:KtxReceipt[],at:number){
 for(const r of tickets){
  const when=ktxAt(r)
  if(r.direction==='inbound'&&when>at)return '상경편 도착 시각이 현장 인증보다 늦어요. 영수증을 확인해 주세요.'
  if(r.direction==='outbound'&&when<at)return '귀가편 출발 시각이 현장 인증보다 빨라요. 영수증을 확인해 주세요.'
 }
 return ''
}
export function ktxHold(tickets:KtxReceipt[],at:number|null,now:number){
 if(!at||!inWindow(at))return now>=ktxWindow.end?'현장 인증 시간이 끝났어요. 운영진에게 문의해 주세요.':'대강당 인근에서 현장 인증을 한 번 완료해 주세요.'
 return ktxTimeConflict(tickets,at)||(tickets.some(r=>ktxAt(r)>now)?'KTX 이용 시각이 지난 뒤 승인할 수 있어요.':'')
}

import type {Dashboard} from './data'

export type Intake='before'|'ended'|'unknown'
/** Settings only say open or shut. Name the reason when the event data proves it, otherwise stay neutral. */
export function closedIntake({config:c,stats:t,serverNow}:Pick<Dashboard,'config'|'stats'|'serverNow'>):Intake{
 if(c.stage==='closed')return 'ended'
 const used=t.waiting||t.progress||t.done||t.total
 return c.stage==='pre'&&c.date&&!used&&serverNow<Date.parse(c.date+'T00:00:00+09:00')?'before':'unknown'
}
const dayMs=86400000
/** Whole days since 1970 on the Korean calendar, whatever the time zone of the device. */
export const koreaDay=(at:number)=>Math.floor((at+9*3600000)/dayMs)
/** The event day in the same count. A plain date is that calendar day; null when it is missing or not a real date. */
export function eventDay(date:string){
 const plain=/^\d{4}-\d\d-\d\d$/.test(date)
 if(!plain&&!/T.+(?:Z|[+-]\d\d:?\d\d)$/.test(date))return null
 const at=Date.parse(date)
 if(!Number.isFinite(at)||plain&&new Date(at).toISOString().slice(0,10)!==date)return null
 return plain?at/dayMs:koreaDay(at)
}
/** D-30, D-DAY, or nothing once the day has passed. Information only, never a reason to open or shut anything. */
export function dDay(date:string,today:number){
 const day=eventDay(date),left=day===null?-1:day-today
 return left>0?'D-'+left:left===0?'D-DAY':''
}
/** 2026-12-28 as 2026. 12. 28. */
export function shortDate(date:string){
 const day=eventDay(date)
 return day===null?'':new Date(day*dayMs).toISOString().slice(0,10).split('-').map(Number).join('. ')+'.'
}
/** 2026-12-28 as 2026년 12월 28일 (월) */
export function longDate(date:string){
 const day=eventDay(date)
 return day===null?'추후 공지':new Date(day*dayMs).toLocaleDateString('ko-KR',{month:'long',day:'numeric',year:'numeric',weekday:'short',timeZone:'UTC'}).replace(/ ([일월화수목금토])$/,' ($1)')
}
/** Milliseconds until the Korean date changes. */
export const untilMidnight=(at:number)=>(koreaDay(at)+1)*dayMs-9*3600000-at

import type {Dashboard} from './data'

export type Intake='before'|'ended'|'unknown'
/** Settings only say open or shut. Name the reason when the event data proves it, otherwise stay neutral. */
export function closedIntake({config:c,stats:t,serverNow}:Pick<Dashboard,'config'|'stats'|'serverNow'>):Intake{
 if(c.stage==='closed')return 'ended'
 const used=t.waiting||t.progress||t.done||t.total
 return c.stage==='pre'&&c.date&&!used&&serverNow<Date.parse(c.date+'T00:00:00+09:00')?'before':'unknown'
}
/** 2026-12-28 as 2026. 12. 28. */
export const shortDate=(date:string)=>date&&date.split('-').map(Number).join('. ')+'.'

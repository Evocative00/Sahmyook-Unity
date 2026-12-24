import type {Dispute,RecordView} from './data'

export const unopenedDelay=30*60_000
export const unansweredDelay=24*60*60_000

// Only a new consent writes an explicit zero. NULL from older releases is unknown.
export function canReleaseUnopened(r:Pick<RecordView,'state'|'accountOpenedAt'|'changed'>,now:number){
 return r.state==='authorized' && r.accountOpenedAt===0 && r.changed>0 && now-r.changed>=unopenedDelay
}

export function canCloseUnconfirmed(c:Dispute,now:number){
 return c.state==='review' && !c.closed && c.reviewed>0 && now-c.reviewed>=unansweredDelay &&
  c.studentAnswer!=='issue' && c.donorAnswer!=='issue' && (!c.studentAnswer||!c.donorAnswer)
}

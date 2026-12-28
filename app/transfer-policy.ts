import type {RecordView,TransferTimeout} from './data'

// The only place that defines how long a donor has after first opening the account.
// Changing it affects new disclosures. Deadlines already stored in D1 stay as issued.
export const DONATION_TRANSFER_TIMEOUT_SECONDS=600
export const transferMinutes=DONATION_TRANSFER_TIMEOUT_SECONDS/60
// The operator can release a silent case after this long even without the student's answer.
export const TRANSFER_REVIEW_SECONDS=24*60*60

export const cautionSeconds=180
export const urgentSeconds=60
export function transferLeft(deadline:number,now:number){
 return Math.max(0,Math.ceil((deadline-now)/1000))
}
export function transferTone(left:number){
 return left<=urgentSeconds?'urgent' as const:left<=cautionSeconds?'caution' as const:'calm' as const
}
export const clockText=(left:number)=>String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0')

type Part=Pick<RecordView,'state'|'timeout'|'reportedAt'|'transferExpiresAt'>
export const reportedLate=(r:Part)=>r.state==='sent'&&!!r.reportedAt&&!!r.transferExpiresAt&&r.reportedAt>=r.transferExpiresAt
export const openLate=(t:TransferTimeout)=>t.lateAt>0&&!t.lateClosedAt
// The share stays reserved in each of these until someone confirms what happened.
export const needsTransferCheck=(r:Part)=>r.state==='overdue'||reportedLate(r)||r.state==='hold'&&!!r.timeout

export const claimedLate=(r:Part)=>needsTransferCheck(r)&&r.timeout?.donorAnswer==='paid'||reportedLate(r)
export const deniedByStudent=(r:Part)=>needsTransferCheck(r)&&r.timeout?.studentAnswer==='none'
export const maybeDuplicate=(t:TransferTimeout)=>t.lateAt>0&&t.lateResult!=='closed'&&!!t.successors
export function transferLabel(r:RecordView,now:number){
 if(r.state==='authorized'){
  if(r.accountOpenedAt===0)return '계좌 확인 전'
  if(!r.transferExpiresAt)return ''
  const left=transferLeft(r.transferExpiresAt,now)
  return left===0?transferMinutes+'분 초과 · 처리 중':(left<=cautionSeconds?'송금 마감 임박 · ':'송금 대기 · ')+clockText(left)+' 남음'
 }
 if(needsTransferCheck(r))return '송금 확인 필요'
 return r.state==='done'?'학생 수령 확인 완료':''
}

// Neither silence nor an elapsed clock proves that no money moved.
export function canReleaseTimeout(r:Part,now:number){
 const t=r.timeout
 return r.state==='overdue'&&!!t&&!t.donorAnswer&&!t.releasedAt&&
  (t.studentAnswer==='none'||now-t.expiredAt>=TRANSFER_REVIEW_SECONDS*1000)
}

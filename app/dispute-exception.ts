import type {Dispute} from './data'
import {unansweredDelay} from './unresponsive'
import {eligibleClaim} from './eligibility-server'

// Scope the operator's single approval to the reviewed snapshot. No case
// numbers in source, no reusable grant, no client-supplied allowlist.
const approval='d6cb521ffbe197b4b975e57387e95b12f39013295363061768bef6828ba98d23'
const expiredApproval='4d2db758f423fbf42b3ae8743c474a72db45ec387bccf0ffb40064923bd58d0c'
export async function approvedOnce(c:Dispute,now:number){
 if(c.state!=='review'||c.closed!==0||c.version!==3||c.role!=='student'||c.category!=='missing'||
    c.studentAnswer!=='none'||!c.studentAt||c.donorAnswer!==''||c.donorAt!==0||
    c.ref===c.parent||!c.reviewed||now<c.reviewed||now-c.reviewed>=unansweredDelay)return false
 const input=[c.id,c.ref,c.parent,c.amount,c.opened,c.reviewed,c.studentAt].join('|')
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input))
 const key=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
 return key===approval?'sent':key===expiredApproval?'expired':false
}

export const releaseReason='학생 미수령 확인, 후원자 미응답으로 송금 여부 미확인. 이번 건에 한해 운영자가 기존 연결을 해제했습니다. 추가 송금하지 마시고 실제 이체나 입금 확인 시 이전 연결에서 알려 주세요.'

// The version also changes on any answer edit. Recheck all decision inputs
// in the write, even if the console or the preceding read is stale.
const closeReviewed=`UPDATE disputes SET state='released',closed=?,resolution=?,version=version+1
 WHERE id=? AND ref=? AND parent=? AND amount=? AND opened=? AND reviewed=? AND studentAt=?
   AND student=? AND donor=? AND student<>donor AND role='student' AND category='missing'
   AND state='review' AND closed=0 AND version=3 AND studentAnswer='none' AND donorAnswer='' AND donorAt=0
   AND reviewed>? AND EXISTS(SELECT 1 FROM settings WHERE id=1 AND funding=1)
   AND NOT EXISTS(SELECT 1 FROM disputes other WHERE other.student=disputes.student AND other.id<>disputes.id)
   AND NOT EXISTS(SELECT 1 FROM reconciliation_log l WHERE l.id=disputes.parent)`

export const closeException=`${closeReviewed}
   AND NOT EXISTS(SELECT 1 FROM transfer_timeouts t WHERE t.parent=disputes.parent)
   AND EXISTS(SELECT 1 FROM parts p JOIN requests r ON r.id=p.parent
     WHERE p.id=disputes.ref AND p.parent=disputes.parent AND p.donor=disputes.donor
       AND r.student=disputes.student AND r.amount=disputes.amount AND p.amount=disputes.amount
       AND r.state='ready' AND r.received=0 AND r.settlement IS NULL AND ${eligibleClaim('r')}
       AND p.state='hold' AND p.accountOpenedAt>0 AND p.reportedAt BETWEEN p.accountOpenedAt AND p.transferExpiresAt
       AND p.reportedAt<=disputes.opened AND p.transferExpiresAt<=?
       AND NOT EXISTS(SELECT 1 FROM parts s WHERE s.parent=r.id AND s.id<>p.id)
       AND EXISTS(SELECT 1 FROM match_events m WHERE m.ref=p.id AND m.kind='sent' AND m.at=p.reportedAt
         AND m.amount=p.amount AND m.student=r.student AND m.donor=p.donor))`

// Reuse the released-connection ledger so the previous donor is excluded
// and either party can report a late deposit. There was no expiry event.
export const keepCorrectionPath=`INSERT INTO transfer_timeouts
 (id,parent,student,donor,amount,openedAt,deadline,expiredAt,studentAnswer,studentAt,releasedAt,releasedBy,note)
 SELECT p.id,p.parent,d.student,p.donor,p.amount,p.accountOpenedAt,p.transferExpiresAt,0,
   d.studentAnswer,d.studentAt,d.closed,'exception',
   '후원자 미응답 · 송금 표시 '||strftime('%Y-%m-%d %H:%M:%S',p.reportedAt/1000,'unixepoch','+9 hours')
 FROM disputes d JOIN parts p ON p.id=d.ref WHERE d.id=? AND changes()=1`

// A timed-out partial gift already has a ledger row. Require that exact
// timeout, the student's earlier denial and one settled sibling covering
// the rest of the request. Group guards by row to stay below D1's expression
// depth limit. A changed answer or late payment stops the batch.
export const closeExpiredShare=`${closeReviewed}
 AND NOT EXISTS(SELECT 1 FROM transfer_timeouts t WHERE t.parent=disputes.parent AND t.id<>disputes.ref)
 AND EXISTS(SELECT 1 FROM parts p JOIN requests r ON r.id=p.parent
   JOIN transfer_timeouts t ON t.id=p.id AND t.parent=r.id
   WHERE (p.id=disputes.ref AND p.parent=disputes.parent AND p.donor=disputes.donor
       AND r.student=disputes.student AND p.amount=disputes.amount)
     AND (r.state='ready' AND r.settlement IS NULL AND r.donor IS NULL AND r.payment IS NULL
       AND r.payout IS NULL AND r.payoutUntil IS NULL AND r.heldAccount IS NULL)
     AND ${eligibleClaim('r')}
     AND (r.received>0 AND r.amount=r.received+p.amount)
     AND 1=(SELECT count(*) FROM parts s WHERE s.parent=r.id AND s.id<>p.id)
     AND EXISTS(SELECT 1 FROM parts s WHERE s.parent=r.id AND s.state='done'
       AND s.amount=r.received AND s.donor<>p.donor AND s.id<>p.id)
     AND (p.state='hold' AND p.changed=disputes.opened AND p.payment IS NULL AND p.reportedAt IS NULL
       AND p.accountOpenedAt>0 AND p.transferExpiresAt>p.accountOpenedAt AND p.transferExpiresAt<=?)
     AND (t.donor=p.donor AND t.student=r.student AND t.amount=p.amount
       AND t.openedAt=p.accountOpenedAt AND t.deadline=p.transferExpiresAt
       AND t.expiredAt BETWEEN t.deadline AND t.studentAt)
     AND (t.studentAnswer='none' AND t.studentAt<=disputes.opened AND t.donorAnswer='' AND t.donorAt=0)
     AND (t.releasedAt=0 AND t.releasedBy='' AND t.note='' AND t.lateAt=0 AND t.lateClosedAt=0)
     AND NOT EXISTS(SELECT 1 FROM match_events m WHERE m.ref=p.id
       AND m.kind IN ('sent','received','late','released','resolved','reopened','lapsed'))
     AND 6=(SELECT count(DISTINCT m.kind) FROM match_events m WHERE m.ref=p.id AND m.amount=p.amount
       AND m.student=r.student AND m.donor=p.donor AND (
         (m.kind='matched' AND m.at=p.created) OR (m.kind='opened' AND m.at=t.openedAt)
         OR (m.kind='overdue' AND m.at BETWEEN t.deadline AND t.expiredAt)
         OR (m.kind='unreceived' AND m.at=t.studentAt) OR (m.kind='reported' AND m.at=disputes.opened)
         OR (m.kind='reviewing' AND m.at=disputes.reviewed))))`

export const markExpiredRelease=`UPDATE transfer_timeouts
 SET releasedAt=?,releasedBy='exception',note='기한 초과 · 학생 미수령 확인 · 후원자 미응답으로 송금 여부 미확인'
 WHERE id=? AND changes()=1`

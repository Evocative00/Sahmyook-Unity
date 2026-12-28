import {env} from 'cloudflare:workers'
import type {RecordView} from './data'
import {eligibleClaim} from './eligibility-server'

// Approval for one recorded receipt only. Derive the fingerprint exclusively
// from the server snapshot, never from a caller-supplied set of timestamps.
const approval='c70a0ab2b520bbcbd0ee4320efa941cf877e3df2577c6d89bd806dce825ed986'
type Receipt=Pick<RecordView,'id'|'parent'|'state'|'amount'|'rev'|'created'|'accountOpenedAt'|'changed'> & {reportedAt?:number|null}
const q=(sql:string,...args:unknown[])=>env.DB!.prepare(sql).bind(...args)

// A single fully allocated, unreconciled share, with an early confirmation
// and no transfer report. Fail closed on any intervening review or allocation.
const source=`FROM parts p JOIN requests r ON r.id=p.parent
 WHERE p.id=? AND p.parent=? AND p.amount=? AND p.rev=? AND p.created=? AND p.accountOpenedAt=? AND p.changed=?
 AND p.state='done' AND p.reportedAt IS NULL AND p.transferExpiresAt>p.changed
 AND p.transferExpiresAt<=CAST(unixepoch()*1000 AS INTEGER)
 AND EXISTS(SELECT 1 FROM settings WHERE id=1 AND funding=1) AND ${eligibleClaim('r')}
 AND r.settlement IS NULL AND r.payment IS NULL AND r.donor IS NULL
 AND r.state='done' AND r.amount=p.amount AND r.received=p.amount AND r.changed=p.changed
 AND r.student<>p.donor AND p.payment IS NULL AND p.payoutUntil IS NULL AND p.heldAccount IS NULL
 AND r.payout IS NULL AND r.payoutUntil IS NULL AND r.heldAccount IS NULL
 AND NOT EXISTS(SELECT 1 FROM parts sibling WHERE sibling.parent=r.id AND sibling.id<>p.id)
 AND NOT EXISTS(SELECT 1 FROM reconciliation_log WHERE id=r.id)
 AND NOT EXISTS(SELECT 1 FROM disputes WHERE parent=r.id OR ref=p.id)
 AND NOT EXISTS(SELECT 1 FROM transfer_timeouts WHERE parent=r.id)
 AND NOT EXISTS(SELECT 1 FROM match_events WHERE ref=p.id AND kind IN ('sent','reopened'))
 AND 3=(SELECT COUNT(DISTINCT m.kind) FROM match_events m WHERE m.ref=p.id AND m.student=r.student
  AND m.donor=p.donor AND m.amount=p.amount AND ((m.kind='received' AND m.at=p.changed)
    OR (m.kind='opened' AND m.at=p.accountOpenedAt) OR (m.kind='matched' AND m.at=p.created)))`

async function approvedSnapshot(p:Receipt){
 if(!p.parent||p.state!=='done'||!p.accountOpenedAt||p.reportedAt!=null)return
 const args=[p.id,p.parent,p.amount,p.rev,p.created,p.accountOpenedAt,p.changed]
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(args.join('|')))
 if(Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')===approval)return args
}

export async function canReviewReceipt(p:Receipt){
 const args=await approvedSnapshot(p)
 return !!args&&!!await q('SELECT 1 '+source,...args).first()
}

export async function reviewReceiptOnce(p:Receipt){
 const args=await approvedSnapshot(p)
 if(!args||!p.parent)return false
 const now=Date.now()
 // The applicant reported the mistaken confirmation outside the site.
 // Do not invent participant answers or overwrite the original receipt.
 const reason='학생이 수령 확인 후 미입금을 알려와 운영자가 이번 연결을 해제했습니다. 실제 송금 여부는 미확인입니다. 추가 송금하지 마세요. 양측 모두 거래 내역을 확인하고 이체나 입금이 있으면 이전 연결에서 알려 주세요.'
 const [started]=await env.DB!.batch([
  q(`INSERT INTO disputes(id,ref,parent,amount,student,donor,role,category,detail,opened,state,reviewed,closed,resolution)
    SELECT upper(hex(randomblob(6))),p.id,r.id,p.amount,r.student,p.donor,'operator','missing',
     '수령 확인 오조작 제보 후 학생이 별도로 미입금을 재확인함. 후원자의 실제 송금 여부 미확인.',
     ?,'released',?,?,? `+source,now,now,now,reason,...args),
  // Retain the prior donor exclusion and the late-transfer reporting path.
  q(`INSERT INTO transfer_timeouts(id,parent,student,donor,amount,openedAt,deadline,expiredAt,releasedAt,releasedBy,note)
    SELECT p.id,p.parent,d.student,p.donor,p.amount,p.accountOpenedAt,p.transferExpiresAt,0,d.closed,'exception',
      '수령 확인 정정 · 후원자 송금 여부 미확인' FROM parts p JOIN disputes d ON d.ref=p.id AND d.parent=p.parent
    WHERE p.id=? AND d.state='released' AND d.closed=? AND changes()=1`,p.id,now),
  q("DELETE FROM parts WHERE id=? AND state='done' AND changes()=1",p.id),
  q("UPDATE requests SET state='ready',received=0,changed=?,rev=rev+1 WHERE id=? AND changes()=1",now,p.parent),
  q(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor)
    SELECT lower(hex(randomblob(16))),ref,'released',amount,?,student,donor FROM disputes
    WHERE ref=? AND state='released' AND closed=? AND changes()=1`,now,p.id,now)
 ])
 return started.meta.changes===1
}

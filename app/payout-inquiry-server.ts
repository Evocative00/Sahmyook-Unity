import {env} from 'cloudflare:workers'
import {eligibleClaim,unrestricted} from './eligibility-server'
import {confirmationEligible} from './payout-policy'
import {pausedSql} from './transfer-sql'

// Selected by the operator for a specific outstanding balance. A new
// registration, allocation, restriction or hold invalidates the selection.
export const registrationSource=`match_events e
 JOIN requests r ON r.id=e.ref AND r.student=e.student
 JOIN student_mail m ON m.student=e.student AND m.school=1 AND m.account IS NOT NULL`
export const registrationOpen=`e.kind='payoutRegistrationInquiry' AND e.donor IS NULL
 AND e.amount>0 AND e.at>=r.changed AND r.state='ready'
 AND r.payout IS NULL AND r.payoutUntil IS NULL AND r.heldAccount IS NULL
 AND e.amount=r.amount-COALESCE((SELECT SUM(p.amount) FROM parts p WHERE p.parent=r.id),0)
 AND NOT ${confirmationEligible} AND NOT ${pausedSql('r.id')}
 AND ${eligibleClaim('r')} AND ${unrestricted('r.student')}
 AND EXISTS(SELECT 1 FROM settings WHERE id=1 AND funding=1)`

export const registrationText='새 후원자와 연결하려면 계좌를 다시 등록해 주세요.\n\n'+
 '교통비를 다시 신청할 필요는 없어요. 마이페이지 → 교통비 신청에서 ‘계좌 미리 등록’을 켜고 본인 계좌를 입력한 뒤 두 항목에 동의해 주세요.\n\n'+
 '계좌번호는 삼육동행 사이트에서만 입력해 주세요.'

export async function registrationInquiry(student:string){
 const row=await env.DB!.prepare(`SELECT e.id,e.ref,e.amount FROM ${registrationSource}
  WHERE e.student=? AND e.studentRead=0 AND ${registrationOpen}
  ORDER BY e.at DESC LIMIT 1`).bind(student).first<{id:string;ref:string;amount:number}>()
 if(!row||!/^[a-f0-9]{32}$/.test(row.id))return
 return {...row,kind:'payoutRegistration' as const,message:registrationText}
}

// Popup events never schedule mail on their own. A short-lived operator
// dispatch and an existing, ended match on the same claim are both required.
export const registrationQueue='match:registration:'
export const registrationMailSource=`auth_mail_quota job JOIN match_events e ON
 e.id=substr(job.bucket,${registrationQueue.length+1}) JOIN requests r ON r.id=e.ref AND r.student=e.student
 JOIN student_mail m ON m.student=e.student AND m.school=1 AND m.account IS NOT NULL`
export function registrationMailOpen(clock:'?1'|'?2'){
 return `job.bucket GLOB '${registrationQueue}*' AND job.hits=0 AND job.expires>${clock}
  AND e.at BETWEEN ${clock}-900000 AND ${clock} AND ${registrationOpen}
  AND (r.email GLOB 'match-v1:*' OR r.email GLOB 'match-v2:*')
  AND (EXISTS(SELECT 1 FROM disputes d WHERE d.parent=r.id AND d.student=r.student
    AND d.state='released' AND d.closed>0 AND d.closed<=e.at)
   OR EXISTS(SELECT 1 FROM transfer_timeouts t WHERE t.parent=r.id AND t.student=r.student
    AND t.releasedAt>0 AND t.releasedAt<=e.at AND t.lateResult<>'received'))`
}

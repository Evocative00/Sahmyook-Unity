import {env} from 'cloudflare:workers'
import {validDisputeText,disputeCategories,won,type Dispute,type RideNotice,type RecordView} from './data'
import {changeNotices} from './match-server'
import {syncTimeout} from './transfer-server'
import {openLateSql} from './transfer-sql'
import {eligibleClaim,unrestricted} from './eligibility-server'
import {canCloseUnconfirmed,canReleaseUnopened,unopenedDelay,unansweredDelay} from './unresponsive'
import {approvedOnce,closeException,closeExpiredShare,keepCorrectionPath,markExpiredRelease,releaseReason} from './dispute-exception'

const q=(s:string,...args:unknown[])=>args.length?env.DB!.prepare(s).bind(...args):env.DB!.prepare(s)
type Body=Record<string,unknown>
type Internal=Dispute&{student:string;donor:string}
type Connection={id:string;student:string;donor:string|null;parent?:string;amount:number}
const stale='다른 화면에서 처리했거나 답변이 바뀌었습니다. 최신 내역을 확인하세요.'
const fail=(error:string,status=400)=>Response.json({error},{status,headers:{'Cache-Control':'private, no-store'}})
const complete=()=>Response.json({ok:true},{headers:{'Cache-Control':'private, no-store'}})
const allowed=(v:unknown)=>typeof v==='string'&&validDisputeText(v)
const invalidText='연락처, 계좌번호, 링크 없이 2~160자로 작성해 주세요.'

// Shared by the console preview and the conditional update. Direct legacy
// transfers lack independent disclosure and transfer clocks while on hold.
const reviewedShare=(evidence:string)=>`EXISTS (
   SELECT 1 FROM parts p JOIN requests r ON r.id=p.parent
   WHERE p.id=disputes.ref AND p.parent=disputes.parent AND p.donor=disputes.donor
     AND p.amount=disputes.amount AND p.amount>0 AND r.student=disputes.student
     AND r.state='ready' AND r.student NOT LIKE 'archived:%' AND r.received+p.amount<=r.amount
     AND p.state='hold' AND p.changed=disputes.opened AND p.payment IS NULL AND p.heldAccount IS NULL
     AND (${evidence})
     AND NOT EXISTS(SELECT 1 FROM transfer_timeouts t WHERE t.id=p.id)
     AND NOT ${openLateSql('r.id')}
     AND COALESCE((SELECT checked FROM reconciliation_log WHERE id=r.id ORDER BY version DESC LIMIT 1),0)=0
 )`
const reviewed=`disputes.state='review' AND disputes.closed=0 AND disputes.reviewed>0
 AND disputes.student<>disputes.donor AND disputes.ref<>disputes.parent`

// A sender-name mention only narrows the review list. A single site event
// cannot certify a bank transfer. Require separate operator attestation too.
export function senderNameCandidate(detail:unknown){
 if(typeof detail!=='string')return false
 const text=detail.normalize('NFKC').replace(/\s+/g,'')
 return /입금자|송금자|보내는(?:사람|분|이)|보낸(?:사람|분|이)|표시명|이체자|받는분통장/.test(text)
   && !/중복|두번|두차례|두건|2번|2회|2건|이중(?:송금|입금|이체)|추가(?:송금|입금|이체)|재송금|환불|반환|미입금|오입금|금액차이/.test(text)
}
// Version 3 is the initial report, review and exactly one answer in either
// order. Edits replace the old answer, so keep edited cases in normal review.
const restorable=`${reviewed} AND disputes.role='donor' AND disputes.studentAnswer='' AND disputes.studentAt=0
 AND ((disputes.category='other' AND disputes.donorAnswer IN ('','paid','issue'))
   OR (disputes.category='duplicate' AND disputes.version=3 AND disputes.donorAnswer='paid'
     AND disputes.donorAt>=disputes.opened
     AND 1=(SELECT COUNT(*) FROM match_events m WHERE m.ref=disputes.ref AND m.kind='sent')))
 AND ${reviewedShare(`p.accountOpenedAt>0 AND p.accountOpenedAt<=p.reportedAt
   AND p.reportedAt<p.transferExpiresAt AND p.reportedAt<=disputes.opened
   AND EXISTS(SELECT 1 FROM match_events m WHERE m.ref=p.id AND m.kind='sent' AND m.at=p.reportedAt
     AND m.student=r.student AND m.donor=p.donor AND m.amount=p.amount)
   AND NOT EXISTS(SELECT 1 FROM match_events m WHERE m.ref=p.id
     AND m.kind IN ('received','receiptClosed','released','reopened'))`)}`
const restoredReason='운영자가 학생의 수령 확인 지연 신고를 종결하고 기존 송금 알림을 복원했습니다. 학생이 직접 확인할 때까지 수령액에는 포함되지 않습니다. 추가 송금하지 마세요.'
const senderReason='입금자명 변경 문의로 기존 송금 알림을 복원했습니다. 추가 송금하지 마세요. 실제 입금 여부를 확인하고 미입금이나 중복 입금이 있으면 다시 신고해 주세요.'

// A report overwrites p.changed. Measure the 30 minutes from actual consent,
// including manual acceptance after an earlier match. NULL disclosure is unknown.
const releasable=`${reviewed} AND disputes.role='student' AND disputes.category='missing'
 AND disputes.version=3 AND disputes.studentAnswer='none' AND disputes.studentAt>=disputes.opened
 AND disputes.donorAnswer='' AND disputes.donorAt=0
 AND EXISTS(SELECT 1 FROM settings WHERE id=1 AND funding=1)
 AND ${reviewedShare(`p.accountOpenedAt=0 AND p.transferExpiresAt IS NULL AND p.reportedAt IS NULL
   AND p.payoutUntil IS NULL AND p.created>0
   AND EXISTS(SELECT 1 FROM match_events m WHERE m.ref=p.id AND m.kind='matched' AND m.at=p.created
     AND m.student=r.student AND m.donor=p.donor AND m.amount=p.amount)
   AND EXISTS(SELECT 1 FROM match_events a WHERE a.ref=p.id AND a.kind='accepted'
     AND a.student=r.student AND a.donor=p.donor AND a.amount=p.amount
     AND a.at BETWEEN p.created AND disputes.opened AND a.at<=?)
   AND NOT EXISTS(SELECT 1 FROM match_events e WHERE e.ref=p.id
     AND e.kind NOT IN ('matched','reminder','accepted','reported','answered','reviewing'))
   AND NOT EXISTS(SELECT 1 FROM parts s WHERE s.parent=r.id AND s.id<>p.id AND s.state='hold')
   AND r.received=COALESCE((SELECT SUM(s.amount) FROM parts s WHERE s.parent=r.id AND s.state='done'),0)
   AND ${eligibleClaim('r')} AND ${unrestricted('r.student')}`)}`
const unopenedReason='학생이 미수령으로 답했고 후원자가 계좌를 열지 않아 운영자가 이 연결만 해제했습니다. 이 연결로는 송금하지 마세요. 실제 이체나 입금이 있었다면 운영진에게 알려 주세요.'

export function disputeQuery(operator:boolean,user:string|null,practice=false){
 const columns="id,ref,parent,amount,category,state,version,opened,reviewed,closed,studentAnswer,donorAnswer,studentAt,donorAt,resolution,CASE WHEN role='auto' THEN 1 END automatic"
 const order=" ORDER BY CASE WHEN closed=0 THEN 0 ELSE 1 END,opened DESC,rowid DESC"
 // Both parties see the financial outcome. Never select report text or private identities for participants.
 if(!operator)return q("SELECT "+columns+",CASE WHEN student=? THEN 'student' ELSE 'donor' END mine FROM disputes WHERE student=? OR donor=?"+order,user,user,user)
 const flags=practice?'':`,CASE WHEN state='review' THEN (${restorable}) END AS canRestoreSent,
   CASE WHEN state='review' THEN (${releasable}) END AS canReleaseUnopenedDispute`
 return q("SELECT "+columns+",role,detail,(ref=parent) legacyDirect"+flags+" FROM disputes"+order,
   ...(practice?[]:[Date.now()-unopenedDelay]))
}

// This private event is addressed to the member who reported the transfer.
// Only an explicit operator-created event is eligible, never a report alone.
export async function donorTransferInquiry(user:string){
 const row=await q(`SELECT e.id,p.reportedAt,p.amount FROM match_events e
   JOIN disputes d ON d.id=e.ref AND d.donor=e.student AND d.student<>d.donor
   JOIN student_mail m ON m.student=d.donor AND m.account IS NOT NULL
   JOIN parts p ON p.id=d.ref AND p.donor=d.donor AND p.amount=d.amount AND p.parent=d.parent
   JOIN requests r ON r.id=d.parent AND r.student=d.student
   WHERE e.kind='donorTransferInquiry' AND e.student=? AND e.donor IS NULL
    AND e.studentRead=0 AND e.amount=0 AND e.at>=d.opened
    AND d.role='student' AND d.category='missing' AND d.state IN ('open','review') AND d.closed=0
    AND d.studentAnswer='none' AND d.donorAnswer='' AND p.state='hold'
    AND p.reportedAt>0 AND p.reportedAt<=d.opened AND p.amount>0
    AND EXISTS(SELECT 1 FROM match_events s WHERE s.kind='sent' AND s.ref=p.id
      AND s.at=p.reportedAt AND s.student=d.student AND s.donor=d.donor AND s.amount=p.amount)
   ORDER BY e.at DESC LIMIT 1`,user).first<{id:string;reportedAt:number;amount:number}>()
 if(!row||!/^[a-f0-9]{32}$/.test(row.id))return
 const kst=new Date(row.reportedAt+9*3600000),hour=kst.getUTCHours()
 const when=(kst.getUTCMonth()+1)+'월 '+kst.getUTCDate()+'일 '+(hour<12?'오전 ':'오후 ')+
   (hour%12||12)+'시 '+String(kst.getUTCMinutes()).padStart(2,'0')+'분경'
 return {id:row.id,message:'후원해 주신 학생으로부터 아직 입금이 확인되지 않았다는 문의가 접수되었습니다.\n\n'+
   when+' '+won(row.amount)+'의 실제 이체 내역을 확인하신 후 운영진에게 연락 부탁드립니다.\n\n중복 송금 방지를 위해 추가 송금은 하지 말아 주세요.'}
}

// Only a separately addressed notice may disclose this reviewed, fixed sender
// label. Never copy the donor's private report text into the student response.
export async function studentDepositInquiry(user:string){
 const row=await q(`SELECT e.id,d.ref,p.reportedAt,p.amount FROM match_events e
   JOIN disputes d ON d.id=e.ref AND d.student=e.student AND d.student<>d.donor
   JOIN student_mail m ON m.student=d.student AND m.school=1 AND m.account IS NOT NULL
   JOIN parts p ON p.id=d.ref AND p.parent=d.parent AND p.donor=d.donor AND p.amount=d.amount
   JOIN requests r ON r.id=p.parent AND r.student=d.student AND r.state='ready'
   WHERE e.kind='studentDepositInquiry' AND e.student=? AND e.donor IS NULL
    AND e.studentRead=0 AND e.amount=0 AND e.at>=d.reviewed
    AND d.role='donor' AND d.category='duplicate' AND d.state='review' AND d.reviewed>0 AND d.closed=0
    AND d.studentAnswer='' AND d.studentAt=0 AND d.donorAnswer='paid' AND d.donorAt>0
    AND instr(d.detail,'고생했습니다')>0 AND p.state='hold' AND p.amount>0
    AND p.reportedAt>0 AND p.reportedAt<=d.opened
    AND EXISTS(SELECT 1 FROM match_events s WHERE s.kind='sent' AND s.ref=p.id
      AND s.at=p.reportedAt AND s.student=d.student AND s.donor=d.donor AND s.amount=p.amount)
   ORDER BY e.at DESC LIMIT 1`,user).first<{id:string;ref:string;reportedAt:number;amount:number}>()
 if(!row||!/^[a-f0-9]{32}$/.test(row.id))return
 const kst=new Date(row.reportedAt+9*3600000),hour=kst.getUTCHours()
 const when=(kst.getUTCMonth()+1)+'월 '+kst.getUTCDate()+'일 '+(hour===12?'낮 ':hour<12?'오전 ':'오후 ')+
   (hour%12||12)+'시 '+String(kst.getUTCMinutes()).padStart(2,'0')+'분경'
 const amount=won(row.amount)
 return {id:row.id,ref:row.ref,message:'안녕하세요, 삼육동행 운영진입니다.\n\n'+
   '후원자분께서 '+when+' 입금자명을 ‘고생했습니다’로 바꿔 '+amount+'을 송금하셨다고 알려주셨습니다.\n\n'+
   '은행 앱에서 입금 내역을 확인해 주세요. 한 번만 정상 입금됐다면 마이페이지 → 후원 내역 → 신고 확인 및 답변에서 ‘'+amount+' 전액을 받았어요’를 선택해 주세요.\n\n'+
   '입금이 없다면 ‘전혀 받지 않았어요’를, 중복·일부 입금 등 문제가 있다면 ‘아직 문제가 있어요’를 선택해 주세요. 감사합니다.'}
}

export function validReport(b:Body){
 return b.confirm===true&&typeof b.category==='string'&&Object.hasOwn(disputeCategories,b.category)&&allowed(b.note)
}
// Immediately after the hold transition, inside the same D1 transaction.
export function recordDispute(b:Body,r:Connection,role:string,now:number){
 return q(`INSERT INTO disputes(id,ref,parent,amount,student,donor,role,category,detail,opened)
   SELECT upper(hex(randomblob(6))),?,?,?,?,?,?,?,?,? WHERE changes()>0`,
   r.id,r.parent||r.id,r.amount,r.student,r.donor,role,b.category,String(b.note).trim(),now)
}

function notify(c:Internal,kind:RideNotice['kind'],now:number,answeredBy?:string){
 return q(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor,studentRead,donorRead)
   SELECT lower(hex(randomblob(16))),?,?,?,?,?,?,?,? WHERE changes()>0`,
   c.ref,kind,c.amount,now,c.student,c.donor,+(answeredBy==='student'),+(answeredBy==='donor'))
}

// Operator-only caller. No timer can release an account that may have been seen.
export async function releaseUnopened(b:Body,r:Connection&Pick<RecordView,'rev'|'state'|'accountOpenedAt'|'changed'>){
 const now=Date.now()
 if(b.confirm!==true||!allowed(b.note))return fail(invalidText)
 if(!r.donor||!canReleaseUnopened(r,now))return fail('동의 후 30분이 지나고 계좌 미열람이 확실한 연결만 해제할 수 있습니다.',409)
 const guard=` WHERE id=? AND rev=? AND donor=? AND state='authorized' AND payment IS NOT NULL
   AND accountOpenedAt=0 AND changed>0 AND changed<=?
   AND NOT EXISTS(SELECT 1 FROM disputes WHERE ref=? AND closed=0)`
 const args=[r.id,r.rev,r.donor,now-unopenedDelay,r.id]
 const change=r.parent?
  q('DELETE FROM parts'+guard+" AND EXISTS(SELECT 1 FROM requests WHERE id=parts.parent AND state='ready')",...args):
  q(`UPDATE requests SET state='ready',donor=NULL,sender=NULL,cheer=NULL,email=NULL,payment=NULL,
     accountOpenedAt=NULL,note=NULL,changed=?,rev=rev+1`+guard+" AND received=0 AND NOT EXISTS(SELECT 1 FROM parts WHERE parent=requests.id)",now,...args)
 // Keep the free-text note private. Both parties see a fixed explanation and time.
 const audit=q(`INSERT INTO disputes(id,ref,parent,amount,student,donor,role,category,detail,opened,state,closed,resolution)
   SELECT upper(hex(randomblob(6))),?,?,?,?,?,'operator','other',?,?,'released',?,
   '동의 후 30분 이상 계좌 미열람으로 연결 해제' WHERE changes()>0`,
   r.id,r.parent||r.id,r.amount,r.student,r.donor,String(b.note).trim(),now,now)
 const batch=[change,audit,...changeNotices('release',r,now)]
 if(r.parent)batch.push(parentUpdate(r.parent,now))
 const [result]=await env.DB!.batch(batch)
 return result.meta.changes?complete():fail(stale,409)
}

// Preserve the closed record and collect fresh answers. Reopening never restores
// the encrypted account or exposes it to either party.
export function reopenParent(parent:string,now:number){
 return q(`UPDATE requests SET changed=?,rev=rev+1,
   state=CASE WHEN state='unconfirmed' AND amount>(SELECT SUM(amount) FROM parts WHERE parent=requests.id)
              THEN 'unconfirmed' ELSE 'ready' END WHERE id=? AND changes()>0`,now,parent)
}
async function reopen(b:Body,c:Internal,now:number){
 if(b.confirm!==true||!allowed(b.note))return fail(invalidText)
 if(c.state!=='unconfirmed'||!c.closed)return fail(stale,409)
 const direct=c.parent===c.ref
 const connection=direct?
  "SELECT 1 FROM requests r WHERE r.id=d.ref AND r.student=d.student AND r.donor=d.donor AND r.amount=d.amount AND r.state='unconfirmed'":
  `SELECT 1 FROM parts p JOIN requests r ON r.id=p.parent WHERE p.id=d.ref AND p.parent=d.parent AND r.student=d.student
    AND p.donor=d.donor AND p.amount=d.amount AND r.state IN ('ready','unconfirmed') AND p.state='unconfirmed'`
 const create=q(`INSERT INTO disputes(id,ref,parent,amount,student,donor,role,category,detail,opened,state,reviewed)
   SELECT upper(hex(randomblob(6))),ref,parent,amount,student,donor,'operator',category,?,?,'review',?
   FROM disputes d WHERE d.id=? AND d.version=? AND d.state='unconfirmed' AND d.closed>0
    AND NOT EXISTS(SELECT 1 FROM disputes later WHERE later.ref=d.ref AND later.rowid>d.rowid)
    AND EXISTS(${connection})
    AND COALESCE((SELECT checked FROM reconciliation_log WHERE id=d.parent ORDER BY version DESC LIMIT 1),0)=0`,
    String(b.note).trim(),now,now,c.id,c.version)
 const hold=q(`UPDATE ${direct?'requests':'parts'} SET state='hold',changed=?,rev=rev+1
   WHERE id=? AND state='unconfirmed' AND changes()>0`,now,c.ref)
 const batch=[create,hold,notify(c,'reopened',now)]
 if(!direct)batch.push(reopenParent(c.parent,now))
 const [result]=await env.DB!.batch(batch)
 return result.meta.changes?complete():fail('최신 종료 건인지 확인하세요. 대조가 끝난 신청은 대조를 먼저 취소해 주세요.',409)
}

export async function disputeAction(b:Body,user:string|null,admin:boolean){
 if(b.action!=='answerDispute'&&!admin)return fail('운영자 전용입니다.',403)
 if(typeof b.id!=='string'||!/^[A-F0-9]{12}$/.test(b.id)||!Number.isSafeInteger(b.version))return fail('신고 번호와 처리 상태를 확인하세요.')
 const c=await q('SELECT * FROM disputes WHERE id=?',b.id).first<Internal>()
 if(!c||(!admin&&user!==c.student&&user!==c.donor))return fail('처리 권한이 없습니다.',403)
 if(b.version!==c.version)return fail(stale,409)
 const now=Date.now()
 if(b.action==='reopenDispute')return reopen(b,c,now)
 if(c.closed)return fail(stale,409)
 if(b.action==='releaseUnopenedDispute'){
  if(b.confirm!==true||b.unopenedOnly!==true)return fail('계좌 미열람과 별도 입금 제보가 없는지 확인해 주세요.')
  // Releasing only the held share preserves other donors and account consent.
  // The regular rematch notice job reads this closed record by parent.
  const [result]=await env.DB!.batch([
   q(`UPDATE disputes SET state='released',closed=?,resolution=?,version=version+1
     WHERE id=? AND version=? AND ref=? AND parent=? AND student=? AND donor=? AND amount=? AND ${releasable}`,
     now,unopenedReason,c.id,c.version,c.ref,c.parent,c.student,c.donor,c.amount,now-unopenedDelay),
   q("DELETE FROM parts WHERE id=? AND state='hold' AND changes()=1",c.ref),
   notify(c,'resolved',now),
   parentUpdate(c.parent,now)
  ])
  return result.meta.changes?complete():fail('계좌 미열람이나 후원 대기 전환 조건을 확인할 수 없습니다. 최신 내역을 확인하세요.',409)
 }
 if(b.action==='restoreSentDispute'){
  const senderName=c.category==='duplicate'
  if(senderName){
   if(b.confirm!==true||b.senderNameOnly!==true||b.delayOnly===true)return fail('입금자명 변경 외에 다른 문제가 없는지 확인해 주세요.')
   if(!senderNameCandidate(c.detail))return fail('입금자명 변경만 문의한 신고인지 확인할 수 없습니다.',409)
  }else if(b.confirm!==true||b.delayOnly!==true||b.senderNameOnly===true)return fail('수령 확인 지연 외에 다른 문제가 없는지 확인해 주세요.')
  // Keep the original transfer clock and all answers. A restored share is
  // still fully allocated. Neither the parent's received amount nor any
  // consent, account or sibling share changes in this transition.
  const [result]=await env.DB!.batch([
   q(`UPDATE disputes SET state='restored',closed=?,resolution=?,version=version+1
     WHERE id=? AND version=? AND ref=? AND parent=? AND student=? AND donor=? AND amount=?
       AND category=? AND detail=? AND ${restorable}`,
     now,senderName?senderReason:restoredReason,c.id,c.version,c.ref,c.parent,c.student,c.donor,c.amount,c.category,c.detail),
   q("UPDATE parts SET state='sent',changed=?,rev=rev+1 WHERE id=? AND state='hold' AND changes()=1",now,c.ref),
   q("UPDATE requests SET changed=?,rev=rev+1 WHERE id=? AND state='ready' AND changes()=1",now,c.parent),
   notify(c,'resolved',now)
  ])
  return result.meta.changes?complete():fail('송금 기록이나 신고 상태가 달라 복원할 수 없습니다. 최신 내역을 확인하세요.',409)
 }
 if(b.action==='releaseDisputeOnce'){
  const approval=b.confirm===true&&await approvedOnce(c,now)
  if(!approval)return fail(stale,409)
  const expired=approval==='expired'
  // Preserve the unmodified answers, release the reservation, publish the
  // resolution and recompute the balance together, or change nothing.
  const [result]=await env.DB!.batch([
   q(expired?closeExpiredShare:closeException,now,releaseReason,c.id,c.ref,c.parent,c.amount,c.opened,c.reviewed,c.studentAt,
     c.student,c.donor,now-unansweredDelay,now),
   expired?q(markExpiredRelease,now,c.ref):q(keepCorrectionPath,c.id),
   q("DELETE FROM parts WHERE id=? AND state='hold' AND changes()=1",c.ref),
   notify(c,'resolved',now),
   parentUpdate(c.parent,now)
  ])
  return result.meta.changes?complete():fail(stale,409)
 }
 if(b.action==='startDispute'||b.action==='answerDispute'){
  const start=b.action==='startDispute'
  const role=user===c.student?'student':user===c.donor?'donor':null
  if(!start){
   if(!role)return fail('당사자만 답변할 수 있습니다.',403)
   if(b.confirm!==true||typeof b.answer!=='string'||!['none','paid','issue'].includes(b.answer))return fail('거래 상태를 선택하고 확인해 주세요.')
   if(c[role==='student'?'studentAnswer':'donorAnswer']===b.answer)return fail('이미 기록한 답변입니다.',409)
  }
  const change=start?
   q("UPDATE disputes SET state='review',reviewed=?,version=version+1 WHERE id=? AND version=? AND state='open'",now,c.id,c.version):
   q("UPDATE disputes SET "+role+"Answer=?,"+role+"At=?,version=version+1 WHERE id=? AND version=? AND state IN ('open','review')",b.answer,now,c.id,c.version)
  const [result]=await env.DB!.batch([change,notify(c,start?'reviewing':'answered',now,start?undefined:role!)])
  return result.meta.changes?complete():fail(stale,409)
 }

 const outcome=b.result,paid=outcome==='paid',direct=c.parent===c.ref,unconfirmed=outcome==='unconfirmed'
 if(b.confirm!==true||(!paid&&!unconfirmed&&outcome!=='released'&&outcome!=='cancelled'))return fail('허용된 처리 방법을 확인하세요.')
 if(!allowed(b.resolution))return fail(invalidText)
 const required=paid?'paid':'none'
 if(unconfirmed){
  if(b.contacted!==true||!canCloseUnconfirmed(c,now))return fail('검토 시작 후 24시간이 지나고, 양측에 확인을 요청했지만 답변이 누락된 경우만 미확인 종료할 수 있습니다.',409)
 }else if(c.state!=='review'||c.studentAnswer!==required||c.donorAnswer!==required){
  return fail('검토를 시작하고 양측이 같은 내용으로 확인한 뒤에만 종결할 수 있습니다.',409)
 }
 // Compare-and-set closes the exact case and locks its evidence before changing money.
 // If the operator already closed the unassigned balance and the last share
 // was never paid, require explicit cancellation instead of reviving that balance.
 const lastClosedShare="r.state='unconfirmed' AND r.received=0 AND NOT EXISTS(SELECT 1 FROM parts sibling WHERE sibling.parent=r.id AND sibling.id<>p.id)"
 // Releasing the last share of a manually closed shortfall can also cancel
 // the claim or finalize a partial receipt. Resolve late deposits first.
 const terminalGuard=outcome==='cancelled'?` AND (${lastClosedShare}) AND NOT ${openLateSql('r.id')}`:
  outcome==='released'?` AND NOT (${lastClosedShare}) AND (r.state<>'unconfirmed' OR NOT ${openLateSql('r.id')})`:''
 const held=direct?
  "SELECT 1 FROM requests r WHERE r.id=disputes.ref AND r.student=disputes.student AND r.donor=disputes.donor AND r.amount=disputes.amount AND r.state='hold'":
  "SELECT 1 FROM parts p JOIN requests r ON r.id=p.parent WHERE p.id=disputes.ref AND p.parent=disputes.parent AND r.student=disputes.student AND p.donor=disputes.donor AND p.amount=disputes.amount AND r.state IN ('ready','unconfirmed') AND p.state='hold'"+terminalGuard
 const evidence=unconfirmed?
  "reviewed>0 AND reviewed<=? AND studentAnswer<>'issue' AND donorAnswer<>'issue' AND (studentAnswer='' OR donorAnswer='')":
  "studentAnswer=? AND donorAnswer=?"
 const finish=q(`UPDATE disputes SET state=?,closed=?,resolution=?,version=version+1
   WHERE id=? AND version=? AND state='review' AND closed=0 AND ${evidence} AND EXISTS(${held})`,
   outcome,now,String(b.resolution).trim(),c.id,c.version,...(unconfirmed?[now-unansweredDelay]:[required,required]))
 const movement=unconfirmed?
  q(`UPDATE ${direct?'requests':'parts'} SET state='unconfirmed',payment=NULL,sender=NULL,cheer=NULL,note=NULL,
      changed=?,rev=rev+1 WHERE id=? AND state='hold' AND changes()>0`,now,c.ref):
  direct?
  q(`UPDATE requests SET state=?,donor=?,payment=NULL,sender=NULL,email=NULL,note=NULL,
      cheer=CASE WHEN ?='done' THEN cheer ELSE NULL END,changed=?,rev=rev+1 WHERE id=? AND state='hold' AND changes()>0`,
    paid?'done':outcome==='cancelled'?'cancelled':'ready',paid?c.donor:null,paid?'done':'ready',now,c.ref):
  paid?q("UPDATE parts SET state='done',payment=NULL,sender=NULL,note=NULL,changed=?,rev=rev+1 WHERE id=? AND state='hold' AND changes()>0",now,c.ref):
    q("DELETE FROM parts WHERE id=? AND state='hold' AND changes()>0",c.ref)
 const notices=unconfirmed?[notify(c,'unconfirmed',now)]:changeNotices(paid?'receive':'resolve',{...c,id:c.ref},now)
 const batch=[finish,movement,...notices]
 if(!direct)batch.push(parentUpdate(c.parent,now),syncTimeout(c.ref,now))
 const [result]=await env.DB!.batch(batch)
 return result.meta.changes?complete():fail(stale,409)
}

export function parentUpdate(id:string,now:number){
 const paid="COALESCE((SELECT SUM(amount) FROM parts p WHERE p.parent=requests.id AND p.state='done'),0)"
 const reserved="COALESCE((SELECT SUM(amount) FROM parts p WHERE p.parent=requests.id AND p.state='unconfirmed'),0)"
 // A manually closed shortfall stays closed during late receipt corrections.
 return q(`UPDATE requests SET received=${paid},
   email=CASE WHEN state='ready' AND amount>${paid}+${reserved} THEN email ELSE NULL END,
   state=CASE
   WHEN amount=${paid} THEN 'done'
   WHEN amount=${paid}+${reserved} THEN 'unconfirmed'
   WHEN state='unconfirmed' AND EXISTS(SELECT 1 FROM parts WHERE parent=requests.id AND state IN ('unconfirmed','hold')) THEN 'unconfirmed'
   WHEN state='unconfirmed' AND ${paid}>0 THEN 'partial'
   WHEN state='unconfirmed' THEN 'cancelled'
   ELSE 'ready' END,changed=?,rev=rev+1 WHERE id=? AND state IN ('ready','unconfirmed') AND changes()>0`,now,id)
}

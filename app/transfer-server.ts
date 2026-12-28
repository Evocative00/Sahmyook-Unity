import {env} from 'cloudflare:workers'
import {validDisputeText,type State,type TransferTimeout} from './data'
import {parentUpdate} from './dispute-server'
import {eligibleClaim} from './eligibility-server'
import {DONATION_TRANSFER_TIMEOUT_SECONDS,TRANSFER_REVIEW_SECONDS} from './transfer-policy'
import {pausedSql,serverTime} from './transfer-sql'

const q=(s:string,...args:unknown[])=>env.DB!.prepare(s).bind(...args)
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const fail=(error:string,status=400)=>Response.json({error},{status,headers})
const complete=()=>Response.json({ok:true},{headers})
const stale='다른 화면에서 이미 처리했거나 상태가 바뀌었습니다. 최신 내역을 확인하세요.'
export const overdueText='송금 제한시간이 끝나 계좌를 볼 수 없어요. 아직 보내지 않았다면 송금하지 마세요. 후원 내역에서 송금 여부를 알려 주세요.'
export const lapsedText='이미 종료된 후원 연결이에요. 이전에 확인한 계좌로 송금하지 마세요.'

const due="state='authorized' AND transferExpiresAt<=?"
const batchSize=100

// Move only the overdue shares out of the payable state and erase their accounts.
// The amount stays allocated: a missing click never proves a missing transfer.
async function expire(ids:string[],now:number){
 const list=JSON.stringify(ids),chosen='id IN (SELECT value FROM json_each(?))'
 const rows='FROM parts p JOIN requests r ON r.id=p.parent WHERE p.'+chosen+" AND p.state='authorized' AND p.transferExpiresAt<=?"
 await env.DB!.batch([
  q(`INSERT OR IGNORE INTO transfer_timeouts(id,parent,student,donor,amount,openedAt,deadline,expiredAt)
   SELECT p.id,p.parent,r.student,p.donor,p.amount,p.accountOpenedAt,p.transferExpiresAt,? ${rows}`,now,list,now),
  q(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor)
   SELECT lower(hex(randomblob(16))),p.id,'overdue',p.amount,p.transferExpiresAt,r.student,p.donor ${rows}`,list,now),
  q(`UPDATE requests SET changed=?,rev=rev+1 WHERE id IN (SELECT parent FROM parts WHERE ${chosen} AND ${due})`,now,list,now),
  q(`UPDATE parts SET state='overdue',payment=NULL,changed=?,rev=rev+1 WHERE ${chosen} AND ${due}`,now,list,now)
 ])
}

// The one expiry service. Reads, disclosures, reports and matching call it before
// they look at a connection, and the cron covers donors who never come back.
export async function settleTransfers(rounds=1){
 let settled=false
 for(let i=0;i<rounds;i++){
  const now=Date.now()
  const {results}=await q(`SELECT id FROM parts WHERE ${due} ORDER BY transferExpiresAt LIMIT ?`,now,batchSize).all<{id:string}>()
  if(!results.length)break
  const ids=results.map(r=>r.id)
  let failed=0
  try{await expire(ids,now)}
  catch{
   // One bad row must not keep the others occupied.
   for(const id of ids)await expire([id],now).catch(()=>{failed++})
   if(failed)console.error('Transfer deadlines left unprocessed',failed)
  }
  settled=true
  if(failed||ids.length<batchSize)break
 }
 return settled
}

type Part={id:string;parent:string;amount:number;rev:number;state:State;student:string;donor:string|null;payment:string|null}
// The first successful disclosure stores its time and deadline once. Every later
// read, from any tab or device, returns the same deadline.
export async function openAccount(r:Part,user:string){
 const now=Date.now(),until=now+DONATION_TRANSFER_TIMEOUT_SECONDS*1000
 const own=`id=? AND rev=? AND state='authorized' AND donor=? AND payment=? AND NOT ${pausedSql('parts.parent')}
   AND EXISTS(SELECT 1 FROM requests r WHERE r.id=parts.parent AND r.state='ready' AND ${eligibleClaim('r')})`
 const args=[r.id,r.rev,user,r.payment]
 const [,,read]=await env.DB!.batch<{openedAt:number|null;until:number|null}>([
  q(`UPDATE parts SET accountOpenedAt=?,transferExpiresAt=?,payoutUntil=NULL WHERE ${own}
    AND accountOpenedAt=0 AND (payoutUntil IS NULL OR payoutUntil>${serverTime})`,now,until,...args,now),
  q(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor,studentRead)
   SELECT lower(hex(randomblob(16))),?,'opened',?,?,?,?,1 WHERE changes()>0`,r.id,r.amount,now,r.student,user),
  q(`SELECT accountOpenedAt openedAt,transferExpiresAt until FROM parts
   WHERE ${own} AND payoutUntil IS NULL AND (transferExpiresAt IS NULL OR transferExpiresAt>${serverTime})`,...args,now)
 ])
 const row=read.results[0]
 if(!row)return null
 const serverNow=Date.now()
 return {status:r.state,accountViewedAt:row.openedAt||undefined,transferExpiresAt:row.until??undefined,serverNow,
  remainingSeconds:row.until?Math.max(0,Math.ceil((row.until-serverNow)/1000)):undefined,canReportTransfer:true}
}
// Added to the conditional write for 'send'. Rows without a deadline are unaffected.
export const guardTransfer=` AND (transferExpiresAt IS NULL OR transferExpiresAt>${serverTime})`

export function timeoutsQuery(operator:boolean,user:string|null){
 const columns=`t.id,t.parent,t.amount,t.deadline,t.expiredAt,t.studentAnswer,t.studentAt,t.donorAnswer,t.donorAt,
  t.releasedAt,t.releasedBy,t.lateAt,t.lateRole,t.lateAnswer,t.lateClosedAt,t.lateResult`
 return operator?q(`SELECT ${columns},t.openedAt,t.note,t.lateNote,
   (SELECT COUNT(*) FROM parts p WHERE p.parent=t.parent AND t.releasedAt>0 AND p.created>=t.releasedAt AND p.id<>t.id) successors
   FROM transfer_timeouts t ORDER BY t.expiredAt DESC`):
  q(`SELECT ${columns},CASE WHEN t.student=? THEN 'student' ELSE 'donor' END mine
   FROM transfer_timeouts t WHERE t.student=? OR t.donor=? ORDER BY t.expiredAt DESC`,user,user,user)
}

// Keep the history in step when an existing flow settles the same connection.
export function syncTimeout(id:string,now:number){
 return q(`UPDATE transfer_timeouts SET
   studentAnswer=CASE WHEN EXISTS(SELECT 1 FROM parts p WHERE p.id=transfer_timeouts.id) THEN 'paid' ELSE studentAnswer END,
   studentAt=CASE WHEN EXISTS(SELECT 1 FROM parts p WHERE p.id=transfer_timeouts.id) THEN ? ELSE studentAt END,
   releasedAt=CASE WHEN EXISTS(SELECT 1 FROM parts p WHERE p.id=transfer_timeouts.id) THEN 0 ELSE ? END,
   releasedBy=CASE WHEN EXISTS(SELECT 1 FROM parts p WHERE p.id=transfer_timeouts.id) THEN '' ELSE 'dispute' END
  WHERE id=? AND releasedAt=0 AND NOT EXISTS(SELECT 1 FROM parts p WHERE p.id=transfer_timeouts.id AND p.state<>'done')`,now,now,id)
}

function notice(kind:string,r:Pick<Part,'id'|'amount'|'student'|'donor'>,now:number,by?:'student'|'donor'){
 return q(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor,studentRead,donorRead)
  SELECT lower(hex(randomblob(16))),?,?,?,?,?,?,?,? WHERE changes()>0`,
  r.id,kind,r.amount,now,r.student,r.donor,+(by==='student'),+(by==='donor'))
}
const live=`EXISTS(SELECT 1 FROM parts p WHERE p.id=transfer_timeouts.id AND p.rev=? AND p.state='overdue')
 AND NOT EXISTS(SELECT 1 FROM disputes d WHERE d.ref=transfer_timeouts.id AND d.closed=0)`

// The history row is the compare-and-set. A repeated or losing request changes
// nothing, so the same share can never return to the pool twice.
async function release(r:Part,now:number,by:'donor'|'operator',note=''){
 const claim=by==='donor'?
  q(`UPDATE transfer_timeouts SET donorAnswer='none',donorAt=?,releasedAt=?,releasedBy='donor'
   WHERE id=? AND releasedAt=0 AND donorAnswer='' AND studentAnswer<>'paid' AND ${live}`,now,now,r.id,r.rev):
  q(`UPDATE transfer_timeouts SET releasedAt=?,releasedBy='operator',note=?
   WHERE id=? AND releasedAt=0 AND donorAnswer='' AND (studentAnswer='none' OR expiredAt<=?) AND ${live}`,
   now,note,r.id,now-TRANSFER_REVIEW_SECONDS*1000,r.rev)
 const [result]=await env.DB!.batch([
  claim,
  q("DELETE FROM parts WHERE id=? AND state='overdue' AND changes()>0",r.id),
  notice('lapsed',r,now,by==='donor'?'donor':undefined),
  parentUpdate(r.parent,now)
 ])
 return result.meta.changes?complete():fail(stale,409)
}

async function donorSent(r:Part,now:number,denied:boolean){
 const history=q(`UPDATE transfer_timeouts SET donorAnswer='paid',donorAt=?
  WHERE id=? AND releasedAt=0 AND donorAnswer='' AND studentAnswer=? AND ${live}`,now,r.id,denied?'none':'',r.rev)
 const move=q("UPDATE parts SET state=?,reportedAt=?,changed=?,rev=rev+1 WHERE id=? AND state='overdue' AND changes()>0",
  denied?'hold':'sent',now,now,r.id)
 // Contradicting answers go to the existing two-sided review, already filled in.
 const [result]=await env.DB!.batch(denied?[
  history,move,
  q(`INSERT INTO disputes(id,ref,parent,amount,student,donor,role,category,detail,opened,studentAnswer,studentAt,donorAnswer,donorAt)
   SELECT upper(hex(randomblob(6))),id,parent,amount,student,donor,'donor','missing',
    '송금 제한시간이 끝난 뒤 후원자는 송금, 학생은 미입금으로 답했습니다.',?,'none',studentAt,'paid',?
   FROM transfer_timeouts WHERE id=? AND changes()>0`,now,now,r.id),
  notice('reported',r,now,'donor'),parentUpdate(r.parent,now)
 ]:[history,move,notice('sent',r,now,'donor'),parentUpdate(r.parent,now)])
 return result.meta.changes?complete():fail(stale,409)
}

type Late=TransferTimeout&{student:string;donor:string}
type Body=Record<string,unknown>
export const transferActions=['answerTransfer','releaseTransfer','reportLate','answerLate','closeLate']
const operatorActions=['releaseTransfer','closeLate']

export async function transferAction(b:Body,user:string|null,admin:boolean){
 const action=String(b.action),now=Date.now()
 if(operatorActions.includes(action)&&!admin)return fail('운영자 전용입니다.',403)
 if(typeof b.id!=='string'||!/^P[A-F0-9]{11}$/.test(b.id)||b.confirm!==true)return fail('연결 번호와 확인 내용을 다시 확인해 주세요.')
 if(operatorActions.includes(action)&&(typeof b.note!=='string'||!validDisputeText(b.note)))
  return fail('연락처, 계좌번호, 링크 없이 2~160자로 사유를 작성해 주세요.')
 const note=operatorActions.includes(action)?String(b.note).normalize('NFKC').trim():''
 const t=await q('SELECT * FROM transfer_timeouts WHERE id=?',b.id).first<Late>()
 const role=t&&user===t.student?'student':t&&user===t.donor?'donor':null
 if(!t||!admin&&!role)return fail('처리 권한이 없습니다.',403)

 if(action==='answerTransfer'||action==='releaseTransfer'){
  const r=await q('SELECT p.*,r.student FROM parts p JOIN requests r ON r.id=p.parent WHERE p.id=?',t.id).first<Part>()
  if(!r||r.rev!==b.rev||r.state!=='overdue'){
   // Repeating the answer that already settled this connection is harmless.
   if(role==='donor'&&action==='answerTransfer'&&t.donorAnswer&&t.donorAnswer===b.answer)return complete()
   return fail(stale,409)
  }
  if(action==='releaseTransfer'){
   if(b.contacted!==true)return fail('학생과 후원자에게 실제 송금 여부를 확인했는지 체크해 주세요.')
   const done=await release(r,now,'operator',note)
   return done.ok?done:fail('학생의 미입금 확인이나 추가 확인 시간이 필요합니다. 최신 답변을 확인하세요.',409)
  }
  if(role==='donor'&&b.answer==='none')return release(r,now,'donor')
  if(role==='donor'&&b.answer==='paid')return donorSent(r,now,t.studentAnswer==='none')
  if(role!=='student'||b.answer!=='none')return fail('송금 또는 입금 여부를 선택해 주세요.')
  if(t.studentAnswer==='none')return complete()
  const [result]=await env.DB!.batch([
   q(`UPDATE transfer_timeouts SET studentAnswer='none',studentAt=?
    WHERE id=? AND releasedAt=0 AND studentAnswer='' AND donorAnswer='' AND ${live}`,now,t.id,r.rev),
   notice('unreceived',r,now,'student')
  ])
  return result.meta.changes?complete():fail(stale,409)
 }

 if(action==='reportLate'){
  if(!role)return fail('당사자만 알릴 수 있습니다.',403)
  if(t.lateAt&&t.lateRole===role)return complete()
  // Record it and pause the claim. Never revive the old allocation here.
  const [result]=await env.DB!.batch([
   q(`UPDATE transfer_timeouts SET lateAt=?,lateRole=?,lateAnswer=?
    WHERE id=? AND releasedAt>0 AND lateAt=0`,now,role,role==='student'?'paid':'',t.id),
   notice('late',t,now,role)
  ])
  return result.meta.changes?complete():fail('이미 접수됐거나 아직 종료되지 않은 연결입니다. 최신 내역을 확인하세요.',409)
 }
 if(action==='answerLate'){
  if(role!=='student'||b.answer!=='none'&&b.answer!=='paid')return fail('입금 여부를 선택해 주세요.')
  if(b.lateAnswer!==t.lateAnswer)return fail(stale,409)
  const {meta}=await q(`UPDATE transfer_timeouts SET lateAnswer=?
   WHERE id=? AND lateAt>0 AND lateClosedAt=0 AND lateAnswer=?`,b.answer,t.id,t.lateAnswer).run()
  return meta.changes?complete():fail(stale,409)
 }
 if(action!=='closeLate'||b.result!=='received'&&b.result!=='closed')return fail('처리 방법을 확인하세요.')
 if(!t.lateAnswer||b.lateAnswer!==t.lateAnswer)return fail('학생의 최신 입금 답변을 확인한 뒤 처리하세요.',409)
 const received=b.result==='received'
 // Recheck both the student's answer and the available amount inside the write.
 // A paid share must be counted whenever it still fits. For a rematched or
 // closed claim the operator must instead verify and document the outcome.
 const fits=`EXISTS(SELECT 1 FROM requests r WHERE r.id=transfer_timeouts.parent AND r.state='ready'
   AND r.amount-COALESCE((SELECT SUM(p.amount) FROM parts p WHERE p.parent=r.id),0)>=transfer_timeouts.amount)`
 const countable=`(lateAnswer='paid' AND ${fits})`
 const close=q(`UPDATE transfer_timeouts SET lateClosedAt=?,lateResult=?,lateNote=?
  WHERE id=? AND lateAt>0 AND lateClosedAt=0 AND lateAnswer=? AND ${received?'':'NOT '}${countable}`,
  now,b.result,note,t.id,t.lateAnswer)
 const [result]=await env.DB!.batch(received?[
  close,
  q(`INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev,accountOpenedAt,transferExpiresAt,reportedAt)
   SELECT id,parent,donor,amount,'done',openedAt,?,1,openedAt,deadline,lateAt FROM transfer_timeouts WHERE id=? AND changes()>0`,now,t.id),
  notice('received',t,now),parentUpdate(t.parent,now)
 ]:[close,notice('lateClosed',t,now)])
 return result.meta.changes?complete():
  fail(received?'학생의 입금 확인이 필요하거나 이 금액이 이미 다른 후원자에게 배정됐습니다.':stale,409)
}

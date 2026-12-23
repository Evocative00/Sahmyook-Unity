import {env} from 'cloudflare:workers'
import {validDisputeText,disputeCategories,type Dispute,type RideNotice} from './data'
import {changeNotices} from './match-server'

const q=(s:string,...args:unknown[])=>args.length?env.DB!.prepare(s).bind(...args):env.DB!.prepare(s)
type Body=Record<string,unknown>
type Internal=Dispute&{student:string;donor:string}
type Connection={id:string;student:string;donor:string|null;parent?:string;amount:number}
const stale='다른 화면에서 처리했거나 답변이 바뀌었습니다. 최신 내역을 확인하세요.'
const fail=(error:string,status=400)=>Response.json({error},{status,headers:{'Cache-Control':'private, no-store'}})
const complete=()=>Response.json({ok:true},{headers:{'Cache-Control':'private, no-store'}})
const allowed=(v:unknown)=>typeof v==='string'&&validDisputeText(v)
const invalidText='연락처, 계좌번호, 링크 없이 2~160자로 작성해 주세요.'

export function disputeQuery(operator:boolean,user:string|null){
 const columns='id,ref,parent,amount,category,state,version,opened,reviewed,closed,studentAnswer,donorAnswer,studentAt,donorAt,resolution'
 const order=" ORDER BY CASE WHEN closed=0 THEN 0 ELSE 1 END,opened DESC,id"
 // Both parties see the financial outcome. Never select report text or private identities for participants.
 return operator?q("SELECT "+columns+",role,detail,(ref=parent) legacyDirect FROM disputes"+order):
   q("SELECT "+columns+",CASE WHEN student=? THEN 'student' ELSE 'donor' END mine FROM disputes WHERE student=? OR donor=?"+order,user,user,user)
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

export async function disputeAction(b:Body,user:string|null,admin:boolean){
 if(b.action!=='answerDispute'&&!admin)return fail('운영자 전용입니다.',403)
 if(typeof b.id!=='string'||!/^[A-F0-9]{12}$/.test(b.id)||!Number.isSafeInteger(b.version))return fail('신고 번호와 처리 상태를 확인하세요.')
 const c=await q('SELECT * FROM disputes WHERE id=?',b.id).first<Internal>()
 if(!c||(!admin&&user!==c.student&&user!==c.donor))return fail('처리 권한이 없습니다.',403)
 if(b.version!==c.version||c.closed)return fail(stale,409)
 const now=Date.now()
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

 const outcome=b.result,paid=outcome==='paid',direct=c.parent===c.ref
 if(b.confirm!==true||(!paid&&outcome!=='released'&&!(direct&&outcome==='cancelled')))return fail('허용된 처리 방법을 확인하세요.')
 if(!allowed(b.resolution))return fail(invalidText)
 const required=paid?'paid':'none'
 if(c.state!=='review'||c.studentAnswer!==required||c.donorAnswer!==required){
  return fail('검토를 시작하고 양측이 같은 내용으로 확인한 뒤에만 종결할 수 있습니다.',409)
 }
 // Compare-and-set closes the exact case and locks its evidence before changing money.
 const held=direct?
  "SELECT 1 FROM requests r WHERE r.id=disputes.ref AND r.student=disputes.student AND r.donor=disputes.donor AND r.amount=disputes.amount AND r.state='hold'":
  "SELECT 1 FROM parts p JOIN requests r ON r.id=p.parent WHERE p.id=disputes.ref AND p.parent=disputes.parent AND r.student=disputes.student AND p.donor=disputes.donor AND p.amount=disputes.amount AND r.state='ready' AND p.state='hold'"
 const finish=q(`UPDATE disputes SET state=?,closed=?,resolution=?,version=version+1
   WHERE id=? AND version=? AND state='review' AND studentAnswer=? AND donorAnswer=? AND EXISTS(${held})`,
   outcome,now,String(b.resolution).trim(),c.id,c.version,required,required)
 const movement=direct?
  q(`UPDATE requests SET state=?,donor=?,payment=NULL,sender=NULL,email=NULL,note=NULL,
      cheer=CASE WHEN ?='done' THEN cheer ELSE NULL END,changed=?,rev=rev+1 WHERE id=? AND state='hold' AND changes()>0`,
    paid?'done':outcome==='cancelled'?'cancelled':'ready',paid?c.donor:null,paid?'done':'ready',now,c.ref):
  paid?q("UPDATE parts SET state='done',payment=NULL,sender=NULL,note=NULL,changed=?,rev=rev+1 WHERE id=? AND state='hold' AND changes()>0",now,c.ref):
    q("DELETE FROM parts WHERE id=? AND state='hold' AND changes()>0",c.ref)
 const notices=changeNotices(paid?'receive':'resolve',{...c,id:c.ref},now)
 const batch=[finish,movement,...notices]
 if(!direct)batch.push(parentUpdate(c.parent,now))
 const [result]=await env.DB!.batch(batch)
 return result.meta.changes?complete():fail(stale,409)
}

export function parentUpdate(id:string,now:number){
 const paid="COALESCE((SELECT SUM(amount) FROM parts p WHERE p.parent=requests.id AND p.state='done'),0)"
 return q("UPDATE requests SET received="+paid+",state=CASE WHEN amount="+paid+" THEN 'done' ELSE 'ready' END,changed=?,rev=rev+1 WHERE id=? AND state='ready' AND changes()>0",now,id)
}

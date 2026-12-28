import {env} from 'cloudflare:workers'

// Only the authenticated practice route can choose these actors. Never take
// a real account ID, guest key, role override or session from a form.
const actions={
 student:['apply','accept','receive','release','cancel','answerTransfer'],
 donor:['match','reveal','send','release','answerTransfer'],
 admin:['start','reset','approve','reject','reconcile','closePartial','cancel','cleanup','release','releaseTransfer']
}
export type PracticeRole=keyof typeof actions
export const validRole=(role:string|null):role is PracticeRole=>!!role&&Object.hasOwn(actions,role)
const student='practice-student'
export function practiceIdentity(role:PracticeRole){
 return {user:role==='admin'?null:role==='student'?student:'guest:practice-donor',admin:role==='admin',legacyKey:false}
}
export function practiceReply(value:unknown,status=200){
 return Response.json(value,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
}
export async function practiceReady(){
 return !!await env.DB!.prepare('SELECT 1 FROM settings WHERE id=1').first()
}
async function start(){
 const db=env.DB!,now=Date.now()
 const date=new Date(now+9*3600000).toISOString().slice(0,10)
 // Repeated starts preserve the same round. A fresh rev after a reset
 // prevents stale applications from another tab entering the next round.
 await db.batch([
  db.prepare(`INSERT OR IGNORE INTO settings(id,name,date,place,cap,contact,accepting,funding,rev,notice,requireCode,stage)
    VALUES(1,'삼육동행 신청·후원 연습',?,'연습 행사장',30000,'운영자 전용',1,1,?,'연습 전용입니다. 실제 송금이나 개인정보 입력은 하지 마세요.',1,'event')`).bind(date,now),
  db.prepare("INSERT OR IGNORE INTO student_mail(student,address,code,account,school) VALUES(?,'practice','mail:practice','practice',1)").bind(student),
  db.prepare(`INSERT OR IGNORE INTO enrollments(id,student,numberKey,state,note,hint,updated,kind)
    VALUES('practice',?,'practice','approved','','suwings-auto',?,'student')`).bind(student,now)
 ])
}
async function reset(){
 // This private database has no real identities, owner sessions or R2.
 const db=env.DB!
 const tables=['transfer_timeouts','reconciliation_log','match_events','parts','proof_chunks','requests','enrollments','student_mail','settings']
 await db.batch(tables.map(table=>db.prepare('DELETE FROM '+table+' WHERE EXISTS(SELECT 1 FROM practice_instance WHERE id=1)')))
}
export async function practiceAction(role:PracticeRole,action:string,b:Record<string,unknown>){
 if(!actions[role].includes(action))return practiceReply({error:'이 역할로는 해당 작업을 할 수 없습니다.'},403)
 if(action==='start'||action==='reset'){
  if(action==='start')await start()
  else await reset()
  return practiceReply({ok:true})
 }
 if(!await practiceReady())return practiceReply({error:'연습을 먼저 시작해 주세요.'},409)
 if(action==='accept'&&(b.bank!=='가상은행'||b.holder!=='연습학생'||b.account!=='0000000000'))
  return practiceReply({error:'연습용 계좌만 사용할 수 있습니다.'},400)
 if(action==='apply'&&b.settlement)return practiceReply({error:'개인 교통비 신청만 연습할 수 있습니다.'},400)
}

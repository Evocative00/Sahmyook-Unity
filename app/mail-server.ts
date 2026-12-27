import {env} from 'cloudflare:workers'
import {noteSuccess} from './health-server'
import {matchLoginToken,matchMailReady} from './match-mail-server'
import type {MailState} from './data'
import {pilotAddresses} from './auth/deliver-mail'
import {mailCredential} from './auth/google-mail'
import {capacityState,saveCapacity,saveMailPause} from './auth/limits-server'
import {addressId,withMailDigests} from './auth/mail-digest'
export {addressId}

type Provider={apiKey:string;project:string}
type Config={secret:string;enabled:number;rev:number}
type Payload=Record<string,unknown>
const q=(s:string,...args:unknown[])=>env.DB!.prepare(s).bind(...args)
const saved=()=>q("SELECT secret,enabled,rev FROM mail_service WHERE id=1").first<Config>()
const response=(error='',status=400)=>Response.json(error?{error}:{ok:true},{status:error?status:200,headers:{'Cache-Control':'private, no-store'}})
const value=(a:unknown)=>typeof a==='string'?a.trim():''
const base=(a:Uint8Array)=>btoa(Array.from(a,n=>String.fromCharCode(n)).join(''))
const schoolMail=/^[a-z0-9][a-z0-9._-]{0,63}@syuin\.ac\.kr$/
const personalMail=/^[a-z0-9][a-z0-9._%+-]{0,63}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/
const keyReady=()=>!!env.MAIL_KEY&&/^[a-f0-9]{64}$/i.test(env.MAIL_KEY)

const host='https://identitytoolkit.googleapis.com/v1/'
const webKey=/^AIza[a-zA-Z0-9_-]{35}$/
const preset=()=>value(env.FIREBASE_WEB_KEY)
const projectId=/^[a-z0-9][a-z0-9-]{2,62}$/
async function resolveProject(apiKey:string,expected=''){
 const r=await fetch(host+'projects?key='+apiKey,{redirect:'manual',signal:AbortSignal.timeout(6500)})
 if(!r.ok)return ''
 const info=await r.json() as {projectId?:string;authorizedDomains?:string[]}
 const domains=(info.authorizedDomains||[]).filter(d=>/^[a-z0-9-]+\.firebaseapp\.com$/.test(d))
 const reported=value(info.projectId)
 // Some responses carry a numeric project number. The Firebase-hosted Auth
 // handler domain identifies the project in that case, independently of the Site.
 const named=reported&&!/^\d+$/.test(reported)?reported:''
 const project=named||expected||domains[0]?.split('.')[0]||''
 if(!projectId.test(project)||(expected&&project!==expected))return ''
 if((!named||domains.length)&&!domains.includes(project+'.firebaseapp.com'))return ''
 return project
}
let retryAt=0
async function config():Promise<Config>{
 const existing=await saved()
 // An explicitly closed or disconnected row always wins, including on redeploy.
 if(existing)return existing
 const empty={secret:'',enabled:0,rev:0},key=preset()
 if(!webKey.test(key)||!keyReady()||Date.now()<retryAt)return empty
 const project=await resolveProject(key,value(env.FIREBASE_PROJECT_ID)).catch(()=>'')
 if(!project){retryAt=Date.now()+30000;return empty}
 // A new independent deployment must stay closed until the owner opens registration.
 await q("INSERT OR IGNORE INTO mail_service(id,secret,enabled,rev) VALUES (1,?,?,1)",'firebase-v1:'+project+':'+key,env.FREE_PROOFS==='1'?0:1).run()
 return await saved()||empty
}
export async function mailOpen(){
 const cfg=await config()
 return !!(provider(cfg)&&cfg.enabled&&keyReady())
}
// Only this explicit public web configuration may be served. Never expose former mail credentials.
function provider(cfg:Config):Provider|null{
 const [prefix,project,apiKey,...more]=cfg.secret.split(':')
 return prefix==='firebase-v1'&&projectId.test(project)&&webKey.test(apiKey)&&!more.length?{apiKey,project}:null
}
// Read the registration switch and project from the same D1 snapshot.
export async function mailDeliveryConfig(){
 const row=await saved()
 if(!row||!keyReady())return null
 const connection=provider(row)
 return connection?{provider:connection,open:!!row.enabled,rev:row.rev}:null
}
// Only the public web configuration used for sign-in is sent to the action page.
export async function emailActionProject(){
 return (await mailDeliveryConfig())?.provider??null
}
export function pilotEnabled(project:string){
 return !env.SCHOOL_MAIL_MODE&&env.MAIL_PILOT_ENABLED==='1'&&!!project&&project===env.FIREBASE_PROJECT_ID&&
   !!env.FIREBASE_ACCESS_TOKEN&&!!env.RESEND_API_KEY&&pilotAddresses(env.MAIL_PILOT_RECIPIENTS).length>0
}
export function schoolCodes(project:string){
 return env.SCHOOL_MAIL_MODE==='school'&&project===env.FIREBASE_PROJECT_ID&&!!env.RESEND_API_KEY&&
   !!mailCredential(project,env.FIREBASE_MAIL_SERVICE)
}
export async function knownSchoolAccount(email:string){
 return !!await q('SELECT 1 FROM student_mail WHERE address=? AND school=1 AND account IS NOT NULL',await addressId(email)).first()
}
export async function mailState(user:string|null,admin:boolean):Promise<MailState>{
 const cfg=await config(),p=provider(cfg)
 const open=!!(p&&cfg.enabled&&keyReady())
 const school=user?await q('SELECT school FROM student_mail WHERE student=?',user).first<number>('school'):null
 const data:MailState={open,verified:school!==null}
 if(school!==null)data.school=!!school
 if(school&&matchMailReady())data.matchMail=true
 if(p&&keyReady())data.apiKey=p.apiKey
 if(p&&keyReady()&&pilotEnabled(p.project))data.pilot=env.MAIL_PILOT_FORMAT==='link'?'link':'code'
 if(p&&keyReady()&&schoolCodes(p.project))data.pilot='school'
 if(admin){
  const total=await q("SELECT COUNT(*) n FROM student_mail").first<number>('n')
  data.manager={connected:!!p,rev:cfg.rev,total:total||0,project:p?.project||'',legacy:!!cfg.secret&&!p,preset:!p&&webKey.test(preset())}
  if(data.pilot==='school')data.manager.capacity=await withMailDigests(capacityState)
 }
 return data
}

async function manage(b:Payload,cfg:Config){
 if(b.action==='mailCapacity'||b.action==='mailPause'){
  const p=provider(cfg)
  if(!p||!keyReady()||!schoolCodes(p.project))return response('학교 인증번호 설정을 먼저 확인하세요.',409)
  if(b.action==='mailPause'){
   const result=await saveMailPause(b)
   if(result==='invalid')return response('발송 중지 설정을 확인하세요.')
   if(result==='stale')return response('다른 창에서 설정이 변경됐어요. 새로고침하고 다시 확인해 주세요.',409)
   return response()
  }
  const result=await saveCapacity(b)
  if(result==='invalid')return response('발송 한도와 적용 기간을 확인하세요.')
  if(result==='stale')return response('발송 한도가 변경됐어요. 새로고침하고 다시 확인해 주세요.',409)
  return response()
 }
 if(b.rev!==cfg.rev)return response('설정이 바뀌었습니다. 새로고침하세요.',409)
 let secret=cfg.secret,enabled=0
 if(!keyReady()&&b.action!=='mailDisconnect')return response('메일 인증용 서버 키를 확인하세요.',503)
 const fromPreset=b.action==='mailToggle'&&b.open===true&&!provider(cfg)&&webKey.test(preset())
 if(b.action==='mailConnect'||fromPreset){
  const apiKey=fromPreset?preset():value(b.apiKey)
  if(!webKey.test(apiKey))return response('Firebase 웹 앱의 apiKey 값을 그대로 입력하세요.')
  try{
   const project=await resolveProject(apiKey,fromPreset?value(env.FIREBASE_PROJECT_ID):'')
   if(!project)return response('웹 API 키와 프로젝트의 Firebase Authentication 설정을 확인하세요.')
   secret='firebase-v1:'+project+':'+apiKey
   if(fromPreset)enabled=1
  }catch{return response('Firebase 프로젝트에 연결할 수 없습니다. 잠시 후 다시 시도하세요.',502)}
 }else if(b.action==='mailDisconnect')secret=''
 else if(b.action==='mailToggle'&&typeof b.open==='boolean'){
  if(!provider(cfg))return response('Firebase 웹 앱을 먼저 연결하세요.')
  enabled=+b.open
 }else return response('올바르지 않은 설정입니다.')
 const update=q("INSERT INTO mail_service(id,secret,enabled,rev) VALUES (1,?,?,1) ON CONFLICT(id) DO UPDATE SET secret=excluded.secret,enabled=excluded.enabled,rev=mail_service.rev+1 WHERE mail_service.rev=?",secret,enabled,cfg.rev)
 const [result]=await env.DB!.batch(secret===cfg.secret?[update]:[update,q('DELETE FROM student_sessions WHERE changes()>0')])
 return result.meta.changes?response():response('설정이 바뀌었습니다. 새로고침하세요.',409)
}

// Firebase checks the current account before any action, including a resend.
export async function passwordAccount(token:string,p:Provider,purpose:'login'|'verify'){
 if(token.length>8192||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return response('삼육동행 계정으로 로그인하고 인증 안내를 확인하세요.')
 let email:string,uid:string,school:boolean
 try{
  // Firebase validates the token. The current verified status comes exclusively from
  // the account lookup, even when the token predates the verification link click.
  const r=await fetch(host+'accounts:lookup?key='+p.apiKey,{
   method:'POST',redirect:'manual',signal:AbortSignal.timeout(9500),
   headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token})
  })
  if(!r.ok)return response('인증을 확인할 수 없습니다. 다시 로그인해 주세요.',401)
  const info=await r.json() as {users?:{localId:string;email?:string;emailVerified?:boolean;disabled?:boolean;tenantId?:string}[]}
  const u=info.users?.[0]
  const needsVerified=purpose==='login'
  if(!u?.localId||u.disabled||u.tenantId||(needsVerified?u.emailVerified!==true:!(u.emailVerified===false||u.emailVerified===undefined)))
   return response(needsVerified?'가입한 주소로 이메일 인증을 먼저 마쳐 주세요.':'인증 대기 중인 계정으로 다시 로그인하세요.',403)
  const claims=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')))
  if(claims.aud!==p.project||claims.iss!=='https://securetoken.google.com/'+p.project||claims.sub!==u.localId||claims.firebase?.sign_in_provider!=='password')
   return response('삼육동행에서 만든 이메일 계정으로 다시 로그인하세요.',403)
  email=value(u.email).toLowerCase()
  uid=u.localId
  const now=Math.floor(Date.now()/1000)
  if(value(claims.email).toLowerCase()!==email||!Number.isInteger(claims.exp)||claims.exp<=now||
    !Number.isInteger(claims.auth_time)||claims.auth_time>now+60||claims.auth_time<now-3600)
   return response('사용 중인 계정에 다시 로그인해 주세요.',401)
  school=schoolMail.test(email)
  if(!school&&(email.length>254||!personalMail.test(email))||email.includes('..')||email.includes('.@'))return response('사용할 수 없는 이메일 주소입니다. 다른 주소로 가입해 주세요.',403)
 }catch{return response('Firebase 인증을 확인할 수 없습니다. 잠시 후 다시 시도하세요.',502)}
 return {email,uid,school}
}
async function confirmMail(b:Payload,cfg:Config,p:Provider){
 if(b.consent!==true)return response('삼육동행 계정으로 로그인하고 인증 안내를 확인하세요.')
 const accountInfo=await passwordAccount(value(b.idToken),p,'login')
 if(accountInfo instanceof Response)return accountInfo
 const {email,uid,school}=accountInfo
 // Use the verified address to find a pre-upgrade student, then pin that row
 // to the Firebase project + UID. A new account never inherits a guest key.
 const [address,account]=await withMailDigests(()=>Promise.all([addressId(email),addressId('firebase:'+p.project+':'+uid)]))
 // A personal address signs in to its existing alumni account, or creates one only on request.
 if(!school&&b.kind!=='alumni'&&!await q('SELECT 1 FROM student_mail WHERE address=? AND account=?',address,account).first())
  return response('재학생은 삼육대 학교 이메일로 가입해 주세요. 개인 이메일은 동문 회원가입에서 사용할 수 있습니다.',403)
 const now=Date.now(),expiresAt=now+12*60*60*1000
 const session=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('')
 const digest=await sessionHash(session)
 const live="EXISTS(SELECT 1 FROM mail_service WHERE id=1 AND rev=?)"
 // D1 executes this batch transactionally. Concurrent devices converge on
 // the same student without moving records or rotating the other session.
 const results=await env.DB!.batch([
  q("DELETE FROM student_sessions WHERE expires<=?",now),
  q("UPDATE OR IGNORE student_mail SET account=?,school=? WHERE address=? AND account IS NULL AND "+live,account,+school,address,cfg.rev),
  q("INSERT OR IGNORE INTO student_mail(student,address,code,account,school) SELECT ?,?,?,?,? FROM mail_service WHERE id=1 AND enabled=1 AND rev=?",
   'student:'+crypto.randomUUID(),address,'mail:'+crypto.randomUUID().replace(/-/g,''),account,+school,cfg.rev),
  q("INSERT INTO student_sessions(digest,student,expires) SELECT ?,student,? FROM student_mail WHERE address=? AND account=? AND "+live,
   digest,expiresAt,address,account,cfg.rev)
 ])
 if(!results[3].meta.changes){
  if((await config()).rev!==cfg.rev)return response('인증 설정이 변경되었습니다. 새로고침하세요.',409)
  if(!cfg.enabled)return response('회원가입이 닫혀 있어 이전에 가입을 마친 회원만 로그인할 수 있습니다.',403)
  return response('기존에 인증한 계정 정보와 일치하지 않습니다. 운영자에게 문의해 주세요.',409)
 }
 if(results[2].meta.changes)noteSuccess('signup',now)
 const noticeToken=school?await matchLoginToken(session,email).catch(()=>undefined):undefined
 return Response.json({ok:true,session,expiresAt,noticeToken,masked:email.slice(0,1)+'***'+email.slice(email.indexOf('@'))},{headers:{'Cache-Control':'private, no-store'}})
}
// D1 serializes concurrent reservations. Expired rows are reclaimed on the next request.
export async function reserveMailSlot(scope:string,limit:number,lifetime:number,deadline?:number){
 const bucket=await addressId('pilot:'+scope),now=Date.now()
 const [,result]=await env.DB!.batch([
  q('DELETE FROM auth_mail_quota WHERE expires<=?',now),
  q('INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 WHERE hits<?',bucket,deadline??now+lifetime,limit)
 ])
 return result.meta.changes===1
}
// Team-wide backoff survives Worker restarts. Only public durations reach the browser.
export async function resendBackoff(seconds=0){
 const bucket=await addressId('resend-backoff'),now=Date.now()
 if(seconds>0)await q('INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET expires=max(expires,excluded.expires)',bucket,now+seconds*1000).run()
 const until=await q('SELECT expires FROM auth_mail_quota WHERE bucket=?',bucket).first<number>('expires')
 return Math.max(0,Math.ceil(((until||0)-now)/1000))
}
async function sessionHash(session:string){
 return base(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('student-session:'+session))))
}
export async function sessionUser(session:string){
 if(!/^[a-f0-9]{64}$/.test(session))return null
 return q("SELECT s.student FROM student_sessions s JOIN student_mail m ON m.student=s.student WHERE s.digest=? AND s.expires>? AND m.account IS NOT NULL",await sessionHash(session),Date.now()).first<string>('student')
}
export async function endSession(session:string){
 if(/^[a-f0-9]{64}$/.test(session))await q('DELETE FROM student_sessions WHERE digest=?',await sessionHash(session)).run()
 return response()
}
export async function mailAction(b:Payload,admin:boolean){
 const cfg=await config()
 if(b.action!=='mailConfirm')return admin?manage(b,cfg):response('운영자 전용입니다.',403)
 const p=provider(cfg)
 if(!p||!keyReady())return response('이메일 로그인을 사용할 수 없습니다. 운영자에게 문의해 주세요.',409)
 return confirmMail(b,cfg,p)
}

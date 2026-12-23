import {env} from 'cloudflare:workers'
import type {MailState} from './data'

type Provider={apiKey:string;project:string}
type Config={secret:string;enabled:number;rev:number}
type Payload=Record<string,unknown>
const q=(s:string,...args:unknown[])=>env.DB!.prepare(s).bind(...args)
const saved=()=>q("SELECT secret,enabled,rev FROM mail_service WHERE id=1").first<Config>()
const response=(error='',status=400)=>Response.json(error?{error}:{ok:true},{status:error?status:200,headers:{'Cache-Control':'private, no-store'}})
const value=(a:unknown)=>typeof a==='string'?a.trim():''
const base=(a:Uint8Array)=>btoa(Array.from(a,n=>String.fromCharCode(n)).join(''))
const keyReady=()=>!!env.MAIL_KEY&&/^[a-f0-9]{64}$/i.test(env.MAIL_KEY)
// Preserve the existing address mapping so a second device cannot re-register an address.
async function addressId(email:string){
 const enc=new TextEncoder()
 const seed=await crypto.subtle.importKey('raw',Uint8Array.from(env.MAIL_KEY!.match(/../g)!,v=>parseInt(v,16)),'HKDF',false,['deriveKey'])
 const key=await crypto.subtle.deriveKey({name:'HKDF',salt:enc.encode('samyook-mail-v1'),info:enc.encode('digest'),hash:'SHA-256'},seed,{name:'HMAC',hash:'SHA-256',length:256},false,['sign'])
 return base(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('address:'+email))))
}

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
 await q("INSERT OR IGNORE INTO mail_service(id,secret,enabled,rev) VALUES (1,?,1,1)",'firebase-v1:'+project+':'+key).run()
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
export async function mailState(user:string|null,admin:boolean):Promise<MailState>{
 const cfg=await config(),p=provider(cfg)
 const open=!!(p&&cfg.enabled&&keyReady())
 const verified=!!user&&!!await q('SELECT 1 FROM student_mail WHERE student=?',user).first()
 const data:MailState={open,verified}
 if(open&&p)data.apiKey=p.apiKey
 if(admin){
  const total=await q("SELECT COUNT(*) n FROM student_mail").first<number>('n')
  data.manager={connected:!!p,rev:cfg.rev,total:total||0,project:p?.project||'',legacy:!!cfg.secret&&!p,preset:!p&&webKey.test(preset())}
 }
 return data
}

async function manage(b:Payload,cfg:Config){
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
 const result=await q("INSERT INTO mail_service(id,secret,enabled,rev) VALUES (1,?,?,1) ON CONFLICT(id) DO UPDATE SET secret=excluded.secret,enabled=excluded.enabled,rev=mail_service.rev+1 WHERE mail_service.rev=?",secret,enabled,cfg.rev).run()
 return result.meta.changes?response():response('설정이 바뀌었습니다. 새로고침하세요.',409)
}

async function confirmMail(b:Payload,user:string,cfg:Config,p:Provider){
 const token=value(b.idToken)
 if(b.consent!==true||token.length>8192||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return response('삼육동행 계정으로 로그인하고 인증 안내를 확인하세요.')
 let email:string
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
  if(!u?.localId||u.disabled||u.tenantId||u.emailVerified!==true)return response('학교 메일함에서 인증 링크를 먼저 열어 주세요.',403)
  const claims=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')))
  if(claims.aud!==p.project||claims.iss!=='https://securetoken.google.com/'+p.project||claims.sub!==u.localId||claims.firebase?.sign_in_provider!=='password')
   return response('삼육동행에서 만든 이메일 계정으로 다시 로그인하세요.',403)
  email=value(u.email).toLowerCase()
  if(!/^[a-z0-9][a-z0-9._-]{0,63}@syuin\.ac\.kr$/.test(email)||email.includes('..')||email.includes('.@'))return response('삼육대 학교 이메일 계정만 사용할 수 있습니다.',403)
 }catch{return response('Firebase 인증을 확인할 수 없습니다. 잠시 후 다시 시도하세요.',502)}
 const address=await addressId(email)
 const result=await q("INSERT OR IGNORE INTO student_mail(student,address,code) SELECT ?,?,? FROM mail_service WHERE id=1 AND enabled=1 AND rev=?",
  user,address,'mail:'+crypto.randomUUID().replace(/-/g,''),cfg.rev).run()
 if(result.meta.changes)return response()
 if((await config()).rev!==cfg.rev)return response('인증 접수가 변경되었습니다. 새로고침하세요.',409)
 return response('이미 인증한 메일입니다. 기존 브라우저를 사용하거나 내역에서 개인 조회키를 복원하세요.',409)
}
export async function mailAction(b:Payload,user:string|null,admin:boolean){
 const cfg=await config()
 if(b.action!=='mailConfirm')return admin?manage(b,cfg):response('운영자 전용입니다.',403)
 if(!user)return response('개인 조회키를 확인하세요.',401)
 const p=provider(cfg)
 if(!cfg.enabled||!p||!keyReady())return response('현재 학교 메일 인증 기간이 아닙니다.',409)
 if(await q('SELECT 1 FROM student_mail WHERE student=?',user).first())return response('이미 인증을 마쳤습니다.',409)
 return confirmMail(b,user,cfg,p)
}

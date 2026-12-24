import {env} from 'cloudflare:workers'
import {emailActionProject,knownSchoolAccount,mailOpen,passwordAccount,pilotEnabled,resendBackoff,reserveMailSlot,schoolCodes} from '../mail-server'
import {deliverMail, pilotAddresses, schoolAddress} from './deliver-mail'
import {startNumber,consumeNumber,fulfillNumber} from './number-server'
import {publicSiteUrl} from '../site.mjs'

function reply(status=200,extra:{challengeId?:string;oobCode?:string;expiresAt?:number}={},retryAfter=60){
 const headers:Record<string,string>={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff'}
 if(status===429)headers['Retry-After']=String(retryAfter)
 return Response.json({ok:status===200,...extra},{status,headers})
}

async function body(request:Request){
 if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||
    !request.body||Number(request.headers.get('content-length'))>9000)return null
 const reader=request.body.getReader(),decoder=new TextDecoder()
 let raw='',size=0
 for(;;){
  const {value,done}=await reader.read()
  if(done)break
  size+=value.byteLength
  if(size>9000){await reader.cancel();return null}
  raw+=decoder.decode(value,{stream:true})
 }
 const data=JSON.parse(raw+decoder.decode())
 return data&&typeof data==='object'&&!Array.isArray(data)?data:null
}

export async function handlePilot(request:Request,confirm:boolean){
 const school=env.SCHOOL_MAIL_MODE==='school'
 if(!school&&(env.SCHOOL_MAIL_MODE||env.MAIL_PILOT_ENABLED!=='1'))return reply(404)
 const numbers=school||env.MAIL_PILOT_FORMAT!=='link'
 if(confirm&&!numbers)return reply(404)
 const url=new URL(request.url)
 const local=url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)
 if((!local&&url.origin!==new URL(publicSiteUrl).origin)||request.headers.get('origin')!==url.origin||
    (request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin'))return reply(403)
 const data=await body(request).catch(()=>null)
 const kind=data?.requestType
 if(kind!=='VERIFY_EMAIL'&&kind!=='PASSWORD_RESET')return reply(400)
 if(Object.keys(data).length!==(confirm?4:2))return reply(400)
 if(confirm&&(typeof data.challengeId!=='string'||!/^[a-f0-9-]{36}$/.test(data.challengeId)||
    typeof data.code!=='string'||!/^\d{6}$/.test(data.code)))return reply(400)
 try{
  const p=await emailActionProject()
  if(!p||!(school?schoolCodes(p.project):pilotEnabled(p.project)))return reply(503)
  const ip=request.headers.get('cf-connecting-ip')||'local'
  if(!await reserveMailSlot((confirm?'confirm:':'ip:')+ip,confirm?30:12,60_000))return reply(429)
  let email:string
  let uid=''
  if(kind==='VERIFY_EMAIL'){
   if(typeof data.idToken!=='string')return reply(400)
   if(!await mailOpen())return reply(403)
   const account=await passwordAccount(data.idToken,p,'verify')
   if(account instanceof Response)return reply(account.status)
   email=account.email
   uid=account.uid
  }else{
   if(typeof data.email!=='string')return reply(400)
   email=data.email.trim().toLowerCase()
  }
  if(!schoolAddress(email))return reply(400)
  const purpose={project:p.project,email,uid,kind}
  const allowed=school?kind==='VERIFY_EMAIL'||await knownSchoolAccount(email):pilotAddresses(env.MAIL_PILOT_RECIPIENTS).includes(email)
  if(confirm){
   if(!allowed||!await consumeNumber(purpose,data.challengeId,data.code))return reply(400)
   const result=await fulfillNumber(purpose,p.apiKey)
   return result?reply(200,result):reply(502)
  }
  // Apply the cooldown even to unknown addresses. Never reveal which accounts exist.
  if(!await reserveMailSlot(kind+':'+email,1,60_000))return reply(429)
  const challengeId=crypto.randomUUID()
  const day=86_400_000,now=Date.now(),untilMidnight=day-now%day,midnight=now+untilMidnight
  if(school){
   const paused=await resendBackoff()
   if(paused)return reply(429,{},paused)
  }
  if(!await reserveMailSlot('daily:'+email,6,day,school?midnight:undefined))return reply(429,{},school?Math.ceil(untilMidnight/1000):60)
  if(!allowed)return kind==='PASSWORD_RESET'?reply(200,school?{challengeId,expiresAt:Date.now()+300000}:numbers?{challengeId}:{}):reply(403)
  if(school){
   if(!await reserveMailSlot('burst',6,1000))return reply(429,{},2)
   if(!await reserveMailSlot('school-total',90,day,midnight)){
    return reply(429,{},await resendBackoff(Math.ceil(untilMidnight/1000)))
   }
  }else if(!await reserveMailSlot('total',30,day))return reply(429)
  if(numbers){
   const result=await startNumber(purpose,challengeId)
   if(!result)return reply(502)
   if('retryAfter' in result)return reply(429,{},school?await resendBackoff(result.retryAfter):60)
   return reply(200,school?{challengeId,expiresAt:result.expiresAt}:{challengeId})
  }
  const result=await deliverMail({kind,email,project:p.project,
    googleToken:env.FIREBASE_ACCESS_TOKEN!,resendKey:env.RESEND_API_KEY!})
  if(result==='accepted'||result==='absent')return reply()
  return reply(502)
 }catch{return reply(503)}
}

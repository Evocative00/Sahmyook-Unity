import {env} from 'cloudflare:workers'
import {mailDeliveryConfig,knownSchoolAccount,passwordAccount,pilotEnabled,resendBackoff,reserveMailSlot,schoolCodes} from '../mail-server'
import {withMailDigests} from './mail-digest'
import {deliverMail, pilotAddresses, schoolAddress} from './deliver-mail'
import {startNumber,consumeNumber,fulfillNumber} from './number-server'
import {mailTraffic,recordBlock,reserveSchoolMail,shieldReady} from './limits-server'
import {publicSiteUrl} from '../site.mjs'

function reply(status=200,extra:{challengeId?:string;oobCode?:string;expiresAt?:number;retryBurst?:boolean;queueMs?:number;siteKey?:string;paused?:boolean;guardUnavailable?:boolean}={},retryAfter=60){
 const headers:Record<string,string>={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff'}
 if(status===429)headers['Retry-After']=String(retryAfter)
 return Response.json({ok:status===200,...extra},{status,headers})
}

async function body(request:Request){
 if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||
    !request.body||Number(request.headers.get('content-length'))>11000)return null
 const reader=request.body.getReader(),decoder=new TextDecoder()
 let raw='',size=0
 for(;;){
  const {value,done}=await reader.read()
  if(done)break
  size+=value.byteLength
  if(size>11000){await reader.cancel();return null}
  raw+=decoder.decode(value,{stream:true})
 }
 const data=JSON.parse(raw+decoder.decode())
 return data&&typeof data==='object'&&!Array.isArray(data)?data:null
}

// Never transmit account data to the challenge provider. Verify the production
// hostname and action, and serialize successful redemptions across Worker instances.
async function human(token:string){
 if(!shieldReady())return false
 const res=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
  method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
  body:new URLSearchParams({secret:env.TURNSTILE_SECRET_KEY!,response:token})
 })
 if(!res.ok)throw Error('Siteverify unavailable')
 const result=await res.json() as {success?:boolean;hostname?:string;action?:string}
 if(result.success!==true||result.hostname!==new URL(publicSiteUrl).hostname||result.action!=='school_mail')return false
 return reserveMailSlot('proof:'+token,1,300_000)
}
async function denied(reason:Parameters<typeof recordBlock>[0],after=60,manual=false,queueMs?:number){
 await recordBlock(reason)
 return manual?reply(503,{paused:true}):reply(429,reason==='burst'?{retryBurst:true,queueMs}:{},after)
}
const challenge=()=>reply(428,{siteKey:env.TURNSTILE_SITE_KEY})

export function handlePilot(request:Request,confirm:boolean){
 return withMailDigests(()=>processPilot(request,confirm))
}

async function processPilot(request:Request,confirm:boolean){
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
 const hasProof=Object.hasOwn(data,'turnstileToken')
 if(hasProof&&(!school||confirm||typeof data.turnstileToken!=='string'||!data.turnstileToken.length||data.turnstileToken.length>2048))return reply(400)
 if(Object.keys(data).length!==(confirm?4:hasProof?3:2))return reply(400)
 if(confirm&&(typeof data.challengeId!=='string'||!/^[a-f0-9-]{36}$/.test(data.challengeId)||
    typeof data.code!=='string'||!/^\d{6}$/.test(data.code)))return reply(400)
 try{
  const config=await mailDeliveryConfig()
  const p=config?.provider
  if(!p||!(school?schoolCodes(p.project):pilotEnabled(p.project)))return reply(503)
  const ip=request.headers.get('cf-connecting-ip')||'local'
  if(school){
   const traffic=await mailTraffic(ip,confirm)
   if(traffic.limited)return await denied('rate')
   if(!confirm){
    if(traffic.paused)return await denied('pause',60,true)
    if(hasProof){
     if(!shieldReady())return reply(503,{guardUnavailable:true})
     const verified=await human(data.turnstileToken).catch(()=>null)
     if(verified===null)return reply(503,{guardUnavailable:true})
     if(!verified){
      await recordBlock('bot')
      return challenge()
     }
    }else if(traffic.shared)return challenge()
   }
  }else if(!await reserveMailSlot((confirm?'confirm:':'ip:')+ip,confirm?30:12,60_000))return reply(429)
  let email:string
  let uid=''
  if(kind==='VERIFY_EMAIL'){
   if(typeof data.idToken!=='string')return reply(400)
   if(!config.open)return reply(403)
   // A remote Turnstile check can outlast a settings change. Recheck the
   // snapshot before using the previously selected Firebase project.
   if(hasProof){
    const latest=await mailDeliveryConfig()
    if(!latest?.open||latest.rev!==config.rev)return reply(403)
   }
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
  const challengeId=crypto.randomUUID()
  if(school){
   const gate=await reserveSchoolMail(kind,email,allowed,hasProof)
   if(gate?.reason==='address')return kind==='VERIFY_EMAIL'?reply(422):reply(200,{challengeId,expiresAt:Date.now()+300000})
   if(gate?.reason==='proof')return challenge()
   if(gate?.reason==='pause')return await denied('pause',60,true)
   if(gate)return await denied(gate.reason==='provider'?'pause':gate.reason,gate.retryAfter,false,gate.reason==='burst'?gate.queueMs:undefined)
  }else{
   if(!await reserveMailSlot(kind+':'+email,1,60_000))return reply(429)
   if(!await reserveMailSlot('daily:'+email,6,86_400_000))return reply(429)
   if(allowed&&!await reserveMailSlot('total',30,86_400_000))return reply(429)
  }
  if(!allowed)return kind==='PASSWORD_RESET'?reply(200,school?{challengeId,expiresAt:Date.now()+300000}:numbers?{challengeId}:{}):reply(403)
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

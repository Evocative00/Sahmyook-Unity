import {env} from 'cloudflare:workers'
import {emailActionProject, mailOpen, passwordAccount, pilotEnabled, reserveMailSlot} from '../../mail-server'
import {deliverMail, pilotAddresses, schoolAddress} from '../../auth/deliver-mail'
import {publicSiteUrl} from '../../site.mjs'

export const dynamic='force-dynamic'

function reply(status=200){
 const headers:Record<string,string>={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff'}
 if(status===429)headers['Retry-After']='60'
 return Response.json({ok:status===200},{status,headers})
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
 return data&&typeof data==='object'&&!Array.isArray(data)&&Object.keys(data).length===2?data:null
}

export async function POST(request:Request){
 if(env.MAIL_PILOT_ENABLED!=='1')return reply(404)
 const url=new URL(request.url)
 const local=url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)
 if((!local&&url.origin!==new URL(publicSiteUrl).origin)||request.headers.get('origin')!==url.origin||
    (request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin'))return reply(403)
 const data=await body(request).catch(()=>null)
 const kind=data?.requestType
 if(kind!=='VERIFY_EMAIL'&&kind!=='PASSWORD_RESET')return reply(400)
 try{
  const p=await emailActionProject()
  if(!p||!pilotEnabled(p.project))return reply(503)
  const ip=request.headers.get('cf-connecting-ip')||'local'
  if(!await reserveMailSlot('ip:'+ip,12,60_000))return reply(429)
  let email:string
  if(kind==='VERIFY_EMAIL'){
   if(typeof data.idToken!=='string')return reply(400)
   if(!await mailOpen())return reply(403)
   const account=await passwordAccount(data.idToken,p,'verify')
   if(account instanceof Response)return reply(account.status)
   email=account.email
  }else{
   if(typeof data.email!=='string')return reply(400)
   email=data.email.trim().toLowerCase()
  }
  if(!schoolAddress(email))return reply(400)
  // Apply the cooldown even to unknown addresses. Never reveal which accounts exist.
  if(!await reserveMailSlot(kind+':'+email,1,60_000))return reply(429)
  if(!pilotAddresses(env.MAIL_PILOT_RECIPIENTS).includes(email))return reply(kind==='PASSWORD_RESET'?200:403)
  if(!await reserveMailSlot('daily:'+email,6,86_400_000)||
     !await reserveMailSlot('total',30,86_400_000))return reply(429)
  const result=await deliverMail({kind,email,project:p.project,
    googleToken:env.FIREBASE_ACCESS_TOKEN!,resendKey:env.RESEND_API_KEY!})
  if(result==='accepted'||result==='absent')return reply()
  return reply(502)
 }catch{return reply(503)}
}

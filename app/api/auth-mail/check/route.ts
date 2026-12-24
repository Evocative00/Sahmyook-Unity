import {env} from 'cloudflare:workers'
import {timingSafeEqual} from 'node:crypto'
import {mailCredential,googleMailToken} from '../../../auth/google-mail'
import {emailActionProject} from '../../../mail-server'
import {publicSiteUrl} from '../../../site.mjs'

export const dynamic='force-dynamic'

// A deployment check is possible only while delivery is OFF and an operator has
// installed a temporary, random challenge in the Worker secret. No user inputs
// are forwarded to Google. The response never includes provider bodies.
export async function POST(request:Request){
 const mode=env.SCHOOL_MAIL_MODE||''
 const supplied=request.headers.get('authorization')||''
 const reply=(stage:string,status=503)=>Response.json({stage},{status,headers:{'Cache-Control':'private, no-store'}})
 if(!/^check-[a-f0-9]{64}$/.test(mode)||!/^Bearer check-[a-f0-9]{64}$/.test(supplied)||
    new URL(request.url).origin!==new URL(publicSiteUrl).origin||
    !timingSafeEqual(Buffer.from(supplied),Buffer.from('Bearer '+mode)))return reply('off',404)
 let stage='configuration'
 try{
  const p=await emailActionProject()
  if(!p||p.project!==env.FIREBASE_PROJECT_ID||!env.RESEND_API_KEY)return reply(stage)
  const credential=mailCredential(p.project,env.FIREBASE_MAIL_SERVICE)
  if(!credential)return reply(stage)
  stage='authorization'
  const token=await googleMailToken(credential)
  stage='renewal'
  const renewed=await googleMailToken(credential,token)
  stage='permission'
  const check=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode',{
    method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
    headers:{Authorization:'Bearer '+renewed,'Content-Type':'application/json'},
    body:JSON.stringify({requestType:'PASSWORD_RESET',email:crypto.randomUUID()+'@example.invalid',
      targetProjectId:p.project,returnOobLink:true})})
  const data=await check.json() as {error?:{message?:string}}
  if(check.status===400&&['EMAIL_NOT_FOUND','USER_NOT_FOUND'].includes(data.error?.message||''))return reply('ready',200)
  return reply('permission-'+check.status)
 }catch{return reply(stage)}
}

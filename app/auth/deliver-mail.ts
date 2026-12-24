import {renderAccountMail} from './mail-template.ts'
import {publicSiteUrl} from '../site.mjs'

type Kind = 'VERIFY_EMAIL' | 'PASSWORD_RESET'
type Delivery = {
  kind: Kind
  email: string
  project: string
  googleToken: string
  resendKey: string
}
export const schoolAddress = (email: string) =>
  /^[a-z0-9][a-z0-9._-]{0,63}@syuin\.ac\.kr$/.test(email) && !email.includes('..') && !email.includes('.@')

export function pilotAddresses(list?: string) {
  const addresses = list?.split(',').map(v=>v.trim().toLowerCase()) || []
  return addresses.length <= 10 && addresses.every(schoolAddress) ? addresses : []
}

type GoogleResult = {oobCode?:string; oobLink?:string; email?:string; error?:{message?:string}}
async function post(url:string, key:string, body:unknown, send=false) {
  const headers:Record<string,string> = {'Content-Type':'application/json', Authorization:'Bearer '+key}
  if(send) headers['Idempotency-Key']='account-mail/'+crypto.randomUUID()
  return fetch(url, {method:'POST', headers, body:JSON.stringify(body), redirect:'manual',
    signal:AbortSignal.timeout(10000)})
}

// Google may return the link alone. Never redirect to it or forward its other parameters.
function readCode(data:GoogleResult, mode:string, project:string) {
  let code=data.oobCode
  if(data.oobLink){
    const u=new URL(data.oobLink)
    const hosted=u.origin==='https://'+project+'.firebaseapp.com' && u.pathname==='/__/auth/action'
    const own=u.origin+u.pathname===publicSiteUrl+'auth/email'
    const p=u.searchParams
    if(!(hosted||own)||u.username||u.password||u.hash||p.has('tenantId')||
       p.getAll('mode').length!==1||p.get('mode')!==mode||p.getAll('oobCode').length!==1||
       (code!==undefined&&code!==p.get('oobCode')))return ''
    code=p.get('oobCode')||''
  }
  return typeof code==='string'?code:''
}

export type MailResult = 'accepted'|'absent'|'firebase-error'|'resend-error'
// Server only. The caller checks the allowlist and reserves a quota slot before issuing a code.
// Do not log provider bodies, expose action links or retry a possibly accepted delivery.
export async function deliverMail({kind,email,project,googleToken,resendKey}:Delivery):Promise<MailResult>{
  if(!schoolAddress(email)||!project||!googleToken||!resendKey||
      !['VERIFY_EMAIL','PASSWORD_RESET'].includes(kind))return 'firebase-error'
  let message
  try{
    const response=await post('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode',
      googleToken,{requestType:kind,email,targetProjectId:project,returnOobLink:true})
    const data=await response.json() as GoogleResult
    if(!response.ok){
      const missing=['EMAIL_NOT_FOUND','USER_NOT_FOUND'].includes(data.error?.message||'')
      return kind==='PASSWORD_RESET'&&missing?'absent':'firebase-error'
    }
    if(data.email && data.email.toLowerCase()!==email)return 'firebase-error'
    const mode=kind==='VERIFY_EMAIL'?'verifyEmail':'resetPassword'
    const oobCode=readCode(data,mode,project)
    if(!oobCode)return 'firebase-error'
    const query=new URLSearchParams({mode,oobCode,lang:'ko'})
    message=renderAccountMail(kind,publicSiteUrl+'auth/email?'+query)
  }catch{return 'firebase-error'}
  try{
    const sent=await post('https://api.resend.com/emails',resendKey,{
      from:'삼육동행 <noreply@sudonghaeng.kr>',to:[email],...message
    },true)
    if(!sent.ok)return 'resend-error'
    const result=await sent.json() as {id?:string}
    return result.id?'accepted':'resend-error'
  }catch{return 'resend-error'}
}

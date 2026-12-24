import {renderAccountMail} from './mail-template.ts'
import {renderCodeMail} from './code-template.ts'
import {publicSiteUrl} from '../site.mjs'
import {schoolAddress} from './mail-choice.ts'
export {schoolAddress}

export type Kind = 'VERIFY_EMAIL' | 'PASSWORD_RESET'
type Delivery = {
  kind: Kind
  email: string
  project: string
  googleToken: string
  resendKey: string
}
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

export type MailResult = 'accepted'|'absent'|'firebase-error'|'resend-error'|{retryAfter:number}
// Server only. The caller checks the allowlist and reserves a quota slot before issuing a code.
// Do not log provider bodies, expose action links or retry a possibly accepted delivery.
export async function issueAction({kind,email,project,googleToken}:Omit<Delivery,'resendKey'>,refresh?:(stale:string)=>Promise<string>){
  if(!schoolAddress(email)||!project||!googleToken||
      !['VERIFY_EMAIL','PASSWORD_RESET'].includes(kind))return null
  try{
    const issue=(token:string)=>post('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode',
      token,{requestType:kind,email,targetProjectId:project,returnOobLink:true})
    let response=await issue(googleToken)
    if(response.status===401&&refresh)response=await issue(await refresh(googleToken))
    const data=await response.json() as GoogleResult
    if(!response.ok){
      const missing=['EMAIL_NOT_FOUND','USER_NOT_FOUND'].includes(data.error?.message||'')
      return kind==='PASSWORD_RESET'&&missing?{absent:true as const}:null
    }
    if(data.email && data.email.toLowerCase()!==email)return null
    const mode=kind==='VERIFY_EMAIL'?'verifyEmail':'resetPassword'
    const oobCode=readCode(data,mode,project)
    if(oobCode.length>1024||!/^[A-Za-z0-9_-]+={0,2}$/.test(oobCode))return null
    return {mode,oobCode,absent:false as const}
  }catch{return null}
}

type SendResult={messageId:string}|{retryAfter:number}|'resend-error'
async function sendMessage(email:string,resendKey:string,message:ReturnType<typeof renderAccountMail>):Promise<SendResult>{
  if(!schoolAddress(email)||!resendKey)return 'resend-error'
  try{
    const sent=await post('https://api.resend.com/emails',resendKey,{
      from:'삼육동행 <noreply@sudonghaeng.kr>',to:[email],...message
    },true)
    if(sent.status===429){
      const retry=Number(sent.headers.get('retry-after'))
      const name=await sent.json().then(body=>(body as {name?:string}).name).catch(()=>null)
      const day=86400-Math.floor(Date.now()/1000)%86400
      const fallback=name==='daily_quota_exceeded'?day:name==='monthly_quota_exceeded'?3600:60
      return {retryAfter:Math.min(86400,Number.isSafeInteger(retry)&&retry>0?retry:fallback)}
    }
    if(!sent.ok)return 'resend-error'
    const result=await sent.json() as {id?:string}
    return typeof result.id==='string'&&result.id?{messageId:result.id}:'resend-error'
  }catch{return 'resend-error'}
}

export async function deliverMail(request:Delivery):Promise<MailResult>{
  if(!request.resendKey)return 'resend-error'
  const action=await issueAction(request)
  if(!action)return 'firebase-error'
  if(action.absent)return 'absent'
  const query=new URLSearchParams({mode:action.mode,oobCode:action.oobCode,lang:'ko'})
  const result=await sendMessage(request.email,request.resendKey,renderAccountMail(request.kind,publicSiteUrl+'auth/email?'+query))
  return typeof result==='object'&&'messageId' in result?'accepted':result
}

// Rejection sampling keeps all six-digit strings equally likely, including leading zeroes.
export function randomCode(){
  const n=new Uint32Array(1)
  do{crypto.getRandomValues(n)}while(n[0]>=4_294_000_000)
  return String(n[0]%1_000_000).padStart(6,'0')
}

export function sendNumber(kind:Kind|'DELIVERY_TEST',email:string,resendKey:string,code:string){
  return sendMessage(email,resendKey,renderCodeMail(kind,code))
}

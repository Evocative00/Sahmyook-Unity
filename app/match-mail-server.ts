import {env,waitUntil} from 'cloudflare:workers'
import {lock,paymentReady,unlock} from './private-fields'
import {addressId,withMailDigests} from './auth/mail-digest'
import {schoolAddress} from './auth/mail-choice'
import {matchMailOpen,noteMatchMail,pauseMatchMail,reserveMatchMail} from './auth/limits-server'
import {recordMatchDelivery} from './auth/delivery-server'
import {eligibleClaim} from './eligibility-server'
import {publicSiteUrl} from './site.mjs'

const q=(sql:string,...args:unknown[])=>env.DB!.prepare(sql).bind(...args)
const prefix='match-v1:'
export const hasMatchMail=(value:string|null)=>!!value?.startsWith(prefix)
export const matchMailReady=()=>env.SCHOOL_MAIL_MODE==='school'&&!!env.RESEND_API_KEY&&paymentReady()&&/^[0-9a-f]{64}$/i.test(env.MAIL_KEY||'')
const loginPurpose=(session:string)=>'match-login:v1:'+session
const requestPurpose=(student:string,id:string)=>'match-request:v1:'+student+':'+id

// Carry the verified address only in the current tab, bound to this session.
// The application never has to store a Firebase token or look up arbitrary users.
export async function matchLoginToken(session:string,email:string){
 if(!matchMailReady()||!schoolAddress(email))return
 return lock(loginPurpose(session),email)
}

export async function prepareMatchMail(student:string,id:string,session:string,input:unknown){
 if(!matchMailReady()||!session||!input||typeof input!=='object'||Object.keys(input).length!==1)return null
 const {token,address}=input as {token?:unknown;address?:unknown}
 // Existing signed-in tabs can confirm their own exact address without re-login.
 const email:unknown=typeof token==='string'&&token.length<=320
   ?await unlock(loginPurpose(session),token).catch(()=>null)
   :typeof address==='string'&&address.length<=100?address.trim().toLowerCase():null
 if(typeof email!=='string'||!schoolAddress(email))return null
 const verified=await q('SELECT 1 FROM student_mail WHERE student=? AND school=1 AND account IS NOT NULL AND address=?',
  student,await addressId(email)).first()
 if(!verified)return null
 return prefix+await lock(requestPurpose(student,id),email)
}

function message(expiresAt:number|null){
 const deadline=expiresAt?new Date(expiresAt+9*3600000).toISOString():null
 const until=deadline&&deadline.slice(5,10).replace('-','월 ')+'일 '+deadline.slice(11,16)
 return {
  subject:'[삼육동행] 교통비 후원자가 연결됐어요',
  text:[
   '신청하신 교통비에 후원자가 연결됐어요.',
   until?'한국 시간 '+until+'까지 마이페이지에서 연결 내역을 확인하고 계좌 제공 여부를 선택해 주세요.':
    '이번 연결은 추가 동의가 필요 없어요. 마이페이지에서 진행 상황을 확인해 주세요.',
   publicSiteUrl+'#me','',
   until?'기한이 지나면 이번 연결이 해제됩니다. 이미 응답하셨다면 추가 조치는 필요 없어요.':
    '은행 앱에서 실제 입금을 확인한 뒤에만 수령을 확정해 주세요.',
   '메일로 계좌번호나 비밀번호를 보내지 마세요. 입력은 삼육동행 사이트에서만 해 주세요.',
   '학교 메일 알림은 마이페이지에서 신청별로 끌 수 있어요.'
  ].join('\n')
 }
}

// Only lower the notification budget. Provider limits are team-wide, and
// notifications must never pause authentication or spend its recovery slots.
async function providerLimit(res:Response,now:number){
 const month=Number(res.headers.get('x-resend-monthly-quota'))
 const day=Number(res.headers.get('x-resend-daily-quota'))
 if(month>=48000||day>=90)return pauseMatchMail(now+86400000-now%86400000)
 if(res.status===429||res.status===403){
  const seconds=Number(res.headers.get('retry-after'))
  const wait=Number.isSafeInteger(seconds)&&seconds>0?Math.min(seconds,86400):3600
  await pauseMatchMail(now+wait*1000)
 }
}

type Target={parent:string;student:string;email:string;address:string;expiresAt:number|null}
async function deliver(id:string){
 const entry=await q(`SELECT r.id AS parent,r.student,r.email,m.address,CASE WHEN p.state='offered' THEN p.expiresAt END AS expiresAt
  FROM parts p JOIN requests r ON r.id=p.parent JOIN student_mail m ON m.student=r.student
  WHERE p.id=?1 AND ${matchMailOpen} AND r.state='ready' AND r.email IS NOT NULL
  AND ${eligibleClaim('r')}`,id,Date.now()).first<Target>()
 if(!entry||!hasMatchMail(entry.email))return
 const email:unknown=await unlock(requestPurpose(entry.student,entry.parent),entry.email.slice(prefix.length)).catch(()=>null)
 if(typeof email!=='string'||!schoolAddress(email)||await addressId(email)!==entry.address){
  await noteMatchMail('skipped',Date.now())
  return
 }
 const now=await reserveMatchMail(id,email,entry.email)
 if(!now){await noteMatchMail('skipped',Date.now());return}
 let accepted=false
 try{
  const response=await fetch('https://api.resend.com/emails',{
   method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
   headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.RESEND_API_KEY,
    'Idempotency-Key':'match/'+id},
   body:JSON.stringify({from:'삼육동행 <noreply@sudonghaeng.kr>',to:[email],...message(entry.expiresAt)})
  })
  await providerLimit(response,now).catch(()=>{})
  if(!response.ok)return
  const result=await response.json() as {id?:string}
  if(!result.id||typeof result.id!=='string')return
  accepted=true
  await recordMatchDelivery(result.id,now,email)
 }finally{
  await noteMatchMail(accepted?'accepted':'failed',now)
 }
}

// The in-app event has already committed. No delivery error, including a
// timeout with unknown acceptance, may roll it back or retry the donation.
export function notifyMatch(id:string){
 if(!matchMailReady())return
 try{waitUntil(withMailDigests(()=>deliver(id)).catch(()=>{}))}catch{/* optional channel */}
}

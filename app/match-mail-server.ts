import {env,waitUntil} from 'cloudflare:workers'
import {lock,paymentReady,unlock} from './private-fields'
import {addressId,withMailDigests} from './auth/mail-digest'
import {schoolAddress} from './auth/mail-choice'
import {matchMailOpen,noteMatchMail,pauseMatchMail,receiptMailOpen,reserveMatchMail,type ReceiptStage} from './auth/limits-server'
import {sentAt} from './receipt-followup-sql'
import {recordMatchDelivery} from './auth/delivery-server'
import {eligibleClaim} from './eligibility-server'
import {publicSiteUrl} from './site.mjs'
import {registrationMailOpen,registrationMailSource,registrationQueue,registrationText} from './payout-inquiry-server'

const q=(sql:string,...args:unknown[])=>env.DB!.prepare(sql).bind(...args)
const prefix='match-v1:'
const receiptPrefix='match-v2:'
export const hasReceiptMail=(value:string|null)=>!!value?.startsWith(receiptPrefix)
export const hasMatchMail=(value:string|null)=>!!value?.startsWith(prefix)||hasReceiptMail(value)
export const matchMailReady=()=>env.SCHOOL_MAIL_MODE==='school'&&!!env.RESEND_API_KEY&&paymentReady()&&/^[0-9a-f]{64}$/i.test(env.MAIL_KEY||'')
const loginPurpose=(session:string)=>'match-login:v1:'+session
// Bind the additional opt-in to the sealed address, not just its prefix.
const requestPurpose=(student:string,id:string,receipts:boolean)=>
 (receipts?'match-request:v2:':'match-request:v1:')+student+':'+id

// Carry the verified address only in the current tab, bound to this session.
// The application never has to store a Firebase token or look up arbitrary users.
export async function matchLoginToken(session:string,email:string){
 if(!matchMailReady()||!schoolAddress(email))return
 return lock(loginPurpose(session),email)
}

export async function prepareMatchMail(student:string,id:string,session:string,input:unknown){
 if(!matchMailReady()||!session||!input||typeof input!=='object'||Array.isArray(input))return null
 const {token,address,receipts}=input as {token?:unknown;address?:unknown;receipts?:unknown}
 if(Object.keys(input).length!==(receipts===true?2:1)||('receipts' in input&&receipts!==true))return null
 // Existing signed-in tabs can confirm their own exact address without re-login.
 const email:unknown=typeof token==='string'&&token.length<=320
   ?await unlock(loginPurpose(session),token).catch(()=>null)
   :typeof address==='string'&&address.length<=100?address.trim().toLowerCase():null
 if(typeof email!=='string'||!schoolAddress(email))return null
 const verified=await q('SELECT 1 FROM student_mail WHERE student=? AND school=1 AND account IS NOT NULL AND address=?',
  student,await addressId(email)).first()
 if(!verified)return null
 return (receipts===true?receiptPrefix:prefix)+await lock(requestPurpose(student,id,receipts===true),email)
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

function reminderMessage(stage:ReceiptStage){
 return {
  subject:stage===24?'[삼육동행] 교통비 입금을 확인해 주세요 · 마지막 안내':'[삼육동행] 교통비 입금을 확인해 주세요',
  text:[
   '후원자가 송금을 알린 뒤 아직 수령을 확인하지 않은 내역이 있어요.',
   '은행 앱에서 실제 입금액을 확인하고 마이페이지에서 연결별로 수령을 확인해 주세요.',
   '입금이 없거나 금액이 다르면 수령을 확정하지 말고 문제를 신고해 주세요.',
   publicSiteUrl+'#me','',
   '송금 알림 후 48시간 동안 응답이 없으면 수령 미확인으로 마감해요. 마감 후에도 문제를 알릴 수 있어요.',
   '이미 확인하셨다면 추가 조치는 필요 없어요. 계좌번호나 비밀번호를 메일로 보내지 마세요.',
   '학교 메일 알림은 마이페이지에서 신청별로 끌 수 있어요.'
  ].join('\n')
 }
}

type Target={parent:string;student:string;email:string;address:string;expiresAt:number|null}
async function deliver(id:string){
 const entry=await q(`SELECT r.id AS parent,r.student,r.email,m.address,CASE WHEN p.state='offered' THEN p.expiresAt END AS expiresAt
  FROM parts p JOIN requests r ON r.id=p.parent JOIN student_mail m ON m.student=r.student
  WHERE p.id=?1 AND ${matchMailOpen} AND r.state='ready' AND r.email IS NOT NULL
  AND ${eligibleClaim('r')}`,id,Date.now()).first<Target>()
 if(!entry||!hasMatchMail(entry.email))return
 await send(id,entry)
}

const registrationMessage={
 subject:'[삼육동행] 후원 연결 종료 및 계좌 재등록 안내',
 text:['신청하신 교통비의 기존 후원 연결이 종료되어 남은 금액이 다시 후원 대기로 돌아갔어요.',
  registrationText, '마이페이지 바로가기  '+publicSiteUrl+'#me',
  '이미 등록하셨다면 다시 입력하지 않으셔도 돼요. 이 메일에 계좌번호나 비밀번호를 보내지 마세요.',
  '학교 메일 알림은 마이페이지에서 신청별로 끌 수 있어요.'].join('\n\n')
}
async function send(id:string,entry:Target,stage?:ReceiptStage|'registration'){
 const registration=stage==='registration'
 const receipts=hasReceiptMail(entry.email)
 if(typeof stage==='number'&&!receipts)return
 const sealed=entry.email.slice((receipts?receiptPrefix:prefix).length)
 const email:unknown=await unlock(requestPurpose(entry.student,entry.parent,receipts),sealed).catch(()=>null)
 if(typeof email!=='string'||!schoolAddress(email)||await addressId(email)!==entry.address){
  if(!stage)await noteMatchMail('skipped',Date.now())
  return
 }
 const now=await reserveMatchMail(id,email,entry.email,stage)
 if(!now){
  // The next tick may retry an unreserved reminder within its own stage.
  if(!stage)await noteMatchMail('skipped',Date.now())
  return
 }
 let accepted=false
 try{
  const response=await fetch('https://api.resend.com/emails',{
   method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
   headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.RESEND_API_KEY,
    'Idempotency-Key':registration?'registration/'+await addressId('registration-mail:'+id):
     stage?'receipt/'+stage+'/'+await addressId('receipt-mail:'+stage+':'+id):'match/'+id},
   body:JSON.stringify({from:'삼육동행 <noreply@sudonghaeng.kr>',to:[email],
    ...(registration?registrationMessage:stage?reminderMessage(stage):message(entry.expiresAt))})
  })
  await providerLimit(response,now).catch(()=>{})
  if(!response.ok)return
  const result=await response.json() as {id?:string}
  if(!result.id||typeof result.id!=='string')return
  accepted=true
  await recordMatchDelivery(result.id,now,email)
 }finally{
  // Keep only the short-lived dispatch result (1 accepted, 2 failed or unknown).
  // The separate recipient reservation prevents retries even if this write fails.
  if(registration)await q('UPDATE auth_mail_quota SET hits=? WHERE bucket=? AND hits=0',
   accepted?1:2,registrationQueue+id).run()
  await noteMatchMail(accepted?'accepted':'failed',now)
 }
}

export async function sendRegistrationNotices(now:number){
 if(!matchMailReady())return
 const {results}=await q(`SELECT e.id,r.id parent,r.student,r.email,m.address,NULL expiresAt
  FROM ${registrationMailSource} WHERE ${registrationMailOpen('?1')}
  ORDER BY job.expires,e.id LIMIT 4`,now).all<Target&{id:string}>()
 await withMailDigests(async()=>{
  for(const row of results)await send(row.id,row,'registration').catch(()=>{})
 })
}

// Only explicit opt-ins. Choose one due split per student and prioritize
// final reminders. The atomic quota write rechecks the exact opt-in and
// connection, so no reminder is authorized by this initial read alone.
export async function sendReceiptReminders(now:number){
 if(!matchMailReady())return
 const due=(stage:ReceiptStage)=>`SELECT p.id, r.id parent,r.student,r.email,m.address,NULL expiresAt,
   ${stage} stage,${sentAt('p')} sinceAt FROM parts p JOIN requests r ON r.id=p.parent
   JOIN student_mail m ON m.student=r.student WHERE ${receiptMailOpen(stage,'?1')}`
 const {results}=await q(`WITH due AS (${due(24)} UNION ALL ${due(2)}),
  ranked AS (SELECT *,ROW_NUMBER() OVER(PARTITION BY student ORDER BY sinceAt,id) seq FROM due)
  SELECT * FROM ranked WHERE seq=1 ORDER BY random() LIMIT 2`,now).all<Target&{id:string;stage:ReceiptStage}>()
 await withMailDigests(async()=>{
  for(const item of results)await send(item.id,item,item.stage).catch(()=>{})
 })
}

// The in-app event has already committed. No delivery error, including a
// timeout with unknown acceptance, may roll it back or retry the donation.
export function notifyMatch(id:string){
 if(!matchMailReady())return
 try{waitUntil(withMailDigests(()=>deliver(id)).catch(()=>{}))}catch{/* optional channel */}
}

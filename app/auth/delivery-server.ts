import {env} from 'cloudflare:workers'
import {addressId,withMailDigests} from './mail-digest'
import {failureLabel,outcome,stopResend} from './delivery-event'
import {schoolAddress} from './mail-choice'
import type {Kind,sendNumber} from './deliver-mail'
import type {MailDeliveryState} from '../data'

export const codeLifetime=5*60_000
const day=86_400_000
const q=(sql:string,...args:unknown[])=>env.DB!.prepare(sql).bind(...args)
const messageKey=(id:string)=>addressId('mail-delivery/message/'+id)
const challengeKey=(kind:Kind,id:string)=>addressId('mail-delivery/'+kind+'/'+id)
export const holdKey=(email:string)=>addressId('mail-delivery/hold/'+email)

// Only a signed event paired to one of our own sends may put an address on
// hold. Check both arrival orders atomically. Replays cannot extend the hold.
async function saveResult(write:D1PreparedStatement,message:string,email?:string,suppressed=false){
 if(!email||!schoolAddress(email))return write.run()
 const key=await holdKey(email)
 return env.DB!.batch([write,q(`INSERT INTO auth_mail_quota(bucket,hits,expires)
   SELECT ?,1,created+? FROM mail_deliveries
   WHERE message=? AND challenge IS NOT NULL AND created>? AND (? OR outcome IN (?,?,?))
   ON CONFLICT(bucket) DO UPDATE SET expires=MAX(expires,excluded.expires)`,
   key,day,message,Date.now()-day,+suppressed,...stopResend)])
}

// An event can reach us before the send request returns. Until the request
// matches it by provider ID, retain only an anonymous outcome, excluded from
// stats and status. Never associate a message by address or by time.
export async function recordDelivery(kind:Kind,id:string,created:number,result:Awaited<ReturnType<typeof sendNumber>>,email:string){
 const sent=typeof result==='object'&&'messageId' in result
 const [message,challenge]=await Promise.all([
  sent?messageKey(result.messageId):addressId('mail-delivery/rejected/'+id),challengeKey(kind,id)
 ])
 const state=sent?outcome.pending:typeof result==='object'?outcome.quota:outcome.request
 const write=q(`INSERT INTO mail_deliveries(message,challenge,created,outcome) VALUES(?,?,?,?)
  ON CONFLICT(message) DO UPDATE SET challenge=excluded.challenge,created=excluded.created
  WHERE mail_deliveries.challenge IS NULL`,message,challenge,created,state)
 await saveResult(write,message,sent?email:undefined)
}

// A non-digest marker keeps the same signed bounce protection in both
// arrival orders, without counting these sends as school verification codes.
export async function recordMatchDelivery(messageId:string,created:number,email:string){
 const message=await messageKey(messageId)
 const write=q(`INSERT INTO mail_deliveries(message,challenge,created,outcome) VALUES(?,'match',?,?)
  ON CONFLICT(message) DO UPDATE SET challenge=excluded.challenge,created=excluded.created
  WHERE mail_deliveries.challenge IS NULL`,message,created,outcome.pending)
 await saveResult(write,message,email)
}

export function acceptEvent(id:string,state:number,to:unknown){
 return withMailDigests(()=>recordEvent(id,state,to))
}
async function recordEvent(id:string,state:number,to:unknown){
 const message=await messageKey(id)
 const email=stopResend.includes(state)&&Array.isArray(to)&&to.length===1&&typeof to[0]==='string'
  ?to[0].trim().toLowerCase():undefined
 const write=q(`INSERT INTO mail_deliveries(message,challenge,created,outcome) VALUES(?,NULL,?,?)
  ON CONFLICT(message) DO UPDATE SET outcome=excluded.outcome
  WHERE mail_deliveries.outcome<>? AND (mail_deliveries.outcome<excluded.outcome OR excluded.outcome=?)`,
  message,Date.now(),state,outcome.unknownRecipient,outcome.unknownRecipient)
 // A later suppression can prevent retries without replacing a more
 // informative SMTP diagnosis (e.g. mailbox full) in the report.
 await saveResult(write,message,email,state===outcome.suppressed)
}

// A random live signup challenge is the only lookup capability. The query
// cannot match a real or simulated password reset, even with the correct ID.
export async function deliveryFailure(id:string){
 const state=await q(`SELECT d.outcome FROM mail_deliveries d WHERE d.challenge=? AND d.outcome>?
  AND EXISTS (SELECT 1 FROM mail_challenges WHERE id=? AND sent=1 AND created>?)`,
  await challengeKey('VERIFY_EMAIL',id),outcome.delivered,id,Date.now()-codeLifetime).first<number>('outcome')
 return {failed:state!==null,blocked:state!==null&&stopResend.includes(state)}
}

export async function deliveryStats():Promise<MailDeliveryState|null>{
 const now=Date.now()
 const start=now-(now+9*3_600_000)%day
 const last24h:MailDeliveryState['last24h']={delivered:0,bounced:0,reasons:[]}
 const stats:MailDeliveryState={pending:0,delivered:0,failed:0,reasons:[],configured:!!env.RESEND_WEBHOOK_SECRET,last24h}
 // Only confirmed delivery or bounce counts toward the local rate. A suppressed
 // retry never reached a mailbox and must not inflate or dilute this rate.
 const bounces=new Set<number>([outcome.bounce,outcome.temporary,outcome.policy,outcome.full,outcome.unknownRecipient,outcome.permanent])
 const {results}=await q(`SELECT outcome,COUNT(*) AS total,SUM(created>=?) AS today FROM mail_deliveries
  WHERE created>? AND created<=? AND challenge IS NOT NULL AND challenge<>'match' GROUP BY outcome`,start,now-day,now)
  .all<{outcome:number;total:number;today:number}>()
 for(const {outcome:state,total,today} of results){
  const label=failureLabel[state]||'기타 실패'
  if(state===outcome.delivered)last24h.delivered+=total
  else if(bounces.has(state)){
   last24h.bounced+=total
   last24h.reasons.push({label,count:total})
  }
  if(!today)continue
  if(state===outcome.pending)stats.pending+=today
  else if(state===outcome.delivered)stats.delivered+=today
  else{
   stats.failed+=today
   stats.reasons.push({label,count:today})
  }
 }
 return stats
}

export async function pruneDeliveryHistory(now:number){
 await q('DELETE FROM mail_deliveries WHERE created<=?',now-day).run()
}

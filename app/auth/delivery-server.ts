import {env} from 'cloudflare:workers'
import {addressId} from './mail-digest'
import {failureLabel,outcome} from './delivery-event'
import type {Kind,sendNumber} from './deliver-mail'
import type {MailDeliveryState} from '../data'

export const codeLifetime=5*60_000
const day=86_400_000
const q=(sql:string,...args:unknown[])=>env.DB!.prepare(sql).bind(...args)
const messageKey=(id:string)=>addressId('mail-delivery/message/'+id)
const challengeKey=(kind:Kind,id:string)=>addressId('mail-delivery/'+kind+'/'+id)

// An event can reach us before the send request returns. Until the request
// matches it by provider ID, retain only an anonymous outcome, excluded from
// stats and status. Never associate a message by address or by time.
export async function recordDelivery(kind:Kind,id:string,created:number,result:Awaited<ReturnType<typeof sendNumber>>){
 const sent=typeof result==='object'&&'messageId' in result
 const [message,challenge]=await Promise.all([
  sent?messageKey(result.messageId):addressId('mail-delivery/rejected/'+id),challengeKey(kind,id)
 ])
 const state=sent?outcome.pending:typeof result==='object'?outcome.quota:outcome.request
 await q(`INSERT INTO mail_deliveries(message,challenge,created,outcome) VALUES(?,?,?,?)
  ON CONFLICT(message) DO UPDATE SET challenge=excluded.challenge,created=excluded.created
  WHERE mail_deliveries.challenge IS NULL`,message,challenge,created,state).run()
}

export async function acceptEvent(id:string,state:number){
 await q(`INSERT INTO mail_deliveries(message,challenge,created,outcome) VALUES(?,NULL,?,?)
  ON CONFLICT(message) DO UPDATE SET outcome=excluded.outcome
  WHERE mail_deliveries.outcome<excluded.outcome`,await messageKey(id),Date.now(),state).run()
}

// A random live signup challenge is the only lookup capability. The query
// cannot match a real or simulated password reset, even with the correct ID.
export async function deliveryFailed(id:string){
 return !!await q(`SELECT 1 FROM mail_deliveries d WHERE d.challenge=? AND d.outcome>?
  AND EXISTS (SELECT 1 FROM mail_challenges WHERE id=? AND sent=1 AND created>?)`,
  await challengeKey('VERIFY_EMAIL',id),outcome.delivered,id,Date.now()-codeLifetime).first()
}

export async function deliveryStats():Promise<MailDeliveryState|null>{
 const now=Date.now()
 const start=now-(now+9*3_600_000)%day
 const stats:MailDeliveryState={pending:0,delivered:0,failed:0,reasons:[],configured:!!env.RESEND_WEBHOOK_SECRET}
 const {results}=await q(`SELECT outcome,COUNT(*) AS total FROM mail_deliveries
  WHERE created>=? AND challenge IS NOT NULL GROUP BY outcome`,start).all<{outcome:number;total:number}>()
 for(const {outcome:state,total} of results){
  if(state===outcome.pending)stats.pending+=total
  else if(state===outcome.delivered)stats.delivered+=total
  else{
   stats.failed+=total
   stats.reasons.push({label:failureLabel[state]||'기타 실패',count:total})
  }
 }
 return stats
}

export async function pruneDeliveryHistory(now:number){
 await q('DELETE FROM mail_deliveries WHERE created<=?',now-day).run()
}

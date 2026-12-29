import {env} from 'cloudflare:workers'
import type {MailCapacityState} from '../data'
import {addressId} from './mail-digest'
import {pausedSql} from '../transfer-sql'
import {normalSent,sentAt} from '../receipt-followup-sql'
import {eligibleClaim} from '../eligibility-server'
import {registrationMailOpen,registrationMailSource} from '../payout-inquiry-server'
import {deliveryStats,holdKey} from './delivery-server'
import type {Kind} from './deliver-mail'

const day=86_400_000, hour=3_600_000
const free=90
const temporary='school-limit-v1', manual='school-stop-v1', resets='school-resets-v1'
const nextReset=(now:number)=>now-now%day+day // 00:00 UTC = 09:00 KST
const q=(sql:string,...values:unknown[])=>env.DB!.prepare(sql).bind(...values)
const totalKey=()=>addressId('pilot:school-total')
const pauseKey=()=>addressId('resend-backoff')
type Reason=keyof MailCapacityState['blocked']
const hourOf=(now:number)=>now-now%hour
const stat=(now:number,kind:Reason|'sent')=>'stat:'+hourOf(now)+':'+kind
const recentSql=(time:'?'|'?7')=>"SELECT COALESCE(SUM(hits),0) AS recent FROM auth_mail_quota WHERE bucket GLOB 'last5:*' AND expires>"+time
export const shieldReady=()=>!!(env.TURNSTILE_SITE_KEY&&env.TURNSTILE_SECRET_KEY)

// The dashboard stores anonymous hourly totals only. Never log addresses, IPs or proof tokens.
export async function recordBlock(reason:Reason){
 const now=Date.now()
 await q(`INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES(?,1,?)
   ON CONFLICT(bucket) DO UPDATE SET hits=hits+1`,stat(now,reason),hourOf(now)+day).run()
}

export async function capacityState():Promise<MailCapacityState>{
 const now=Date.now()
 const [total,pause]=await Promise.all([totalKey(),pauseKey()])
 // The operator's delivery report can be unavailable independently of quota controls.
 const [[rows,window,waiting],delivery]=await Promise.all([
  env.DB!.batch<Record<string,unknown>>([
   q("SELECT bucket,hits,expires FROM auth_mail_quota WHERE (bucket IN (?,?,?,?,?) OR bucket GLOB 'stat:*' OR bucket GLOB 'match:stats:*' OR bucket='match:pause') AND expires>?",
     temporary,total,pause,manual,resets,now),q(recentSql('?'),now),
   q("SELECT COUNT(*) AS queued FROM auth_mail_quota WHERE bucket GLOB 'mail-wait:*' AND expires>?",now)
  ]),
  deliveryStats().catch(()=>null)
 ])
 const byName=new Map((rows.results as {bucket:string;hits:number;expires:number}[]).map(row=>[row.bucket,row]))
 const count=(key:string)=>byName.get(key)?.hits??0
 const used=count(total),limit=count(temporary)||free,pauseRevision=count(manual)
 const blocked={rate:0,bot:0,quota:0,pause:0,burst:0}
 const hours=Array.from({length:24},(_,i)=>{
  const start=hourOf(now)-(23-i)*hour
  let refused=0
  for(const key of Object.keys(blocked) as Reason[]){
   const n=count(stat(start,key));blocked[key]+=n;refused+=n
  }
  return {start,sent:count(stat(start,'sent')),blocked:refused}
 })
 return {
  used,limit,until:byName.get(temporary)?.expires??0,pausedUntil:byName.get(pause)?.expires??0,resetAt:nextReset(now),
  manualPaused:pauseRevision%2===1,pauseRevision,turnstile:shieldReady(),
  matchMail:{used:count('match:stats:used'),limit:count(temporary)?matchRaised:matchDefault,
   ...(count('match:stats:receipt')?{receiptUsed:count('match:stats:receipt')}:{}),
   accepted:count('match:stats:accepted'),failed:count('match:stats:failed'),skipped:count('match:stats:skipped'),
   paused:pauseRevision%2===1||byName.has(pause)||byName.has('match:pause')},
  signupUsed:Math.max(0,used-count(resets)),signupLimit:Math.floor(limit*9/10),
  recent:Number(window.results[0].recent),queued:Number(waiting.results[0].queued),hours,blocked,delivery
 }
}

// Offers have their own budget. Never take one of the six OTP slots per
// second or the daily recovery reserve. The operator pause applies to both.
const matchRaised=300,matchDefault=5
const receiptRaised=100,receiptDefault=2
export async function noteMatchMail(result:'accepted'|'failed'|'skipped',now:number){
 const until=nextReset(now)
 await q(`INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES(?,1,?)
  ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN expires=excluded.expires THEN hits+1 ELSE 1 END,
  expires=excluded.expires WHERE expires<=excluded.expires`,'match:stats:'+result,until).run()
}

export async function pauseMatchMail(until:number){
 await q(`INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES('match:pause',1,?)
   ON CONFLICT(bucket) DO UPDATE SET expires=MAX(expires,excluded.expires)`,until).run()
}

// The initial lookup and the quota reservation must agree, even after a burst wait.
// An ordinary offer accepted while mail is queued must not get a stale consent request.
export const matchMailOpen=`((p.state='offered' AND p.expiresAt>?2)
 OR (p.state='authorized' AND (p.payoutUntil>?2 OR (p.transferExpiresAt>?2 AND
  EXISTS(SELECT 1 FROM match_events m WHERE m.ref=p.id AND m.kind='matched' AND m.payoutConsentAt IS NOT NULL)))))`
// A single generic reminder covers the student's due splits. Keep a marker
// for the full duration of this stage, including across the UTC quota reset.
export type ReceiptStage=2|24
const receiptSlot=(stage:ReceiptStage)=>'match:receipt:'+stage+':'
const receiptWindow=(stage:ReceiptStage)=>(stage===2?22:24)*hour
export function receiptMailOpen(stage:ReceiptStage,clock:'?1'|'?2'){
 return `${normalSent('p','r')} AND ${sentAt('p')}<=${clock}-${stage*hour}
   AND ${sentAt('p')}>${clock}-${(stage===2?24:48)*hour}
   AND r.state='ready' AND r.email GLOB 'match-v2:*' AND ${eligibleClaim('r')}
   AND NOT ${pausedSql('r.id')}
   AND NOT EXISTS(SELECT 1 FROM auth_mail_quota WHERE bucket='${receiptSlot(stage)}'||m.address AND expires>${clock})`
}
export async function reserveMatchMail(part:string,email:string,cipher:string,stage?:ReceiptStage|'registration'){
 const registration=stage==='registration'
 const receipt=typeof stage==='number'?stage:undefined
 const address=stage?await addressId(email):null
 const [backoff,hold,once,recipient,cooldown]=await Promise.all([pauseKey(),holdKey(email),
  registration?addressId('match:registration-once:'+email):receipt?receiptSlot(receipt)+address:addressId('match:part:'+part),
  addressId('match:daily:'+email),addressId('match:cooldown:'+email)])
 const source=receipt?'JOIN student_mail m ON m.student=r.student AND m.address=?11':''
 const eligible=receipt?receiptMailOpen(receipt,'?2'):`${matchMailOpen} AND r.state='ready' AND NOT ${pausedSql('r.id')}`
 const target=registration?
  `SELECT 1 FROM ${registrationMailSource} WHERE e.id=?1 AND r.email=?3 AND m.address=?11 AND ${registrationMailOpen('?2')}`:
  `SELECT 1 FROM parts p JOIN requests r ON p.parent=r.id ${source} WHERE p.id=?1 AND r.email=?3 AND ${eligible}`
 const receiptGate=receipt?`WHEN (SELECT hits FROM auth_mail_quota WHERE bucket='match:stats:receipt')>=
   CASE WHEN EXISTS(SELECT 1 FROM auth_mail_quota WHERE bucket=?10) THEN ${receiptRaised} ELSE ${receiptDefault} END THEN -1`:''
 const until=stage?'?12':'?11'
 const receiptCount=receipt?",('match:stats:receipt',?12)":''
 // A short burst may wait in this Worker. No provider call has yet occurred.
 for(let attempt=0;attempt<5;attempt++){
  const now=Date.now()
  const gate=`WITH gate AS MATERIALIZED (SELECT CASE
    WHEN NOT EXISTS (${target}) THEN -1
    WHEN EXISTS(SELECT 1 FROM auth_mail_quota WHERE bucket IN (?4,?5,?6,?7,'match:pause')) THEN -1
    WHEN (SELECT hits%2 FROM auth_mail_quota WHERE bucket=?8)=1 THEN -1
    WHEN (SELECT hits FROM auth_mail_quota WHERE bucket=?9)>=8 THEN -1
    WHEN (SELECT hits FROM auth_mail_quota WHERE bucket='match:stats:used')>=
      CASE WHEN EXISTS(SELECT 1 FROM auth_mail_quota WHERE bucket=?10) THEN ${matchRaised} ELSE ${matchDefault} END THEN -1
    ${receiptGate}
    WHEN (SELECT hits FROM auth_mail_quota WHERE bucket='match:burst')>=2 THEN 1 ELSE 0 END AS status)`
  const args=[part,now,cipher,backoff,hold,once,cooldown,manual,recipient,temporary,...(stage?[address]:[])]
  const [,decision,reserved]=await env.DB!.batch<{status:number}>([
   q('DELETE FROM auth_mail_quota WHERE expires<=?',now),
   q(gate+' SELECT status FROM gate',...args),
   q(gate+`,slots(bucket,expires) AS (VALUES (?6,?2+${receipt?receiptWindow(receipt):day}),(?7,?2+60000),(?9,${until}),
     ('match:stats:used',${until}),('match:burst',?2+1000)${receiptCount})
     INSERT INTO auth_mail_quota(bucket,hits,expires) SELECT bucket,1,expires FROM slots,gate WHERE status=0
     ON CONFLICT(bucket) DO UPDATE SET hits=hits+1`,...args,nextReset(now))
  ])
  if(reserved.meta.changes===(receipt?6:5))return now
  if(stage||decision.results[0].status!==1||attempt===4)return null
  await new Promise(resolve=>setTimeout(resolve,1100))
 }
 return null
}

// Odd revisions stop new OTP issuance. A resume cannot override provider backoff or reset counters.
export async function saveMailPause({paused,previousRevision:rev}:Record<string,unknown>){
 if(typeof rev!=='number'||!Number.isSafeInteger(rev)||rev<0||paused!==(rev%2===0))return 'invalid'
 const result=rev===0
  ?await q('INSERT OR IGNORE INTO auth_mail_quota(bucket,hits,expires) VALUES(?,1,8640000000000000)',manual).run()
  :await q('UPDATE auth_mail_quota SET hits=hits+1 WHERE bucket=? AND hits=?',manual,rev).run()
 return result.meta.changes===1?'saved':'stale'
}

export async function saveCapacity(b:Record<string,unknown>){
 const {limit,days,previousLimit,previousUntil}=b
 if(typeof limit!=='number'||![free,500,1500,3000].includes(limit)||
    typeof days!=='number'||!(limit===free?[0]:[1,7,14,30]).includes(days)||
    typeof previousLimit!=='number'||typeof previousUntil!=='number'||
    !Number.isSafeInteger(previousLimit)||!Number.isSafeInteger(previousUntil))return 'invalid'
 const now=Date.now()
 const until=days?nextReset(now)+(days-1)*day:0
 // Compare both values, so a stale operator tab cannot undo a newer setting.
 const result=previousUntil===0&&previousLimit===free
   ?await q(`INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES(?,?,?)
     ON CONFLICT(bucket) DO UPDATE SET hits=excluded.hits,expires=excluded.expires WHERE expires<=?`,
     temporary,limit,until,now).run()
   :await q('UPDATE auth_mail_quota SET hits=?,expires=? WHERE bucket=? AND hits=? AND expires=? AND expires>?',
     limit,until,temporary,previousLimit,previousUntil,now).run()
 return result.meta.changes===1?'saved':'stale'
}

// Keep the previous IP allowance as a soft threshold. Verified senders on campus
// share a larger emergency ceiling. Confirmation still has a per-code guess cap.
export async function mailTraffic(ip:string,confirm:boolean){
 const now=Date.now(),key=await addressId('pilot:'+(confirm?'confirm:':'ip:')+ip)
 const cap=shieldReady()?(confirm?300:240):(confirm?30:12)
 const [,counter,control]=await env.DB!.batch<{hits:number}>([
  q('DELETE FROM auth_mail_quota WHERE expires<=?',now),
  q(`INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES(?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 WHERE hits<? RETURNING hits`,key,now+60_000,cap),
  q('SELECT hits FROM auth_mail_quota WHERE bucket=?',manual)
 ])
 return {limited:!counter.results.length,shared:Number(counter.results[0]?.hits)>12,
   paused:Number(control.results[0]?.hits)%2===1}
}

// Only a school signup that already passed Firebase lookup gets a retry time.
// No address, token, code or email is stored. An abandoned tab cannot send.
// The serialized tail spaces retries below the 6/s cap. Two tabs for the same
// address share one slot, and full queues fall back to the short client backoff.
async function scheduleRetry(cooldown:string){
 const now=Date.now(),key='mail-wait:'+cooldown
 const [,,slot]=await env.DB!.batch<{expires:number}>([
  q(`WITH next AS (SELECT MAX(?2,COALESCE((SELECT expires+210 FROM auth_mail_quota WHERE bucket='mail-wait-tail'),0)) AS at)
     INSERT OR IGNORE INTO auth_mail_quota(bucket,hits,expires)
     SELECT ?1,1,at FROM next WHERE at<=?3 AND NOT EXISTS(SELECT 1 FROM auth_mail_quota WHERE bucket=?4)`,
     key,now+2000,now+110_000,cooldown),
  q(`INSERT INTO auth_mail_quota(bucket,hits,expires)
     SELECT 'mail-wait-tail',1,expires FROM auth_mail_quota WHERE bucket=?
     ON CONFLICT(bucket) DO UPDATE SET expires=excluded.expires WHERE expires<excluded.expires`,key),
  q('SELECT expires FROM auth_mail_quota WHERE bucket=?',key)
 ])
 return slot.results.length?Math.max(2000,slot.results[0].expires-Date.now()):undefined
}

// Evaluate admission and reserve all slots in the same serialized D1 batch.
// -1 burst, -2 operator pause, -3 human verification, -4 provider cooldown,
// -5 signed permanent failure or suppression on a verified signup request.
// Pre-upgrade sends count towards signups until the next reset, preserving the reserve.
export async function reserveSchoolMail(kind:Kind,email:string,allowed:boolean,verified:boolean){
 const [pause,cooldown,recipient,burst,total,hold]=await Promise.all([
  pauseKey(),addressId('pilot:'+kind+':'+email),addressId('pilot:daily:'+email),
  addressId('pilot:burst'),totalKey(),holdKey(email)
 ])
 const now=Date.now(),midnight=nextReset(now)
 const reset=kind==='PASSWORD_RESET'
 const args=[pause,cooldown,recipient,total,temporary,burst,now,midnight,manual,resets,+reset,+(verified||!shieldReady()),hold]
 const decision=`WITH counters AS (SELECT
   COALESCE((SELECT hits FROM auth_mail_quota WHERE bucket=?4),0) AS used,
   COALESCE((SELECT hits FROM auth_mail_quota WHERE bucket=?5),${free}) AS ceiling,
   COALESCE((SELECT hits FROM auth_mail_quota WHERE bucket=?10),0) AS recovery,
   EXISTS(SELECT 1 FROM auth_mail_quota WHERE bucket=?13 AND expires>?7) AS held,
   COALESCE((SELECT hits FROM auth_mail_quota WHERE bucket=?3),0) AS attempts)
  SELECT held,CASE
   WHEN (SELECT hits%2 FROM auth_mail_quota WHERE bucket=?9)=1 THEN -2
   WHEN held AND ?11=0 THEN -5
   WHEN (SELECT expires FROM auth_mail_quota WHERE bucket=?1)>?7 THEN -4
   WHEN (SELECT hits FROM auth_mail_quota WHERE bucket=?2)>=1 THEN ?7+60000
   WHEN attempts>=6 OR used>=ceiling OR (?11=0 AND used-recovery>=ceiling*9/10) THEN ?8
   WHEN (SELECT hits FROM auth_mail_quota WHERE bucket=?6)>=6
     OR (?11=0 AND EXISTS(SELECT 1 FROM auth_mail_quota WHERE bucket='mail-wait:'||?2)) THEN -1
   WHEN ?12=0 AND (attempts>=2 OR (${recentSql('?7')})>=100) THEN -3
   ELSE 0 END AS waitUntil, (SELECT expires FROM auth_mail_quota WHERE bucket=?1) AS backoff FROM counters`
 const [,gate,reserved]=await env.DB!.batch([
  q('DELETE FROM auth_mail_quota WHERE expires<=?',now),
  q(decision,...args),
  q(`WITH gate AS MATERIALIZED (${decision}),
      slots(bucket,expires) AS (VALUES (?2,?7+60000),(?3,?8),(?6,?7+1000),(?4,?8),
       (?10,?8),(?15,?16),(?17,?7+300000))
    INSERT INTO auth_mail_quota(bucket,hits,expires)
    SELECT bucket,1,expires FROM slots,gate WHERE waitUntil=0
      AND ((?14 AND NOT held) OR bucket IN (?2,?3)) AND (?11 OR bucket<>?10)
    ON CONFLICT(bucket) DO UPDATE SET hits=hits+1`,...args,+allowed,
    stat(now,'sent'),hourOf(now)+day,'last5:'+Math.floor(now/1000))
 ])
 const {waitUntil,backoff,held}=gate.results[0] as {waitUntil:number;backoff:number;held:number}
 if(waitUntil===-5)return {reason:'address'} as const
 if(waitUntil===-2)return {reason:'pause'} as const
 if(waitUntil===-3)return {reason:'proof'} as const
 if(waitUntil===-1)return {reason:'burst',retryAfter:2,queueMs:reset?undefined:await scheduleRetry(cooldown).catch(()=>undefined)} as const
 if(waitUntil===-4)return {reason:'provider',retryAfter:Math.max(1,Math.ceil((backoff-now)/1000))} as const
 if(waitUntil>0)return {reason:waitUntil===midnight?'quota':'rate',retryAfter:Math.max(1,Math.ceil((waitUntil-now)/1000))} as const
 // Keep the same address limits and dummy response for held and unknown
 // password resets. Neither may use the provider or consume a send slot.
 if(reserved.meta.changes!==(allowed&&!held?6+Number(reset):2))throw Error('Incomplete mail reservation')
 if(held)return {reason:'address'} as const
 return null
}

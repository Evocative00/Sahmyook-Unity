import {env} from 'cloudflare:workers'
import type {MailCapacityState} from '../data'
import {addressId} from './mail-digest'
import type {Kind} from './deliver-mail'

const day=86_400_000
const free=90
const temporary='school-limit-v1'
const nextReset=(now:number)=>now-now%day+day // 00:00 UTC = 09:00 KST
const q=(sql:string,...values:unknown[])=>env.DB!.prepare(sql).bind(...values)
const totalKey=()=>addressId('pilot:school-total')
const pauseKey=()=>addressId('resend-backoff')

// One expiring quota row changes the ceiling, never the current usage or a provider pause.
// The active bucket names for counters and backoff stay compatible with existing deployments.
export async function capacityState():Promise<MailCapacityState>{
 const now=Date.now()
 const [total,pause]=await Promise.all([totalKey(),pauseKey()])
 const {results}=await q('SELECT bucket,hits,expires FROM auth_mail_quota WHERE bucket IN (?,?,?) AND expires>?',
  temporary,total,pause,now).all<{bucket:string;hits:number;expires:number}>()
 const setting=results.find(r=>r.bucket===temporary)
 return {
  used:results.find(r=>r.bucket===total)?.hits??0,limit:setting?.hits??free,
  until:setting?.expires??0,pausedUntil:results.find(r=>r.bucket===pause)?.expires??0,resetAt:nextReset(now)
 }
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

// Evaluate the same admission rule twice within one serialized D1 batch. A busy
// second must not burn an address's cooldown, its daily budget or a send slot.
// Unknown reset addresses share the checks but do not consume a real send.
export async function reserveSchoolMail(kind:Kind,email:string,allowed:boolean){
 const [pause,cooldown,recipient,burst,total]=await Promise.all([
  pauseKey(),addressId('pilot:'+kind+':'+email),addressId('pilot:daily:'+email),
  addressId('pilot:burst'),totalKey()
 ])
 const now=Date.now(),midnight=nextReset(now)
 const args=[pause,cooldown,recipient,total,temporary,burst,now,midnight]
 const decision=`SELECT CASE
   WHEN (SELECT expires FROM auth_mail_quota WHERE bucket=?1)>?7
     THEN (SELECT expires FROM auth_mail_quota WHERE bucket=?1)
   WHEN (SELECT hits FROM auth_mail_quota WHERE bucket=?2)>=1 THEN ?7+60000
   WHEN (SELECT hits FROM auth_mail_quota WHERE bucket=?3)>=6 THEN ?8
   WHEN (SELECT hits FROM auth_mail_quota WHERE bucket=?4)>=
        COALESCE((SELECT hits FROM auth_mail_quota WHERE bucket=?5),${free}) THEN ?8
   WHEN (SELECT hits FROM auth_mail_quota WHERE bucket=?6)>=6 THEN -1
   ELSE 0 END AS waitUntil`
 const [,gate,reserved]=await env.DB!.batch([
  q('DELETE FROM auth_mail_quota WHERE expires<=?',now),
  q(decision,...args),
  q(`WITH gate AS MATERIALIZED (${decision}),
      slots(bucket,expires) AS (VALUES (?2,?7+60000),(?3,?8),(?6,?7+1000),(?4,?8))
    INSERT INTO auth_mail_quota(bucket,hits,expires)
    SELECT bucket,1,expires FROM slots,gate WHERE waitUntil=0 AND (?9 OR bucket IN (?2,?3))
    ON CONFLICT(bucket) DO UPDATE SET hits=hits+1`,...args,+allowed)
 ])
 const {waitUntil}=gate.results[0] as {waitUntil:number}
 if(waitUntil===-1)return {retryAfter:2,retryBurst:true}
 if(waitUntil>0)return {retryAfter:Math.max(1,Math.ceil((waitUntil-now)/1000)),retryBurst:false}
 if(reserved.meta.changes!==(allowed?4:2))throw Error('Incomplete mail reservation')
 return null
}

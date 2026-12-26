import {env,waitUntil} from 'cloudflare:workers'
import {activity,bucketStart,healthIssues,hour,metricKey,period,type Health} from './health'
import {capacityState} from './auth/limits-server'
import {withMailDigests} from './auth/mail-digest'
import {publicSiteUrl} from './site.mjs'

const q=(statement:string,...params:unknown[])=>env.DB!.prepare(statement).bind(...params)
const day=24*hour
const mark=(name:string,now:number)=>q(`INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES(?,?,?)
 ON CONFLICT(bucket) DO UPDATE SET hits=excluded.hits,expires=excluded.expires`,'ops:last:'+name,now,now+day).run()

// A failed counter must never change the result of a login or a proof upload.
export function noteSuccess(kind:'signup'|'auto'|'manual',now:number){
 try{
  const start=bucketStart(now)
  waitUntil(q(`INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES(?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET hits=hits+1`,metricKey(start,kind),start+hour+period).run().catch(()=>{}))
 }catch{/* optional telemetry */}
}
export async function readHealth(now:number):Promise<Health>{
 const [rows,status]=await env.DB!.batch<Record<string,unknown>>([
  q("SELECT bucket,hits FROM auth_mail_quota WHERE (bucket GLOB 'ops:v1:*' OR bucket GLOB 'ops:last:*') AND expires>?",now),
  q('SELECT COUNT(DISTINCT student) AS signedIn, EXISTS(SELECT 1 FROM alerts WHERE id=2) AS enabled FROM student_sessions WHERE expires>?',now+12*hour-period)
 ])
 const totals=rows.results as {bucket:string;hits:number}[]
 const last=(name:string)=>totals.find(r=>r.bucket==='ops:last:'+name)?.hits||0
 return {chart:activity(totals,now),checked:last('timer'),lastMail:last('sent'),mailFailed:last('failed'),
  signedIn:Number(status.results[0].signedIn),mailEnabled:!!status.results[0].enabled,canNotify:!!env.RESEND_API_KEY&&!!env.PAYMENT_KEY}
}
export function noticeAddress(address:unknown):address is string{
 return typeof address==='string'&&address.length<=254&&!address.includes('..')&&
  /^[a-z\d_+-]+(?:\.[a-z\d_+-]+)*@(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,63}$/i.test(address)
}

// Only the owner can opt in. Cron uses the existing Resend binding and sends no
// member, receipt, path, log or exception data. Never retry an ambiguous delivery.
export async function checkIncidents(now:number,unlock:(aad:string,value:string)=>Promise<unknown>){
 const db=env.DB!
 const [,setting]=await db.batch<{hook:string}>([
  q("DELETE FROM auth_mail_quota WHERE bucket GLOB 'ops:*' AND expires<=?",now),
  q('SELECT hook FROM alerts WHERE id=?',2)
 ])
 const cipher=setting.results[0]?.hook
 if(!cipher){await mark('timer',now);return}
 const [health,mail]=await Promise.all([readHealth(now),withMailDigests(capacityState)])
 await mark('timer',now)
 const problems=healthIssues(health,mail,now)
 problems.delete('notice')
 if(!problems.size)return
 const address=await unlock('alerts:health',String(cipher)).catch(()=>null)
 if(!noticeAddress(address)||!env.RESEND_API_KEY){await mark('failed',now);return}
 // Reserve each category independently. A continuing bounce warning must
 // not suppress an unrelated resource-limit alert. Check opt-in again.
 const keys=[...problems.keys()]
 const holds=await db.batch(keys.map(k=>q(`INSERT INTO auth_mail_quota(bucket,hits,expires)
  SELECT ?,1,? WHERE EXISTS(SELECT 1 FROM alerts WHERE id=2 AND hook=?)
  ON CONFLICT(bucket) DO UPDATE SET expires=excluded.expires WHERE expires<=?`,
  'ops:notice:'+k,now+hour,cipher,now)))
 const lines=keys.filter((_,i)=>holds[i].meta.changes===1).map(k=>problems.get(k))
 if(!lines.length)return
 const sent=await fetch('https://api.resend.com/emails',{
  method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
  headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.RESEND_API_KEY,'Idempotency-Key':'ops/'+bucketStart(now)},
  body:JSON.stringify({from:'삼육동행 <noreply@sudonghaeng.kr>',to:[address],
   subject:'[삼육동행] 운영 상태를 확인해 주세요',
   text:[...lines,'',publicSiteUrl+'admin','같은 항목은 1시간에 한 번만 안내합니다. 운영 알림 설정에서 해제할 수 있습니다.'].join('\n')})
 }).then(r=>r.ok).catch(()=>false)
 await mark(sent?'sent':'failed',now)
}

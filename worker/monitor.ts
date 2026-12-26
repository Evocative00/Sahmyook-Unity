// Private Cloudflare Tail Worker. No fetch handler or public route.
// Never read headers, URLs, logs or exceptions. Store only bounded numeric totals.
import {bucketStart,hour,metricKey,period,type Metric} from '../app/health.ts'

type Sample={scriptName?:string|null;outcome:string;cpuTime:number;wallTime:number;
 event?:{request?:unknown;response?:{status?:number}}|null}
export function collect(events:Sample[],now:number){
 const totals=new Map<Metric,number>()
 const add=(k:Metric,n=1)=>totals.set(k,(totals.get(k)??0)+n)
 for(const e of events){
  if(e.scriptName!=='samyook-donghaeng')continue
  const limit=/^exceeded(cpu|memory)$/i.test(e.outcome)
  const failure=limit||/^(exception|internalError|scriptNotFound|overloaded)$/i.test(e.outcome)
  if(!e.event||!('request' in e.event)){
   if(failure){add('errors');if(limit)add('limits')}
   continue
  }
  add('requests')
  if(failure||(e.event.response?.status??0)>=500)add('errors')
  if(limit)add('limits')
  if(e.wallTime>=3000)add('slow')
  if(Number.isFinite(e.cpuTime)&&e.cpuTime>0)add('cpu',Math.round(e.cpuTime))
 }
 const start=bucketStart(now)
 return Array.from(totals,([k,hits])=>({bucket:metricKey(start,k),hits,expires:start+hour+period}))
}
export default {
 async tail(events:Sample[],env:{DB:D1Database}){
  const counters=collect(events,Date.now())
  if(!counters.length)return
  const update=env.DB.prepare(`INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES(?,?,?)
    ON CONFLICT(bucket) DO UPDATE SET hits=hits+excluded.hits`)
  await env.DB.batch(counters.map(({bucket,hits,expires})=>update.bind(bucket,hits,expires)))
 }
}

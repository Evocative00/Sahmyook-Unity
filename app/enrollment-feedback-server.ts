import {env} from 'cloudflare:workers'
import {failureLabels,type FailureReason,type FeedbackCount} from './enrollment-feedback'
import {reserveMailSlot} from './mail-server'

const day=86_400_000
const midnightAfter=(now:number)=>now-(now+9*3_600_000)%day+day
const prefix=(end:number)=>'feedback:'+end+':'
const key=(reason:FailureReason,report:boolean)=>(report?'report:':'failure:')+reason

export async function recordFeedback(user:string,reason:FailureReason,report:boolean,now:number){
 // Separate short-lived opaque throttles for automatic events and user reports.
 // They contain no failure reason, consume no mail slots and never use the IP.
 const end=midnightAfter(now)
 if(!await reserveMailSlot('feedback:'+end+':'+Number(report)+':'+user,report?2:6,600_000))return false
 // Only the fixed category, KST day, and aggregate count reach this row.
 await env.DB!.prepare(`INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES(?,1,?)
  ON CONFLICT(bucket) DO UPDATE SET hits=hits+1`).bind(prefix(end)+key(reason,report),end).run()
 return true
}

export async function feedbackToday(now:number):Promise<FeedbackCount[]>{
 const start=prefix(midnightAfter(now))
 const {results}=await env.DB!.prepare('SELECT bucket,hits FROM auth_mail_quota WHERE bucket GLOB ?')
  .bind(start+'*').all<{bucket:string;hits:number}>()
 const counts=new Map(results.map(row=>[row.bucket,row.hits]))
 return (Object.keys(failureLabels) as FailureReason[]).map(reason=>({
  reason,failures:counts.get(start+key(reason,false))??0,reports:counts.get(start+key(reason,true))??0
 }))
}

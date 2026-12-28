import {env} from 'cloudflare:workers'
import type {RecordView,RideNotice} from './data'
import {eligibleClaim} from './eligibility-server'
import {confirmationEligible,renewalRequired} from './payout-policy'
import {paymentReady} from './private-fields'
import {pausedSql} from './transfer-sql'

// An expired offer loses its parent when the part is deleted. Keep the
// application reference in the same transaction, without donor/account data.
const marker=`INSERT INTO match_events(id,ref,kind,amount,at,student,studentRead)
 SELECT lower(hex(randomblob(16))),r.id,'rematchReturned',r.amount,?,r.student,1
 FROM requests r WHERE r.state='ready'`
export function expiringRematches(predicate:string,now:number){
 return env.DB!.prepare(marker+` AND r.id IN (SELECT parent FROM parts WHERE ${predicate})`).bind(now,now)
}
export function returnedOffer(parent:string,now:number){
 return env.DB!.prepare(marker+' AND r.id=? AND changes()=1').bind(now,parent)
}

// Only count identifiable releases. Do not infer a parent from the amount
// or applicant alone. The existing payoutRenewal kind changes matching policy,
// so reminders use their own kind and never confer permission to share an account.
function candidates(personal:boolean){
 const scope=personal?' AND student=?':''
 return `WITH releases AS (
   SELECT parent,student,closed AS at FROM disputes WHERE state='released' AND closed>0${scope}
   UNION ALL SELECT parent,student,releasedAt FROM transfer_timeouts WHERE releasedAt>0 AND lateResult<>'received'${scope}
   UNION ALL SELECT ref,student,at FROM match_events WHERE kind IN ('rematchReturned','expired','released')${scope}
 ), latest AS (
   SELECT parent,student,MAX(at) AS returned FROM releases GROUP BY parent,student
 ), pending AS (
   SELECT r.id AS ref,r.student,x.returned,
    r.amount-COALESCE((SELECT SUM(p.amount) FROM parts p WHERE p.parent=r.id),0) AS remaining
   FROM latest x JOIN requests r ON r.id=x.parent AND r.student=x.student
   WHERE r.state='ready' AND EXISTS(SELECT 1 FROM settings WHERE id=1 AND funding=1)
     AND r.payout IS NULL AND (r.payoutUntil IS NULL OR r.heldAccount IS NOT NULL)
     AND (NOT ${confirmationEligible} OR ${renewalRequired})
     AND NOT ${pausedSql('r.id')} AND ${eligibleClaim('r')}
 )`
}
const lastNotice=`SELECT n.rowid FROM match_events n WHERE n.student=p.student AND n.ref=p.ref
 AND n.kind='rematchPayoutInvite' AND n.donor IS NULL AND n.at>=p.returned ORDER BY n.at DESC,n.rowid DESC LIMIT 1`

// The minute job also covers eligible releases from before deployment. A
// concurrent student refresh uses the same atomic, idempotent INSERT SELECT.
export async function queueRematchNotices(student?:string){
 if(!paymentReady())return
 const insert=env.DB!.prepare(candidates(!!student)+`
   INSERT INTO match_events(id,ref,kind,amount,at,student)
   SELECT lower(hex(randomblob(16))),p.ref,'rematchPayoutInvite',p.remaining,MAX(?,p.returned),p.student
   FROM pending p WHERE p.remaining>0 AND NOT EXISTS(${lastNotice})`)
 await insert.bind(...(student?[student,student,student]:[]),Date.now()).run()
}

type Reminder={ref:string;remaining:number;id:string|null;at:number;studentRead:number}
export async function withRematchNotices(student:string,mine:RecordView[],inbox:RideNotice[]){
 const actionable=mine.filter(r=>r.state==='ready'&&(r.remaining??0)>0&&(r.canRegisterPayout||r.confirmPayout))
 if(!actionable.length||!paymentReady())return inbox
 const query=env.DB!.prepare(candidates(true)+`
   SELECT p.ref,p.remaining,n.id,n.at,n.studentRead FROM pending p
   LEFT JOIN match_events n ON n.rowid=(${lastNotice}) WHERE p.remaining>0`).bind(student,student,student)
 let {results}=await query.all<Reminder>()
 if(results.some(row=>!row.id)){
  await queueRematchNotices(student)
  results=(await query.all<Reminder>()).results
 }
 const reminders:RideNotice[]=[]
 for(const row of results){
  const claim=actionable.find(r=>r.id===row.ref&&r.remaining===row.remaining)
  if(!claim||!row.id)continue
  claim.needsRematchPayout=true
  reminders.push({id:row.id,ref:row.ref,kind:'payoutInvite',role:'student',rematch:true,renewal:true,
    amount:row.remaining,at:row.at,read:!!row.studentRead})
 }
 if(!reminders.length)return inbox
 const others=inbox.filter(n=>n.kind!=='payoutInvite'||!reminders.some(r=>r.ref===n.ref))
 return [...reminders,...others].sort((a,b)=>b.at-a.at).slice(0,40)
}

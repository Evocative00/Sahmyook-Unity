import {env} from 'cloudflare:workers'
import type {RideNotice} from './data'
import {pausedSql} from './transfer-sql'
import {expiringRematches} from './rematch-notice-server'

const sql=(q:string,...values:unknown[])=>env.DB!.prepare(q).bind(...values)
const insert="INSERT INTO match_events(id,ref,kind,amount,at,student,donor) SELECT lower(hex(randomblob(16))),"
const sources=[
 {table:'parts p JOIN requests r ON p.parent=r.id',alias:'p'},
 {table:'requests r',alias:'r'}
]
const open=(t:string)=>t+".state='offered' AND "+t+".payment IS NULL"
const warned=(t:string)=>"EXISTS(SELECT 1 FROM match_events e WHERE e.kind='reminder' AND e.ref="+t+".id)"
// Re-evaluate the time inside the write, including after waiting on another writer.
export const guardDeadline=" AND (state<>'offered' OR (payment IS NULL AND expiresAt>MAX(?,ROUND((julianday('now')-2440587.5)*86400000))))"

// Deadlines are absolute. On the next request, release only the unpaid share and
// record its expiry in the same transaction. No scheduled worker is required.
export async function settleDeadlines(){
 const now=Date.now(),soon=now+300000
 const probe=sources.map(({table,alias:t})=>"SELECT 1 FROM "+table+" WHERE "+open(t)+" AND "+t+".expiresAt<=? AND ("+t+".expiresAt<=? OR NOT "+warned(t)+")")
 if(!await sql(probe.join(" UNION ALL ")+" LIMIT 1",soon,now,soon,now).first())return
 const overdue="state='offered' AND payment IS NULL AND expiresAt<=?"
 await env.DB!.batch([
  ...sources.map(({table,alias:t})=>sql(insert+t+".id,'expired',"+t+".amount,"+t+".expiresAt,r.student,"+t+".donor FROM "+table+" WHERE "+open(t)+" AND "+t+".expiresAt<=?",now)),
  sql("UPDATE requests SET changed=?,rev=rev+1 WHERE state='ready' AND id IN (SELECT parent FROM parts WHERE "+overdue+")",now,now),
  expiringRematches(overdue,now),
  sql("DELETE FROM parts WHERE "+overdue,now),
  sql("UPDATE requests SET state='ready',donor=NULL,sender=NULL,cheer=NULL,email=NULL,expiresAt=NULL,changed=?,rev=rev+1 WHERE "+overdue,now,now),
  ...sources.map(({table,alias:t})=>sql(insert+t+".id,'reminder',"+t+".amount,?,r.student,"+t+".donor FROM "+table+" WHERE "+open(t)+" AND "+t+".expiresAt>? AND "+t+".expiresAt<=? AND NOT "+warned(t),now,now,soon))
 ])
 return true
}

export function matchNotice(id:string,payoutConsentAt:number|null=null){
 return sql(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor,payoutConsentAt)
  SELECT lower(hex(randomblob(16))),p.id,'matched',p.amount,p.created,r.student,p.donor,?
  FROM parts p JOIN requests r ON r.id=p.parent WHERE p.id=? AND changes()>0`,payoutConsentAt,id)
}
const kinds:Record<string,RideNotice['kind']>={approve:'approved',reject:'rejected',accept:'accepted',send:'sent',receive:'received',report:'reported',release:'released',resolve:'resolved'}
export function changeNotices(action:string,r:{state:string;id:string;amount:number;student:string;donor:string|null},at:number){
 const kind=action==='cancel'&&r.state==='offered'?'released':kinds[action]
 // Must immediately follow the corresponding conditional mutation in the batch.
 return kind?[sql(insert+"?,?,?,?,?,? WHERE changes()>0",r.id,kind,r.amount,at,r.student,r.donor)]:[]
}
export async function inbox(user:string):Promise<RideNotice[]>{
 const {results}=await sql(`SELECT id,ref,kind,amount,at,
   CASE WHEN student=? THEN 'student' ELSE 'donor' END role,
   CASE WHEN student=? THEN studentRead ELSE donorRead END seen
   FROM match_events
   WHERE (student=? OR donor=?) AND payoutConsentAt IS NULL AND kind NOT IN ('confirmationEnabled','nextMatchPriority','matchPriorityUsed','rematchReturned','rematchPayoutInvite','receiptInquiry','donorReceiptNotice','donorTransferInquiry','studentDepositInquiry','payoutRegistrationInquiry')
    AND (kind<>'photoInvite' OR (donor IS NULL AND EXISTS(
     SELECT 1 FROM requests r WHERE r.id=match_events.ref AND r.student=match_events.student AND r.state='pending')))
    AND (kind<>'payoutInvite' OR (donor IS NULL AND EXISTS(
     SELECT 1 FROM requests r WHERE r.id=match_events.ref AND r.student=match_events.student
       AND r.state IN ('pending','ready') AND r.payoutUntil IS NULL
       AND NOT EXISTS(SELECT 1 FROM parts p WHERE p.parent=r.id))))
    AND (kind<>'payoutRenewal' OR (donor IS NULL AND EXISTS(
     SELECT 1 FROM requests r WHERE r.id=match_events.ref AND r.student=match_events.student
       AND r.state='ready' AND r.payout IS NULL AND r.heldAccount IS NULL AND r.payoutUntil IS NULL
       AND NOT ${pausedSql('r.id')}
       AND r.amount>COALESCE((SELECT SUM(p.amount) FROM parts p WHERE p.parent=r.id),0))))
    AND (kind NOT IN ('receiptNudge','receiptFinal') OR (
     (EXISTS(SELECT 1 FROM parts p WHERE p.id=match_events.ref AND p.state='sent')
      OR EXISTS(SELECT 1 FROM requests r WHERE r.id=match_events.ref AND r.state='sent'))
     AND (kind='receiptFinal' OR NOT EXISTS(SELECT 1 FROM match_events f WHERE f.ref=match_events.ref AND f.kind='receiptFinal'))))
    AND (kind<>'reminder'
     OR EXISTS(SELECT 1 FROM parts p WHERE p.id=ref AND p.state='offered')
     OR EXISTS(SELECT 1 FROM requests r WHERE r.id=ref AND r.state='offered'))
   ORDER BY at DESC,rowid DESC LIMIT 40`,user,user,user,user).all<Omit<RideNotice,'read'|'kind'>&{kind:RideNotice['kind']|'payoutRenewal';seen:number}>()
 // Reuse the existing registration link on tabs opened before this release.
 return results.map(({kind,seen,...item})=>kind==='payoutRenewal'
  ?{...item,kind:'payoutInvite' as const,renewal:true,read:!!seen}
  :{...item,kind,read:!!seen})
}
export async function markRead(user:string,ids:string[]){
 const list=ids.map(()=>'?').join(',')
 await env.DB!.batch(['student','donor'].map(role=>sql("UPDATE match_events SET "+role+"Read=1 WHERE "+role+"=? AND id IN ("+list+") AND "+role+"Read=0",user,...ids)))
}

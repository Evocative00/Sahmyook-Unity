import {env} from 'cloudflare:workers'
import {parentUpdate} from './dispute-server'
import {normalSent,sentAt} from './receipt-followup-sql'

const hour=3_600_000
const q=(sql:string,...values:unknown[])=>env.DB!.prepare(sql).bind(...values)
type Candidate={ref:string;parent:string;rev:number;kind:'receiptNudge'|'receiptFinal'|'receiptClosed'}

// Both the candidate scan and the guarded insert choose only the current
// stage. A missed run or a pre-existing transfer never causes a reminder burst.
function due(split:boolean,one=false){
 const item=split?'p':'r',part=split?'p':undefined,at=sentAt(part)
 return `SELECT ${item}.id ref,r.id parent,${item}.rev,${item}.amount,r.student,${item}.donor,${at} reported,
   CASE WHEN ${at}<=?1-${48*hour} THEN 'receiptClosed'
        WHEN ${at}<=?1-${24*hour} THEN 'receiptFinal' ELSE 'receiptNudge' END kind
   FROM ${split?'parts p JOIN requests r ON r.id=p.parent':'requests r'}
   WHERE ${one?item+'.id=?2 AND '+item+'.rev=?3 AND r.id=?4 AND ':''}
    ${split?"r.state='ready' AND ":''}${at}<=?1-${2*hour} AND ${normalSent(part)}`
}
const fresh=`NOT EXISTS(SELECT 1 FROM match_events e WHERE e.kind=c.kind AND e.ref=c.ref)`

function apply(c:Candidate,now:number){
 const split=c.ref!==c.parent
 const eventId=crypto.randomUUID().replaceAll('-','')
 // The write, not the earlier scan, decides if this is still the same
 // undisputed transfer. Serial D1 batch execution also guards concurrent runs.
 const notice=q(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor)
   SELECT ?5,c.ref,c.kind,c.amount,?1,c.student,CASE WHEN c.kind='receiptClosed' THEN c.donor END
   FROM (${due(split,true)}) c WHERE c.kind=?6 AND ${fresh}`,
   now,c.ref,c.rev,c.parent,eventId,c.kind)
 if(c.kind!=='receiptClosed')return [notice]

 // Retain the allocation and a reopenable record, without inventing either
 // party's answer or touching the confirmed amount. No bank account is kept.
 const audit=q(`INSERT INTO disputes(id,ref,parent,amount,student,donor,role,category,detail,opened,state,closed,resolution)
   SELECT upper(hex(randomblob(6))),ref,?,amount,student,donor,'auto','other',
    '후원자의 송금 알림 후 48시간이 지났고 수령 확인이나 진행 중인 신고가 없어 자동 마감했어요.',at,'unconfirmed',at,
    '자동 미확인 마감 · 실제 수령액과 재배정에서 제외했어요. 입금 문제가 있으면 재검토를 요청해 주세요.'
   FROM match_events WHERE id=? AND changes()>0`,c.parent,eventId)
 const close=q(`UPDATE ${split?'parts':'requests'} SET state='unconfirmed',changed=?,rev=rev+1,
   payment=NULL,heldAccount=NULL,payoutUntil=NULL,sender=NULL,cheer=NULL,note=NULL${split?'':',email=NULL,payout=NULL'}
   WHERE id=? AND state='sent' AND rev=? AND changes()>0`,now,c.ref,c.rev)
 const writes=[notice,audit,close]
 if(split)writes.push(parentUpdate(c.parent,now))
 return writes
}

export async function settleReceipts(now:number){
 // One bounded batch each minute, oldest transfers first. Never starve the
 // transfer deadline worker or make the inbox depend on the email provider.
 const {results}=await q(`SELECT c.ref,c.parent,c.rev,c.kind FROM (
   ${due(true)} UNION ALL ${due(false)}
  ) c WHERE ${fresh} ORDER BY c.reported,c.ref LIMIT 6`,now).all<Candidate>()
 if(!results.length)return false
 const rows=await env.DB!.batch(results.flatMap(c=>apply(c,now)))
 return rows.some(row=>row.meta.changes>0)
}

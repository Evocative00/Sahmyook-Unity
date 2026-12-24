import {env} from 'cloudflare:workers'
import {eligibleClaim} from './eligibility-server'
import type {FundingRange,FundingSummary} from './data'

// Unconfirmed shares stay assigned but are never public progress or receipts.
// Read confirmed amounts from the claim so archiving its shares preserves totals.
export async function fundingSummary(){
 const query=`WITH shares AS (
   SELECT parent,SUM(amount) assigned,
          SUM(CASE WHEN state IN ('offered','authorized','sent','hold') THEN amount ELSE 0 END) outstanding,
          MAX(CASE WHEN state='hold' THEN 1 ELSE 0 END) blocked
   FROM parts GROUP BY parent
 ), totals AS (
   SELECT
     CASE WHEN r.state='ready' AND COALESCE(s.blocked,0)=0 AND ${eligibleClaim('r')}
       THEN r.amount-COALESCE(s.assigned,0) ELSE 0 END waiting,
     CASE WHEN r.state IN ('offered','authorized','sent','hold') THEN r.amount
          WHEN r.state IN ('ready','unconfirmed') THEN COALESCE(s.outstanding,0) ELSE 0 END progress,
     CASE WHEN r.state='done' THEN r.amount ELSE r.received END done
   FROM requests r LEFT JOIN shares s ON s.parent=r.id
   WHERE r.state NOT IN ('pending','cancelled','rejected')
 ), amounts AS (
   SELECT phase, CASE phase WHEN 'waiting' THEN waiting WHEN 'progress' THEN progress ELSE done END amount
   FROM totals CROSS JOIN (SELECT 'waiting' phase UNION ALL SELECT 'progress' UNION ALL SELECT 'done')
 )
 SELECT phase,CASE WHEN amount<5000 THEN 'under5' WHEN amount<10000 THEN '5to10'
        WHEN amount<20000 THEN '10to20' ELSE 'over20' END AS band,
        COUNT(*) n,SUM(amount) total FROM amounts WHERE amount>0 GROUP BY phase,band`
 const {results}=await env.DB!.prepare(query).all<{phase:keyof FundingSummary;band:FundingRange['range'];n:number;total:number}>()
 const fundingBoard:FundingSummary={waiting:[],progress:[],done:[]}
 const stats={waiting:0,total:0,progress:0,done:0}
 for(const {phase,band,n,total} of results){
  fundingBoard[phase].push({range:band,count:n,amount:total})
  stats[phase]+=n
  if(phase==='done')stats.total+=total
 }
 return {stats,fundingBoard}
}

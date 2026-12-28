import {eligibleClaim} from './eligibility-server.ts'
import {confirmationEligible} from './payout-policy.ts'
import {openLateSql} from './transfer-sql.ts'
import type {FundingImpact,FundingRange,FundingSummary} from './data'

// This private aggregate shares the donor's existing version read. It covers
// pre-split transfers as well as parts, without returning recipient identifiers.
export const donorSummaryQuery=`
 SELECT (SELECT COUNT(*) FROM match_events WHERE donor=? AND kind='matched') AS version,
        COALESCE(SUM(amount),0) confirmed,COUNT(DISTINCT student) students
 FROM (
   SELECT r.student,p.amount FROM parts p JOIN requests r ON r.id=p.parent
     WHERE p.donor=? AND p.state='done'
   UNION ALL
   SELECT student,amount FROM requests WHERE donor=? AND state='done'
 )`

// The bands retain archived payouts. The current event counts only identifiable
// applicants, once across both directions. Student IDs never leave the query.
// Use the very same snapshot and eligibility rule for available amounts.
const query=`WITH shares AS (
   SELECT parent,SUM(amount) assigned,
          SUM(CASE WHEN state IN ('offered','authorized','overdue','sent','hold') THEN amount ELSE 0 END) outstanding,
          MAX(CASE WHEN state='hold' THEN 1 ELSE 0 END) blocked
   FROM parts GROUP BY parent
 ), totals AS MATERIALIZED (
   SELECT r.student,r.amount,
     r.payout IS NOT NULL AND r.heldAccount IS NULL AND
       r.payoutUntil>ROUND((julianday('now')-2440587.5)*86400000) AS instant,
     ${confirmationEligible} AS canConfirm,
     CASE WHEN r.state='ready' AND COALESCE(s.blocked,0)=0 AND NOT ${openLateSql('r.id')} AND ${eligibleClaim('r')}
       THEN r.amount-COALESCE(s.assigned,0) ELSE 0 END waiting,
     CASE WHEN r.state IN ('offered','authorized','sent','hold') THEN r.amount
          WHEN r.state IN ('ready','unconfirmed') THEN COALESCE(s.outstanding,0) ELSE 0 END progress,
     CASE WHEN r.state='done' THEN r.amount ELSE r.received END done
   FROM requests r LEFT JOIN shares s ON s.parent=r.id
   WHERE r.state NOT IN ('pending','cancelled','rejected')
 ), applicants AS (
   SELECT SUM(amount) approved,SUM(done) confirmed,SUM(progress) reserved,SUM(waiting) needed,
          COUNT(CASE WHEN waiting>0 AND instant THEN 1 END) instantClaims,
          SUM(CASE WHEN waiting>0 AND instant THEN waiting ELSE 0 END) instantAmount,
          SUM(CASE WHEN waiting>0 AND canConfirm THEN waiting ELSE 0 END) confirmAmount
   FROM totals WHERE student NOT LIKE 'archived:%' GROUP BY student
 ), impact AS (
   SELECT (SELECT COUNT(*) FROM student_mail) verifiedMembers,
          COALESCE(SUM(instantClaims),0) instantWaiting,COALESCE(SUM(instantAmount),0) instantAmount,
          COALESCE(SUM(confirmAmount),0) confirmAmount,
          COALESCE(SUM(approved),0) approved,COALESCE(SUM(confirmed),0) confirmed,
          COALESCE(SUM(reserved),0) reserved,COALESCE(SUM(needed),0) needed,
          COUNT(*) applicants,COUNT(CASE WHEN approved=confirmed THEN 1 END) supported,
          COUNT(CASE WHEN needed>0 THEN 1 END) waiting
   FROM applicants
 ), amounts AS (
   SELECT phase, CASE phase WHEN 'waiting' THEN waiting WHEN 'progress' THEN progress ELSE done END amount
   FROM totals CROSS JOIN (SELECT 'waiting' phase UNION ALL SELECT 'progress' UNION ALL SELECT 'done')
 ), bands AS (
   SELECT phase,CASE WHEN amount<5000 THEN 'under5' WHEN amount<10000 THEN '5to10'
          WHEN amount<20000 THEN '10to20' ELSE 'over20' END AS band,
          COUNT(*) n,SUM(amount) total FROM amounts WHERE amount>0 GROUP BY phase,band
 )
 SELECT impact.*,bands.* FROM impact LEFT JOIN bands ON 1=1`

export async function fundingSummary(db:D1Database){
 type Row=FundingImpact&{verifiedMembers:number;instantWaiting:number;phase:keyof FundingSummary|null;band:FundingRange['range'];n:number;total:number}
 const {results}=await db.prepare(query).all<Row>()
 const {verifiedMembers,instantWaiting,approved,confirmed,reserved,needed,instantAmount,confirmAmount,applicants,supported,waiting}=results[0]
 const fundingImpact:FundingImpact={approved,confirmed,reserved,needed,instantAmount,confirmAmount,applicants,supported,waiting}
 const fundingBoard:FundingSummary={waiting:[],progress:[],done:[]}
 const stats={waiting:0,total:0,progress:0,done:0}
 for(const {phase,band,n,total} of results){
  if(!phase)continue
  fundingBoard[phase].push({range:band,count:n,amount:total})
  stats[phase]+=n
  if(phase==='done')stats.total+=total
 }
 return {stats,fundingBoard,fundingImpact,verifiedMembers,instantWaiting}
}

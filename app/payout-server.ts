import {env} from 'cloudflare:workers'
import {expiringRematches} from './rematch-notice-server'
import {lock,unlock} from './private-fields'
import {eligibleClaim} from './eligibility-server'
import {payoutWindow,splitPayoutLimit,validAccount,validBank,validHolder} from './payout-policy'
import {pausedSql,serverTime} from './transfer-sql'
import {matchNotice} from './match-server'
import {addressId} from './auth/mail-digest'

const sql=(query:string,...args:unknown[])=>env.DB!.prepare(query).bind(...args)
type Stored={payout:string;payoutUntil:number}
type Candidate={id:string;student:string;payout:string;payoutUntil:number}
const purpose=(id:string,student:string,until:number)=>JSON.stringify(['next-v1',id,student,until])
const heldPurpose=(id:string,student:string)=>JSON.stringify(['confirm-v1',id,student])

// Keep the count visible to the owner without decrypting their bank details on
// every refresh. Authenticate it along with the application and original expiry.
// The distinct format also prevents an older Worker from treating a split grant
// as a single-use grant with an extended opening deadline.
const balancePrefix='balance-v1:'
const balancePurpose=(id:string,student:string,until:number)=>JSON.stringify(['balance-v1',id,student,until])
export const isBalancePayout=(payout:string)=>payout.startsWith(balancePrefix)

const splitPurpose=(id:string,student:string,until:number,left:number)=>
 JSON.stringify(['split-v1',id,student,until,left])
async function sealSplit(id:string,student:string,until:number,left:number,details:unknown){
 return 'split-v1:'+left+':'+await lock(splitPurpose(id,student,until,left),details)
}

export function sharesLeftForOwner(payout:string){
 const left=Number(/^split-v1:([1-9]):/.exec(payout)?.[1])
 return left>0&&left<=splitPayoutLimit?left:undefined
}

async function readGrant(g:Candidate){
 const {id,student,payout,payoutUntil}=g
 if(isBalancePayout(payout)){
  const details=await unlock(balancePurpose(id,student,payoutUntil),payout.slice(balancePrefix.length))
  return {details,balance:true,sharesLeft:undefined}
 }
 const sharesLeft=sharesLeftForOwner(payout)
 const details=sharesLeft?
  await unlock(splitPurpose(id,student,payoutUntil,sharesLeft),payout.slice(('split-v1:'+sharesLeft+':').length)):
  await unlock(purpose(id,student,payoutUntil),payout)
 return {details,sharesLeft,balance:false}
}

export async function preparePayout(id:string,student:string,input:unknown,now:number,atSubmission=false):Promise<Stored|null>{
 if(!input||typeof input!=='object'||Array.isArray(input))return null
 const {bank,holder,account,collect,share,version}=input as Record<string,unknown>
 const direct=share===true&&(version==='balance-v1'||version===(atSubmission?'split-v1':'next-v1'))
 if(collect!==true||!direct||
  typeof bank!=='string'||!validBank(bank)||typeof holder!=='string'||!validHolder(holder)||
  typeof account!=='string'||!validAccount(account))return null
 const payoutUntil=now+payoutWindow
 const details={bank:bank.trim(),holder:holder.trim(),account:account.replace(/[- ]/g,'')}
 const payout=version==='balance-v1'?balancePrefix+await lock(balancePurpose(id,student,payoutUntil),details):
  atSubmission?await sealSplit(id,student,payoutUntil,splitPayoutLimit,details):
  await lock(purpose(id,student,payoutUntil),details)
 return {payout,payoutUntil}
}

// Only the signed-in applicant's explicit consent on the selected offer
// can turn this private account into a payment for that particular donor.
export async function authorizeHeldAccount(parent:string,student:string,held:string,part:string,donor:string){
 const details=await unlock(heldPurpose(parent,student),held)
 return 'v2:'+await lock('v2:'+part+':'+donor,details)
}

// Only future connections are affected. Revocation is possible even after a
// student loses eligibility or while a report has paused the application.
export async function changePayout(id:string,student:string,rev:number,grant:Stored|null,now:number){
 const guard=grant?` AND ((payout IS NULL AND heldAccount IS NULL) OR payoutUntil<=?) AND ${eligibleClaim('requests')}
   AND NOT ${pausedSql('requests.id')}
   AND amount>COALESCE((SELECT SUM(amount) FROM parts WHERE parent=requests.id),0)`:
   ' AND (payout IS NOT NULL OR heldAccount IS NOT NULL)'
 const update=sql(`UPDATE requests SET payout=?,heldAccount=NULL,payoutUntil=?,rev=rev+1
  WHERE id=? AND student=? AND rev=? AND state IN ('pending','ready')${guard}`,
  grant?.payout??null,grant?.payoutUntil??null,id,student,rev,...(grant?[now]:[]))
 const [result]=await env.DB!.batch([update,sql(`UPDATE match_events SET studentRead=1
  WHERE changes()>0 AND kind IN ('payoutInvite','payoutRenewal','rematchPayoutInvite','payoutRegistrationInquiry') AND ref=? AND student=? AND studentRead=0`,id,student)])
 return result.meta.changes>0
}

type Offer={
 candidate:string;args:unknown[];partId:string;user:string;max:number;sender:string;cheer:string|null
 created:number;expiresAt:number;direct:boolean;instantOnly:boolean;guestNetwork?:string|null
}
type Match={id:string;amount:number;expiresAt:number|null}

// Count only successful allocations. On busy guest networks use manual approval.
// Buckets rotate every ten minutes and never consume a mail or login allowance.
const guestWindow=600_000
const belowLimit="NOT EXISTS(SELECT 1 FROM auth_mail_quota WHERE bucket=? AND hits>=6)"
export const prunePayoutLimits=()=>sql("DELETE FROM auth_mail_quota WHERE bucket GLOB 'payout:*' AND expires<=?",Date.now()).run()

// A pre-read is necessary only to re-encrypt the selected grant with the same
// per-donor binding as manual consent. The INSERT re-runs the complete queue
// selection and compares the exact grant. No fallback to a different grant.
export async function assignOffer(o:Offer){
 const {candidate,args,partId,user,max,sender,cheer,created,expiresAt}=o
 const window=Math.floor(created/guestWindow)
 const bucket=o.direct&&o.guestNetwork?'payout:'+await addressId('payout-network:'+window+':'+o.guestNetwork):null
 const select=`SELECT id,student,available,payout,heldAccount,payoutUntil FROM (${candidate})`
 const current=`payout IS NOT NULL AND payoutUntil>${serverTime}`
 for(let attempt=0;attempt<4;attempt++){
  const direct=o.direct&&(!bucket||!!await sql('SELECT 1 WHERE '+belowLimit,bucket).first())
  if(o.instantOnly&&!direct)return 'limited'
  const grant=direct?await sql(`SELECT id,student,payout,payoutUntil FROM (${select}) WHERE ${current}`,...args,created).first<Candidate>():null
  // A manual offer requires its own checkout. An instant request must never
  // reserve a balance after the grant expires, is withdrawn or is consumed.
  if(o.instantOnly&&!grant)return
  let payment:string|null=null,continuation:string|null=null,openUntil:number|null=null
  if(grant){
   const {details,sharesLeft,balance}=await readGrant(grant)
   payment='v2:'+await lock('v2:'+partId+':'+user,details)
   openUntil=balance||sharesLeft?grant.payoutUntil:created+payoutWindow
   if(balance)continuation=grant.payout
   else if(sharesLeft&&sharesLeft>1){
    continuation=await sealSplit(grant.id,grant.student,grant.payoutUntil,sharesLeft-1,details)
   }
  }
  const filter=grant?` WHERE id=? AND student=? AND payout=? AND payoutUntil=? AND ${current}`+(bucket?' AND '+belowLimit:''):
   direct?` WHERE NOT (${current})`:" WHERE (payout IS NULL OR payout NOT LIKE 'balance-v1:%')"
  const compare=grant?[grant.id,grant.student,grant.payout,grant.payoutUntil,created]:direct?[created]:[]
  if(grant&&bucket)compare.push(bucket)
  const insert=sql(`INSERT INTO parts(id,parent,donor,amount,state,created,changed,sender,cheer,rev,expiresAt,payment,accountOpenedAt,payoutUntil,heldAccount)
   SELECT ?,id,?,MIN(?,available),?,?,?,?,?,1,?,?,?,?,
    CASE WHEN payout IS NULL AND payoutUntil>${serverTime} THEN heldAccount END FROM (${select})${filter}
   RETURNING id,amount,expiresAt`,partId,user,max,grant?'authorized':'offered',created,created,sender,cheer,
   grant?null:expiresAt,payment,grant?0:null,openUntil,created,...args,...compare)
  const batch=[insert,matchNotice(partId,grant?grant.payoutUntil-payoutWindow:null)]
  if(grant)batch.push(sql(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor)
   SELECT lower(hex(randomblob(16))),p.id,'accepted',p.amount,p.created,r.student,p.donor
   FROM parts p JOIN requests r ON r.id=p.parent WHERE p.id=? AND changes()>0`,partId))
  if(grant&&bucket)batch.push(sql(`INSERT INTO auth_mail_quota(bucket,hits,expires)
   SELECT ?,1,? WHERE changes()>0 ON CONFLICT(bucket) DO UPDATE SET hits=hits+1`,
   bucket,(window+1)*guestWindow))
  // Consume the queue override on the first successful assignment (even a
  // partial offer). The preceding notice/quota writes all follow changes().
  // A failed attempt, a different claim or a retry cannot spend it.
  batch.push(sql(`UPDATE match_events SET kind='matchPriorityUsed'
   WHERE changes()=1 AND kind='nextMatchPriority' AND donor IS NULL
     AND (ref,student) IN (SELECT p.parent,r.student FROM parts p
       JOIN requests r ON r.id=p.parent WHERE p.id=? AND p.donor=?)`,partId,user))
  // 0028 consumes the exact old grant and advances rev on the winning insert.
  // Keep the original deadline on a balance grant, decrement legacy shares.
  // The same transaction re-checks the actual unallocated amount after INSERT.
  // A full allocation, withdrawal or failed insert never restores permission.
  if(grant&&continuation)batch.push(sql(`UPDATE requests SET payout=?,payoutUntil=?
   WHERE id=? AND student=? AND state='ready' AND payout IS NULL AND heldAccount IS NULL
    AND ?>${serverTime}
    AND EXISTS(SELECT 1 FROM parts WHERE id=? AND parent=requests.id AND donor=? AND state='authorized' AND payment=?)
    AND amount>(SELECT SUM(amount) FROM parts WHERE parent=requests.id)`,
   continuation,grant.payoutUntil,grant.id,grant.student,grant.payoutUntil,created,partId,user,payment))
  const [result]=await env.DB!.batch<Match>(batch)
  const row=result.results[0]
  if(row)return grant?{...row,immediate:true}:row
  if(!direct)return
  // The other writer may have consumed or withdrawn a grant, or registered one.
  // Retry a changed queue only. Never retry an exhausted limit or a stale offer.
  if(!grant&&!await sql(`SELECT 1 FROM (${select}) WHERE ${current}`,...args,created).first())return
 }
 return 'retry'
}

// An untouched opt-in expires even if neither party returns. An opened account
// is NEVER released by this job. It follows the separate 10-minute review flow.
export async function expirePayouts(){
 const now=Date.now()
 const unopened="state='authorized' AND accountOpenedAt=0 AND transferExpiresAt IS NULL AND payoutUntil<=?"
 const unconfirmed="state='offered' AND heldAccount IS NOT NULL AND expiresAt<=?"
 const due=await sql(`SELECT 1 FROM requests WHERE payoutUntil<=?
   UNION ALL SELECT 1 FROM parts WHERE ${unopened}
   UNION ALL SELECT 1 FROM parts WHERE ${unconfirmed} LIMIT 1`,now,now,now).first()
 if(!due)return false
 const [,,,,removed]=await env.DB!.batch([
  sql('UPDATE requests SET payout=NULL,heldAccount=NULL,payoutUntil=NULL,rev=rev+1 WHERE payoutUntil<=?',now),
  sql(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor)
   SELECT lower(hex(randomblob(16))),p.id,'expired',p.amount,p.payoutUntil,r.student,p.donor
   FROM (SELECT * FROM parts WHERE ${unopened}) p JOIN requests r ON r.id=p.parent`,now),
  sql(`UPDATE requests SET changed=?,rev=rev+1 WHERE id IN (SELECT parent FROM parts WHERE ${unopened})`,now,now),
  expiringRematches(unopened,now),
  sql('DELETE FROM parts WHERE '+unopened,now),
  // Also erase the encrypted draft when nobody visits the site to settle the offer.
  sql('UPDATE parts SET heldAccount=NULL WHERE '+unconfirmed,now)
 ])
 return !!removed.meta.changes
}

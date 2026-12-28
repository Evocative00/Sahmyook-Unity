import {env} from 'cloudflare:workers'
import {lock,unlock} from './private-fields'
import {eligibleClaim} from './eligibility-server'
import {payoutWindow,validAccount,validBank,validHolder} from './payout-policy'
import {pausedSql,serverTime} from './transfer-sql'
import {matchNotice} from './match-server'
import {addressId} from './auth/mail-digest'

const sql=(query:string,...args:unknown[])=>env.DB!.prepare(query).bind(...args)
type Stored={payout:string;payoutUntil:number}
type Candidate=Stored&{id:string;student:string}
const purpose=(id:string,student:string,until:number)=>JSON.stringify(['next-v1',id,student,until])

export async function preparePayout(id:string,student:string,input:unknown,now:number):Promise<Stored|null>{
 if(!input||typeof input!=='object'||Array.isArray(input))return null
 const {bank,holder,account,collect,share,version}=input as Record<string,unknown>
 if(version!=='next-v1'||collect!==true||share!==true||
  typeof bank!=='string'||!validBank(bank)||typeof holder!=='string'||!validHolder(holder)||
  typeof account!=='string'||!validAccount(account))return null
 const payoutUntil=now+payoutWindow
 const payout=await lock(purpose(id,student,payoutUntil),{
  bank:bank.trim(),holder:holder.trim(),account:account.replace(/[- ]/g,'')
 })
 return {payout,payoutUntil}
}

// Only future connections are affected. Revocation is possible even after a
// student loses eligibility or while a report has paused the application.
export async function changePayout(id:string,student:string,rev:number,grant:Stored|null,now:number){
 const guard=grant?` AND (payout IS NULL OR payoutUntil<=?) AND ${eligibleClaim('requests')}
   AND NOT ${pausedSql('requests.id')}
   AND amount>COALESCE((SELECT SUM(amount) FROM parts WHERE parent=requests.id),0)`:
   ' AND payout IS NOT NULL'
 const result=await sql(`UPDATE requests SET payout=?,payoutUntil=?,rev=rev+1
  WHERE id=? AND student=? AND rev=? AND state IN ('pending','ready')${guard}`,
  grant?.payout??null,grant?.payoutUntil??null,id,student,rev,...(grant?[now]:[])).run()
 return result.meta.changes>0
}

type Offer={
 candidate:string;args:unknown[];partId:string;user:string;max:number;sender:string;cheer:string|null
 created:number;expiresAt:number;direct:boolean;guestNetwork?:string|null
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
 const select=`SELECT id,student,available,payout,payoutUntil FROM (${candidate})`
 const current=`payout IS NOT NULL AND payoutUntil>${serverTime}`
 for(let attempt=0;attempt<4;attempt++){
  const direct=o.direct&&(!bucket||!!await sql('SELECT 1 WHERE '+belowLimit,bucket).first())
  const grant=direct?await sql(`SELECT id,student,payout,payoutUntil FROM (${select}) WHERE ${current}`,...args,created).first<Candidate>():null
  let payment:string|null=null
  if(grant){
   const details=await unlock(purpose(grant.id,grant.student,grant.payoutUntil),grant.payout)
   payment='v2:'+await lock('v2:'+partId+':'+user,details)
  }
  const filter=grant?` WHERE id=? AND student=? AND payout=? AND payoutUntil=? AND ${current}`+(bucket?' AND '+belowLimit:''):
   direct?` WHERE NOT (${current})`:''
  const compare=grant?[grant.id,grant.student,grant.payout,grant.payoutUntil,created]:direct?[created]:[]
  if(grant&&bucket)compare.push(bucket)
  const insert=sql(`INSERT INTO parts(id,parent,donor,amount,state,created,changed,sender,cheer,rev,expiresAt,payment,accountOpenedAt,payoutUntil)
   SELECT ?,id,?,MIN(?,available),?,?,?,?,?,1,?,?,?,? FROM (${select})${filter}
   RETURNING id,amount,expiresAt`,partId,user,max,grant?'authorized':'offered',created,created,sender,cheer,
   grant?null:expiresAt,payment,grant?0:null,grant?created+payoutWindow:null,...args,...compare)
  const batch=[insert,matchNotice(partId,grant?grant.payoutUntil-payoutWindow:null)]
  if(grant)batch.push(sql(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor)
   SELECT lower(hex(randomblob(16))),p.id,'accepted',p.amount,p.created,r.student,p.donor
   FROM parts p JOIN requests r ON r.id=p.parent WHERE p.id=? AND changes()>0`,partId))
  if(grant&&bucket)batch.push(sql(`INSERT INTO auth_mail_quota(bucket,hits,expires)
   SELECT ?,1,? WHERE changes()>0 ON CONFLICT(bucket) DO UPDATE SET hits=hits+1`,
   bucket,(window+1)*guestWindow))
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
 const due=await sql(`SELECT 1 FROM requests WHERE payoutUntil<=?
   UNION ALL SELECT 1 FROM parts WHERE ${unopened} LIMIT 1`,now,now).first()
 if(!due)return false
 const [,,,removed]=await env.DB!.batch([
  sql('UPDATE requests SET payout=NULL,payoutUntil=NULL,rev=rev+1 WHERE payoutUntil<=?',now),
  sql(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor)
   SELECT lower(hex(randomblob(16))),p.id,'expired',p.amount,p.payoutUntil,r.student,p.donor
   FROM (SELECT * FROM parts WHERE ${unopened}) p JOIN requests r ON r.id=p.parent`,now),
  sql(`UPDATE requests SET changed=?,rev=rev+1 WHERE id IN (SELECT parent FROM parts WHERE ${unopened})`,now,now),
  sql('DELETE FROM parts WHERE '+unopened,now)
 ])
 return !!removed.meta.changes
}

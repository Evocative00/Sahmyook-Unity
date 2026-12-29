import {env} from 'cloudflare:workers';
import {lock,unlock,paymentReady} from '../private-fields'
import {hasMatchMail,hasReceiptMail,matchMailReady,prepareMatchMail,notifyMatch} from '../match-mail-server'
import {registrationInquiry} from '../payout-inquiry-server'
import {getChatGPTUser} from '../chatgpt-auth';
import {isOwner} from '../operator';
import {standalone,ownerSession} from '../owner-server'
import {checkReceiptAmounts} from '../receipt-amounts'
import {changeRestriction,reviewNote,visibleRestriction} from '../claim-restrictions'
import {mark,approvalKeys,matchingTaxi,parseScan,receiptIndex,approvalRisk,taxiOverlap,enrollmentState,enrollAction} from '../review-server'
import {campusNames} from '../campus-names'
import {practiceMark} from '../kakao-rules'
import {checkClaimReceipts} from '../kakao-claim'
import {ktxEvent} from '../ktx'
import {lateParkingCode,parkingDeadline} from '../late-parking-server'
import {checkinHold,checkinRequired,inWindow,photoInviteDeadline,photoInviteTitle,ktxPhotoMode,requiresCheckin,type KtxMission,type KtxReview} from '../ktx-checkin'
import {approvedTime,missionList,MissionError,ownMission,publicMission,reviewMission,studentMission} from '../mission-server'
import {reviewQueue} from '../mission-photo'
import {ProofUpload,ProofStorageError,readProof} from '../proof-store'
import {decodeProofJpeg} from '../proof-jpeg'
import {clearReceipt,proofStatus,retryReviewed} from '../proof-cleanup'
import {disputeQuery,disputeAction,releaseUnopened,recordDispute,validReport,parentUpdate,donorTransferInquiry,studentDepositInquiry,senderNameCandidate} from '../dispute-server'
import {buildDisputeHistory,historyQuery,type HistoryRow} from '../dispute-history-server'
import {approvedOnce} from '../dispute-exception'
import {canReviewReceipt,reviewReceiptOnce} from '../receipt-review-server'
import {mailState,mailAction,mailOpen,sessionUser,endSession} from '../mail-server'
import {publicSiteUrl} from '../site.mjs'
import {taxiState,taxiAction} from '../taxi-server';
import {eligibleStudent,eligibleSettlement,eligibleClaim,unrestricted} from '../eligibility-server'
import {settleDeadlines,guardDeadline,changeNotices,inbox,markRead} from '../match-server'
import {confirmationEligible,renewalRequired} from '../payout-policy'
import {returnedOffer,withRematchNotices} from '../rematch-notice-server'
import {isBalancePayout,assignOffer,authorizeHeldAccount,changePayout,expirePayouts,preparePayout,sharesLeftForOwner} from '../payout-server'
import {settleTransfers,openAccount,guardTransfer,timeoutsQuery,syncTimeout,transferAction,transferActions,overdueText,lapsedText} from '../transfer-server'
import {openLateSql,pausedSql,serverTime} from '../transfer-sql'
import {normalSent,sentAt} from '../receipt-followup-sql'
import {correctReceipt} from '../receipt-correction-server'
import {donorSummaryQuery,fundingSummary} from '../funding-summary'
import {publicFunding} from '../public-funding'
import {donationPolicy,pendingReceiptLimit} from '../donation-policy'
import {supportContact} from '../support-contact'
import {phases,defaults,type Dashboard, type Config, type Dispute, type RecordView, type State, type Reconciliation, type ReconciliationEvent, type TransferTimeout} from '../data';

import {practiceAction,practiceIdentity,type PracticeRole} from './practice-server'
import {failureLabels} from '../enrollment-feedback'
import {checkIncidents,noticeAddress,readHealth} from '../health-server'
import {feedbackToday,recordFeedback} from '../enrollment-feedback-server'
type Entry=Omit<RecordView,'proof'|'email'|'note'|'transferExpiresAt'|'reportedAt'> & {student:string; code:string; donor:string|null; heldAccount?:string|null; payout?:string|null; payment:string|null; transferExpiresAt?:number|null; reportedAt?:number|null; proof:string|null; email:string|null; note:string|null;scan?:string|null; paused?:boolean;overlap?:number;ktxAt?:number|null}
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const json=(val:unknown,status=200)=>Response.json(val,{status,headers});
// Consent and transfer deadlines use the server clock before anything is read or changed.
const settleAll=async()=>(await Promise.all([settleDeadlines(),settleTransfers(),expirePayouts()])).some(Boolean)
class Alert extends Error {constructor(message:string,readonly status=400,readonly state?:string){super(message)}}
function check(v:unknown, msg="입력값을 확인해 주세요.",code=400):asserts v {if(!v)throw new Alert(msg,code)}
// The duplicate check belongs to the INSERT, not a prior read. Concurrent applications cannot both pass.
const sameProof="SELECT 1 FROM requests old JOIN json_each(old.scan) f WHERE old.scan IS NOT NULL AND old.state NOT IN ('cancelled','rejected') AND (json_extract(f.value,'$.digest') IN (?,?) OR json_extract(f.value,'$.approvalKey') IN (?,?))"
// Keep this in sync with guard_claim_budget and eligibility(). A partial close is
// final. Unconfirmed funds can still be corrected, so reserve the full amount.
// Include group bills and even claims with zero received so a parking claim
// is mutually exclusive with all non-void claims, independently of the cap.
const usedSql=`SELECT COALESCE(SUM(CASE WHEN state='partial' THEN received ELSE amount END),0) used,
 COUNT(*) claimCount, COUNT(CASE WHEN json_extract(scan,'$[0].receipt.kind')='parking' THEN 1 END) parkingCount
 FROM requests WHERE student=? AND state NOT IN ('rejected','cancelled')`
const duplicate="이미 접수된 영수증입니다. 내 신청을 먼저 확인하세요. 잘못 차단됐다면 운영 문의처로 알려 주세요."
const stale="다른 작업으로 상태가 바뀌었습니다. 새로고침 후 확인해 주세요.";
function str(v:unknown,max=100,required=true) {
 check(typeof v==='string' && v.trim().length<=max && (!required||v.trim()) && !/[\u0000-\u001f]/.test(v));return v.trim()
}
function integer(v:unknown,min=0,max=1000000){check(typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max);return v}
const sql=(q:string,...values:unknown[])=>{const db=env.DB!;return values.length?db.prepare(q).bind(...values):db.prepare(q)};
// Keep the old field for older clients. Neither a stored 0 nor a ticket can
// disable the recipient check.
const settings=async(practice?:PracticeRole)=>await sql("SELECT name,date,place,contact,cap,accepting,funding,rev,notice,1 AS requireCode,kakao,stage,responseMinutes,urgent,urgentId,"+(practice?"'' AS ktxMode":"ktxMode")+" FROM settings WHERE id=1").first<Config>()||defaults;
async function identity(req:Request){
 // An owner using a participant tab should still act as a participant.
 // An inline evidence image cannot attach the console header.
 const params=new URL(req.url).searchParams
 const consoleRequest=req.headers.get('x-ride-console')==='1'||
  (req.method==='GET'&&(params.has('proof')||params.has('mission')||params.has('evidence')))
 const admin=standalone()?consoleRequest&&await ownerSession(req.headers):isOwner(await getChatGPTUser())
 const session=req.headers.get('x-ride-session')
 if(session!==null){
  const user=await sessionUser(session)
  check(user,'로그인 시간이 만료되었습니다. 다시 로그인해 주세요.',401)
  return {user,admin,legacyKey:false}
 }
 const key=req.headers.get('x-ride-receipt')
 if(!key)return {user:null,admin,legacyKey:false}
 check(/^[0-9a-f]{40}$/.test(key),'조회키의 형식을 확인해 주세요.')
 const digest=await crypto.subtle.digest('SHA-256',enc.encode('ride:v1:'+key))
 const user='guest:'+base(new Uint8Array(digest))
 // Pre-upgrade receipts for verified students must never bypass sign-in.
 if(await sql('SELECT 1 FROM student_mail WHERE student=?',user).first())return {user:null,admin,legacyKey:true}
 return {user,admin,legacyKey:false}
}
const rng=()=>crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase();
const base=(v:Uint8Array)=>btoa(Array.from(v,n=>String.fromCharCode(n)).join(''));
const enc =new TextEncoder();
function requirePaymentKey(){
 check(paymentReady(),'운영자에게 송금 정보 보안 설정을 요청해 주세요.',503)
 return env.PAYMENT_KEY!
}
function error(e:unknown){
 if(e instanceof ProofStorageError)return json({error:e.message},503)
 if(e instanceof Alert)return json({error:e.message,state:e.state},e.status)
 if(e instanceof MissionError)return json({error:e.message},e.status);
 if(e instanceof Error && /UNIQUE constraint/i.test(e.message))return json({error:'이미 접수된 신청 또는 진행 중인 연결이 있습니다. 내역을 확인해 주세요.'},409);
 return json({error:'처리하지 못했습니다. 새로고침하여 진행 상태를 먼저 확인해 주세요.'},500)
}
const basic=(r:Entry):RecordView=>({id:r.id,autoClosed:r.autoClosed||undefined,receiptDueAt:r.receiptDueAt||undefined,amount:r.amount,state:r.state,rev:r.rev,created:r.created,changed:r.changed,expiresAt:r.state==='offered'?r.expiresAt:undefined,
 transferExpiresAt:['authorized','overdue','sent'].includes(r.state)?r.transferExpiresAt??undefined:undefined,reportedAt:r.reportedAt??undefined});
const paths=(r:Entry):string[]=>r.proof?JSON.parse(r.proof):[];
const review=(r:Entry)=>({...basic(r),verifiedCode:!r.code.startsWith('direct:'),byMail:r.code.startsWith('mail:'),inbound:r.inbound,outbound:r.outbound,note:r.note||'',proof:paths(r).length});
async function cleanup(r:Entry){
 if(!r.proof)return;
 await clearReceipt({id:r.id,proof:r.proof})
}

// Preserve the attendance requirement recorded at submission. Before
// checkinEvent existed only KTX and coach receipts needed a mission.
function claimCheckin(items:ReturnType<typeof parseScan>){
 const coach=items.some(m=>m.receipt?.kind==='coach')
 const parking=items.some(m=>m.receipt?.kind==='parking')
 const marked=items.some(m=>m.checkinEvent!==undefined)
 if(!marked&&!coach&&!parking&&!items.some(m=>m.receipt?.kind==='ktx'))return
 const valid=(!marked&&!parking)||items.every(m=>m.receipt&&
  (m.receipt.kind==='kakao'?m.checkinEvent===undefined:m.checkinEvent===ktxEvent))
 return {coach,valid}
}
const checkinChanged='현장 인증 대상과 행사 날짜를 다시 확인해 주세요.'
const availability="SELECT r.id,r.created,r.student,r.payout,r.heldAccount,r.payoutUntil,r.amount-COALESCE((SELECT SUM(p.amount) FROM parts p WHERE p.parent=r.id),0) available FROM requests r WHERE r.state='ready' AND NOT "+pausedSql('r.id')+" AND "+eligibleClaim('r')+" AND "+unrestricted('r.student')
const operatorView=(req:Request,admin:boolean)=>admin&&req.headers.get('x-ride-console')==='1'
// A member's waiver is attached to a closed delay report. Only the server
// resolves it, and the allocation query and D1 trigger both check it at write time.
const receiptWaiver=`EXISTS(SELECT 1 FROM disputes w WHERE w.donor=? AND w.donor LIKE 'student:%'
 AND w.role='donor' AND w.state='restored' AND w.closed>0 AND w.pendingLimitWaivedAt>=w.closed)`
async function imageResponse(path:string){
 const img=await readProof(path);check(img,'이미 검토가 끝난 증빙입니다.',404)
 return new Response(img.body,{headers:{...headers,'Content-Type':path.endsWith('.png')?'image/png':'image/jpeg','Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin'}})
}
function restrictMailOrigin(req:Request,mail:Awaited<ReturnType<typeof mailState>>){
 // The alternate workers.dev origin intentionally has no OTP endpoint.
 if(mail.pilot==='school'&&new URL(req.url).protocol==='https:'&&new URL(req.url).origin!==new URL(publicSiteUrl).origin)delete mail.pilot
}
export async function readDashboard(req:Request,practice?:PracticeRole){
 try{
 const {user,admin,legacyKey}=practice?practiceIdentity(practice):await identity(req)
 const query=new URL(req.url).searchParams,operator=practice?admin:operatorView(req,admin)
 if(query.has('campus')){
  check(!practice&&(operator||user&&req.headers.has('x-ride-session')&&(await settings()).accepting&&
   await sql('SELECT 1 WHERE '+eligibleStudent('?'),user).first()),'학교 지점 조회 권한이 없습니다.',403)
  check(env.BUCKET,'추가 지점 설정을 사용할 수 없습니다.',503)
  const item=await env.BUCKET.get(campusPath)
  const names=item?campusNames(await item.json()):[]
  check(names,'추가 지점 설정을 확인하세요.',503)
  return json({names,version:operator?item?.etag||'':undefined})
 }
 if(query.has('mission')){
  check(!practice&&admin,'열람 권한이 없습니다.',403)
  const image=await sql("SELECT image FROM ktx_missions WHERE state='pending' AND id=? AND rev=? AND event=?",query.get('mission'),query.get('rev'),ktxEvent).first<string>('image')
  check(image,'이미 처리한 미션입니다.',404)
  return await imageResponse(image)
 }
 if(query.has('evidence')){
  check(admin,'열람 권한이 없습니다.',403)
  const image=await sql("SELECT image FROM enrollments WHERE state='pending' AND id=?",query.get('evidence')).first<string>('image')
  check(image,'이미 처리한 증빙입니다.',404);return await imageResponse(image)
 }
 if(query.has('proof')){
  check(admin,'열람 권한이 없습니다.',403)
  const r=await sql("SELECT * FROM requests WHERE id=? AND state='pending'",query.get('proof')).first<Entry>()
  check(r,'이미 검토가 끝난 증빙입니다.',404)
  const path=paths(r)[integer(Number(query.get('n')),0,1)];check(path,'증빙이 없습니다.',404)
  return await imageResponse(path)
 }
 // These anonymous screens only use the current event notice and mail
 // settings. Do not settle, read taxi groups or aggregate claims for them.
 // Always do the complete read for a session, receipt, operator or practice.
 if(!user&&!admin&&!practice&&!legacyKey&&!req.headers.has('x-ride-console')&&
    req.headers.get('x-ride-summary')==='access'){
  const [config,mail]=await Promise.all([settings(),mailState(null,false)])
  restrictMailOrigin(req,mail)
  return json({accessOnly:true,serverNow:Date.now(),config,mail})
 }
 if(await settleAll()&&!practice)publicFunding.clear()
 const serverNow=Date.now(),config=await settings(practice)
 const reusable=!practice&&!admin&&!req.headers.has('x-ride-console')&&req.headers.get('x-ride-summary')==='public'
 const loadFunding=()=>fundingSummary(env.DB!)
 const {stats,instantWaiting,fundingBoard,fundingImpact:impact,verifiedMembers}=await (reusable?publicFunding.read(loadFunding):loadFunding())
 // Check the current gate after every cache hit. Only the isolated rehearsal
 // and the authenticated console can preview the event while funding is closed.
 const fundingImpact=practice||operator||config.funding===1?impact:undefined
 // Closing the matching queue must not drop existing transfers from the public
 // headline. Keep the private applicant counts and available amounts gated.
 const fundingTotals=!fundingImpact&&impact&&(impact.reported||impact.autoClosed)?
  {confirmed:impact.confirmed,reported:impact.reported||0,autoClosed:impact.autoClosed||0}:undefined
 const mine:RecordView[]=[],giving:RecordView[]=[],queue:RecordView[]=[]
 let restrictions:Dashboard['restrictions'],restriction:Dashboard['restriction']
 let inquiryId:string|undefined,donorNoticeId:string|undefined
 let ktxCheckinAt:number|undefined,ktxMission:KtxMission|undefined,ktxQueue:KtxReview[]|undefined
 let myImpact:{confirmed:number;students:number}|undefined
 let pendingReceiptExempt:true|undefined
 let disputes:Record<string,unknown>[]|undefined,matchVersion=0,lapsed:TransferTimeout[]|undefined
 let disputeHistory:ReturnType<typeof buildDisputeHistory>|undefined
 let tickets:string[]=[], reconciliationLog:ReconciliationEvent[]|undefined
 const personal=!practice&&!admin&&!operator&&!!user&&req.headers.has('x-ride-session')&&!req.headers.has('x-ride-console')
 if(user||operator){
  // Keep each operator snapshot coherent even when a receipt is confirmed mid-refresh.
  const checkins=!practice&&config.date===ktxEvent
  const operatorTime=checkins?"CASE WHEN state='pending' THEN (SELECT submitted FROM ktx_missions WHERE event=? AND student=r.student AND state='approved') END AS ktxAt,":""
  const queries=operator?[
   sql("SELECT "+operatorTime+"id,student,code,inbound,outbound,amount,state,created,changed,accountOpenedAt,proof,note,rev,settlement,scan,received,expiresAt,riskCheckedAt,CASE WHEN state='pending' THEN "+taxiOverlap+" ELSE 0 END overlap FROM requests r WHERE student NOT LIKE 'archived:%' ORDER BY changed DESC,id",...(checkins?[ktxEvent]:[])),
   sql("SELECT p.id,p.parent,p.amount,p.state,p.created,p.changed,p.rev,p.note,p.expiresAt,p.accountOpenedAt,p.transferExpiresAt,p.reportedAt,r.amount fullAmount FROM parts p JOIN requests r ON r.id=p.parent ORDER BY p.changed DESC,p.id"),
   disputeQuery(true,user,!!practice),
   sql("SELECT id,version,checked,amount,at FROM reconciliation_log ORDER BY at DESC,version DESC,id")
  ]:[
   sql(`SELECT r.*,CASE WHEN ${normalSent()} THEN r.changed+172800000 END AS receiptDueAt
    FROM requests r WHERE r.student=? OR r.donor=? ORDER BY r.changed DESC`,user,user),
   sql(`SELECT p.*,r.amount fullAmount,CASE WHEN r.state='ready' AND ${normalSent('p')} THEN ${sentAt('p')}+172800000 END AS receiptDueAt,`+pausedSql('p.parent')+" paused,EXISTS(SELECT 1 FROM enrollments a WHERE a.student=p.donor AND a.state='alumni') alumni FROM parts p JOIN requests r ON r.id=p.parent WHERE p.donor=? OR p.parent IN (SELECT id FROM requests WHERE student=?) ORDER BY p.changed DESC",user,user),
   disputeQuery(false,user),
   sql(donorSummaryQuery,user,user,user)
  ]
  queries.push(timeoutsQuery(operator,user))
  if(!practice&&operator)queries.push(missionList())
  else if(checkins&&user&&req.headers.has('x-ride-session'))queries.push(ownMission(user))
  if(operator)queries.push(sql(historyQuery))
  if(personal)queries.push(sql(`SELECT e.id FROM match_events e
    JOIN parts p ON p.id=e.ref AND p.state='done' AND p.amount=e.amount
    JOIN requests r ON r.id=p.parent AND r.state='done' AND r.student=e.student
    JOIN student_mail sm ON sm.student=r.student AND sm.school=1 AND sm.account IS NOT NULL
    WHERE e.kind='receiptInquiry' AND e.student=? AND e.donor IS NULL AND e.studentRead=0
      AND p.donor<>e.student AND e.at>=p.changed
    ORDER BY e.at DESC LIMIT 1`,user))
  const checkWaiver=personal&&user?.startsWith('student:')
  // The recipient column of this private notice holds the signed-in donor.
  // Require an explicit unread event and verify ownership of its reviewed case.
  if(checkWaiver)queries.push(sql(`SELECT ${receiptWaiver} AS exempt,(
    SELECT e.id FROM match_events e JOIN disputes d ON d.id=e.ref AND d.donor=e.student
    JOIN student_mail sm ON sm.student=e.student AND sm.account IS NOT NULL
    WHERE e.kind='donorReceiptNotice' AND e.student=? AND e.donor IS NULL
      AND e.studentRead=0 AND e.amount=0 AND d.role='donor' AND d.state='restored'
      AND d.closed>0 AND e.at>=d.closed ORDER BY e.at DESC LIMIT 1
   ) AS donorNotice`,user,user))
  const snapshot=await env.DB!.batch<Record<string,unknown>>(queries)
  if(checkWaiver){
   const {exempt,donorNotice}=snapshot.pop()!.results[0]
   if(exempt)pendingReceiptExempt=true
   if(typeof donorNotice==='string'&&/^[a-f0-9]{32}$/.test(donorNotice))donorNoticeId=donorNotice
  }
  if(personal){
   const id=snapshot.pop()!.results[0]?.id
   if(typeof id==='string'&&/^[a-f0-9]{32}$/.test(id))inquiryId=id
  }
  if(operator)disputeHistory=buildDisputeHistory(snapshot.pop()!.results as HistoryRow[])
  const [claims,shares,cases,changes,expired,checkin]=snapshot
  if(operator&&checkin)ktxQueue=reviewQueue(checkin.results as Parameters<typeof reviewQueue>[0])
  else if(checkin?.results[0]){
   ktxMission=publicMission(checkin.results[0] as Omit<KtxMission,'expires'>)
   if(ktxMission.state==='approved'&&ktxMission.submitted)ktxCheckinAt=ktxMission.submitted
  }
  if(!operator){
   const {version,confirmed,students}=changes.results[0]
   matchVersion=Number(version)
   if(confirmed)myImpact={confirmed:Number(confirmed),students:Number(students)}
  }
  disputes=cases.results
  if(operator&&!practice){
   for(const c of disputes){
    if(c.canRestoreSent&&(c.category!=='duplicate'||senderNameCandidate(c.detail)))c.canRestoreSent=true
    else delete c.canRestoreSent
    if(c.canReleaseUnopenedDispute)c.canReleaseUnopenedDispute=true
    else delete c.canReleaseUnopenedDispute
    if(c.state==='review'&&await approvedOnce(c as Dispute,serverNow))c.canReleaseOnce=true
   }
  }
  const rows=claims.results as unknown as Entry[],parts=shares.results as unknown as Entry[]
  // Cases are ordered newest first. A subsequent review supersedes the automatic close.
  const lastCase=new Map<string,boolean>()
  for(const c of disputes)if(!lastCase.has(String(c.ref)))lastCase.set(String(c.ref),!!c.automatic&&c.state==='unconfirmed')
  for(const row of [...rows,...parts])if(row.state==='unconfirmed'&&lastCase.get(row.id))row.autoClosed=true
  const latest=new Map<string,Reconciliation>()
  if(operator){
   reconciliationLog=changes.results.map(v=>({
    id:String(v.id),version:Number(v.version),checked:!!v.checked,amount:Number(v.amount),at:Number(v.at)
   }))
   for(const {id,version,checked,at} of reconciliationLog){
    if(version>(latest.get(id)?.version||0))latest.set(id,{version,checked,at})
   }
  }
  const timeouts=expired.results as unknown as TransferTimeout[]
  const timedOut=new Map(timeouts.map(t=>[t.id,t]))
  const past=new Map<string,TransferTimeout[]>()
  for(const t of timeouts)if(t.releasedAt)past.set(t.parent,[...past.get(t.parent)||[],t])
  if(!operator)lapsed=timeouts.filter(t=>t.mine==='donor'&&t.releasedAt)
  const grouped=new Map<string,RecordView[]>()
  if(operator&&!practice){
   await Promise.all(parts.filter(p=>p.state==='done'&&p.reportedAt==null).map(async p=>{
    if(await canReviewReceipt(p))p.canReviewReceipt=true
   }))
  }
  for(const p of parts){
   const v={...basic(p),payoutUntil:!operator&&p.state==='authorized'&&p.payoutUntil||undefined,accountOpenedAt:operator?p.accountOpenedAt:undefined,paused:p.paused&&p.state!=='hold'?true:undefined,timeout:timedOut.get(p.id),parent:p.parent,fullAmount:p.fullAmount,note:p.note||undefined,...(!operator?{cheer:p.cheer||undefined,sender:p.sender||undefined,alumni:p.alumni?true:undefined}:{})}
   if(operator&&p.canReviewReceipt)v.canReviewReceipt=true
   // Only the donor needs to know whether a legacy payment can be reported
   // without reopening the account. Do not disclose the time it was viewed.
   if(!operator&&p.donor===user)giving.push({...v,legacyTransfer:p.state==='authorized'&&!p.transferExpiresAt&&p.accountOpenedAt!==0||undefined})
   const group=grouped.get(p.parent!)||[];group.push(!operator&&p.donor!==user&&p.state==='offered'&&p.heldAccount?{...v,confirmPayout:true}:v);grouped.set(p.parent!,group)
  }
  const limited=new Set<string>()
  if(!practice&&(operator||personal)){
   for(const row of rows){
    if(!operator&&row.student!==user)continue
    const item=parseScan(row.scan)[0]?.restriction
    if(!item?.active)continue
    limited.add(row.student)
    if(operator)(restrictions??=[]).push({id:row.id,...visibleRestriction(item)})
    else restriction=visibleRestriction(item)
   }
  }
  const assess=receiptIndex(operator?rows:[])
  for(const r of rows){
   const children=grouped.get(r.id)||[]
   // A re-opened, manually closed shortfall stays frozen in storage. Show the
   // same in-review parent and zero available funds as any other paused claim.
   const state=r.state==='unconfirmed'&&children.some(p=>p.state==='hold')?'ready':r.state
   const history=operator||r.student===user?past.get(r.id):undefined
   const info:RecordView={...review(r),timeouts:history,frozen:history?.some(t=>t.lateAt&&!t.lateClosedAt)||undefined,state,parts:children,received:r.state==='done'?r.amount:r.received||0,remaining:r.state==='ready'?r.amount-children.reduce((n,p)=>n+p.amount,0):0,settlement:r.settlement||undefined}
   const marks=!practice&&(operator||r.student===user)?parseScan(r.scan):[]
   if(marks.some(m=>m.receipt?.kind==='parking'))info.parking=true
   if(info.parking&&r.code===lateParkingCode)info.lateParking=true
   if(limited.has(r.student))info.restricted=true
   if(operator&&marks.length){
    const receipts=marks.map(m=>m.receipt),allocations=marks.map(m=>m.allocation)
    if(receipts.every(item=>item!==undefined))info.receipts=receipts
    if(allocations.every(item=>item!==undefined))info.receiptAmounts=allocations
    info.hasReceiptRef=marks.map(m=>!!m.approvalKey)
    info.safetyDecision=marks[0].decision
   }
   if(!practice&&r.state==='pending'&&(operator||r.student===user)){
    const mission=info.lateParking?undefined:claimCheckin(marks)
    if(!operator&&personal&&(assess(r.id,r.scan).safetyHold||await matchingTaxi(r.id,marks)))info.safetyHold=true
    if(mission){
     const at=(operator?r.ktxAt:ktxCheckinAt)??null
     const hold=!mission.valid||!checkins?checkinChanged:
      !operator&&ktxMission?.state==='pending'?'운영진이 현장 사진을 검토하고 있어요.':
      !operator&&!at&&config.ktxMode!==ktxPhotoMode?'현장 인증이 중지되어 있어요. 운영진에게 문의해 주세요.':
      checkinHold(at,serverNow)
     info.ktx={at,...(mission.coach?{coach:true}:{}),hold}
    }
   }
   if(operator){
    const safety=r.state==='pending'?assess(r.id,r.scan,r.overlap):undefined
    const risk=safety?.warnings
    if(!practice&&safety?.safetyHold){
     info.safetyHold=true
     info.reviewToken=safety.reviewToken
     info.safetyReasons=safety.safetyReasons
     info.duplicates=safety.duplicates
    }
    queue.push({...info,accountOpenedAt:r.accountOpenedAt,reconciliation:latest.get(r.id),warnings:risk,risk,taxiOverlap:!!r.overlap,riskCheckedAt:r.riskCheckedAt||undefined})
   }
   else if(r.student===user){
    if(practice==='student')info.practiceTrip=parseScan(r.scan)[0]?.practiceTrip
    if(!practice&&(r.state==='pending'||r.state==='ready')&&(hasMatchMail(r.email)||matchMailReady())){
     info.matchMail=hasMatchMail(r.email)
     if(hasReceiptMail(r.email))info.receiptMail=true
    }
    if(!practice&&req.headers.has('x-ride-session')&&(r.state==='pending'||r.state==='ready')){
     if(r.payoutUntil&&r.payoutUntil>serverNow){
      info.payoutRegistered=true
      if(r.heldAccount)info.confirmPayout=true
      else if(r.payout&&isBalancePayout(r.payout))info.payoutBalance=true
      else if(r.payout)info.payoutSharesLeft=sharesLeftForOwner(r.payout)
      info.payoutUntil=r.payoutUntil
     }else if(paymentReady()&&!info.frozen&&!children.some(p=>p.state==='hold')&&(r.state==='pending'||(info.remaining??0)>0)){
      info.canRegisterPayout=true
     }
    }
    mine.push({...info,sender:r.sender||undefined,cheer:r.cheer||undefined})
   }
   else if(r.donor===user)giving.push({...basic(r),cheer:r.cheer||undefined,legacyTransfer:r.state==='authorized'||undefined})
  }
 }
 if(operator)tickets=(await sql("SELECT code FROM tickets WHERE NOT EXISTS (SELECT 1 FROM requests r WHERE r.code=tickets.code) AND NOT EXISTS(SELECT 1 FROM members m WHERE m.code=tickets.code) ORDER BY issued DESC,code LIMIT 500").all<{code:string}>()).results.map(v=>v.code)
 const [alerts,health]=operator&&!practice?await Promise.all([
  sql('SELECT 1 FROM alerts WHERE id=1').first().then(Boolean),
  readHealth(serverNow).catch(()=>undefined)
 ]):[undefined,undefined]
 const [taxi,mail,enrollment]=await Promise.all([taxiState(user,operator),mailState(user,operator?{verifiedMembers}:false),enrollmentState(user,operator)])
 const deadline=personal&&mail.verified&&mail.school&&enrollment.state==='approved'&&!restriction&&
  mine.every(r=>r.state==='cancelled'||r.state==='rejected')?
  parkingDeadline(env.LATE_PARKING_GRANT,user,config,serverNow):undefined
 const lateParkingUntil=deadline&&!await sql('SELECT 1 FROM requests WHERE code=?',lateParkingCode).first()?deadline:undefined
 if(operator&&!practice)enrollment.feedback=await feedbackToday(serverNow).catch(()=>undefined)
 restrictMailOrigin(req,mail)
 // Pre-version tabs poll this endpoint but cannot load a new form via JSON.
 // Show instructions in their existing notice UI before another full upload.
 // Do not modify event settings, hide an organizer notice or block v1 crops.
 const legacyTab=!operator&&req.headers.has('x-ride-session')&&!req.headers.has('x-ride-enrollment')&&
  mail.verified&&mail.school&&mail.open&&enrollment.kind!=='alumni'&&
  (enrollment.state==='none'||enrollment.state==='rejected')&&!config.urgent
 let displayConfig=legacyTab?{...config,urgentId:'suwings-upload-v1',
  urgent:'‘학적 증빙 제출’ 화면에서는 사진을 올리지 마세요. 브라우저에서 이 탭을 새로고침(F5)해 주세요. 이미 ‘수윙스 캡처 선택’이 보이면 그대로 진행하세요.'}:config
 if(legacyKey)mail.legacyKey=true
 let entries=user&&!operator?await inbox(user):[]
 if(user&&!operator&&!practice&&config.funding===1&&req.headers.has('x-ride-session')){
  entries=await withRematchNotices(user,mine,entries)
 }
 // Only the signed-in applicant may see a targeted reminder. A submission,
 // an expired final attempt or the event cutoff also retires unread notices.
 // Already open tabs do not know the new notification labels.
 const notices=entries.map(n=>{
  if(req.headers.get('x-ride-receipt-notices')==='1')return n
  if(n.kind==='receiptNudge'||n.kind==='receiptFinal')return {...n,kind:'sent' as const}
  if(n.kind==='receiptClosed')return {...n,kind:'unconfirmed' as const}
  return n
 }).filter(n=>{
  if(n.kind!=='photoInvite')return true
  if(practice||n.role!=='student'||!req.headers.has('x-ride-session')||
     !mail.verified||!mail.school||enrollment.state!=='approved'||
     config.date!==ktxEvent||config.ktxMode!==ktxPhotoMode||
     !inWindow(serverNow)||serverNow>=photoInviteDeadline(ktxMission)||
     !mine.some(r=>r.id===n.ref&&r.state==='pending'&&r.ktx?.hold===checkinRequired))return false
  if(req.headers.get('x-ride-photo-invite')==='1')return true
  // An already-open tab only understands the older notice format.
  // Personalize this response without overwriting an organizer announcement.
  if(!n.read&&!displayConfig.urgent)displayConfig={...displayConfig,urgentId:'onsite-photo-'+ktxEvent,
   urgent:photoInviteTitle+'. 마이페이지 → 총회 현장 인증에서 미션을 확인하세요. 시간이 지났다면 현장에서 새 미션을 받아 주세요.'}
  return false
 })
 let receiptInquiry:Dashboard['receiptInquiry']
 const donorVersion=req.headers.get('x-ride-donor-notice')
 const transfer=personal&&mail.verified&&user?.startsWith('student:')&&
  disputes?.some(d=>d.mine==='donor'&&d.category==='missing'&&!d.closed&&!d.donorAnswer)
  ?await donorTransferInquiry(user):undefined
 const deposit=personal&&mail.verified&&mail.school&&user?.startsWith('student:')&&
  disputes?.some(d=>d.mine==='student'&&d.category==='duplicate'&&d.state==='review'&&!d.closed&&!d.studentAnswer&&d.donorAnswer==='paid')
  ?await studentDepositInquiry(user):undefined
 if(deposit){
  if(req.headers.get('x-ride-inquiry')==='1')receiptInquiry={...deposit,kind:'studentDeposit'}
  else{
   const urgent='후원금 입금 확인 요청\n\n'+deposit.message
   displayConfig={...displayConfig,urgentId:'deposit-'+deposit.id+'-'+displayConfig.urgentId,
    urgent:urgent+(displayConfig.urgent?'\n\n전체 공지\n'+displayConfig.urgent:'')}
  }
 }else if(transfer){
  const title='후원금 송금 확인 요청'
  if(donorVersion==='2')receiptInquiry={...transfer,kind:'donorTransfer'}
  // The previous tab can open a live dialog for non-school accounts only
  // under its known donor kind. Supply the new title in the body as well.
  else if(donorVersion==='1')receiptInquiry={id:transfer.id,kind:'donorDelay',message:title+'\n\n'+transfer.message}
  else{
   const urgent=title+' · 운영진에게 연락해 주세요.\n\n'+transfer.message+'\n\n마이페이지 하단의 ‘운영진 문의’를 눌러 주세요.'
   displayConfig={...displayConfig,urgentId:'transfer-'+transfer.id+'-'+displayConfig.urgentId,
    urgent:urgent+(displayConfig.urgent?'\n\n전체 공지\n'+displayConfig.urgent:'')}
  }
 }else if(donorNoticeId&&mail.verified){
  const message='학생들을 위해 후원해 주셔서 감사합니다. 신고해 주신 건을 확인해 보니 송금 알림은 정상적으로 기록됐고, 학생들의 수령 확인이 늦어지고 있었습니다.\n\n수령 확인이 늦다는 이유만으로 부정 수급으로 볼 수는 없어요. 은행에서 정상 이체를 확인하셨다면 추가 송금이나 같은 내용의 신고 없이 조금만 기다려 주세요. 다른 문제가 있다면 운영진에게 알려 주세요.'
  if(donorVersion==='1'||donorVersion==='2')receiptInquiry={id:donorNoticeId,message,kind:'donorDelay'}
  else{
   const urgent='운영진 개인 안내 · 후원금 수령 확인\n\n'+message
   displayConfig={...displayConfig,urgentId:'donor-'+donorNoticeId+'-'+displayConfig.urgentId,
    urgent:urgent+(displayConfig.urgent?'\n\n전체 공지\n'+displayConfig.urgent:'')}
  }
 }else if(inquiryId&&mail.verified&&mail.school){
  const message='후원자분이 신청 금액보다 많은 후원금을 보냈다고 알려주셨어요. 은행 앱에서 실제 입금액을 확인한 뒤 운영진에게 연락해 주세요.\n\n직접 돈을 보내거나 계좌번호, 거래 내역 사진을 공유하지 마세요.'
  if(req.headers.get('x-ride-inquiry')==='1')receiptInquiry={id:inquiryId,message}
  else{
   // Already-open tabs know the live banner. Keep any public announcement
   // in this private response and leave the shared event settings untouched.
   const urgent='후원금 확인 요청 · 운영진에게 연락해 주세요.\n\n'+message+'\n\n마이페이지 하단의 ‘운영진 문의’를 눌러 주세요.'
   displayConfig={...displayConfig,urgentId:'inquiry-'+inquiryId+'-'+displayConfig.urgentId,
    urgent:urgent+(displayConfig.urgent?'\n\n전체 공지\n'+displayConfig.urgent:'')}
  }
 }else if(personal&&user&&mail.verified&&mail.school&&enrollment.state==='approved'&&!restriction&&
           config.funding===1&&mine.some(r=>r.state==='ready'&&r.canRegisterPayout)){
  const prompt=await registrationInquiry(user)
  if(prompt&&mine.some(r=>r.id===prompt.ref&&r.canRegisterPayout&&r.remaining===prompt.amount)){
   if(req.headers.get('x-ride-inquiry')==='1')receiptInquiry=prompt
   else displayConfig={...displayConfig,urgentId:'register-'+prompt.id+'-'+displayConfig.urgentId,
    urgent:prompt.message+(displayConfig.urgent?'\n\n전체 공지\n'+displayConfig.urgent:'')}
  }
 }
 const matchOps=operator?await sql("SELECT COUNT(*) expired FROM match_events WHERE kind='expired'").first():undefined
 const proofStorage=operator&&!practice?await proofStatus(queue,enrollment.queue||[]).catch(()=>undefined):undefined
 return json({config:displayConfig,lateParkingUntil,restrictions,restriction,receiptInquiry,verifiedMembers,ktxCheckinAt,ktxMission,ktxQueue,proofStorage,serverNow,paymentReady:operator?paymentReady():undefined,fundingBoard,fundingImpact,fundingTotals,myImpact,inbox:notices,matchOps,reconciliationLog,disputes,disputeHistory,stats,instantWaiting:practice?undefined:instantWaiting,admin,mine,giving,queue,tickets,taxi,mail,enrollment,alerts,health,matchVersion,pendingReceiptExempt,lapsed})
 }catch(e){return error(e)}
}

const campusPath='settings/kakao-campus-v1.json'
const events:Record<string,string>={apply:'교통비 신청 접수',report:'송금 문제 신고',answerTransfer:'기한 이후 송금 확인 요청',reportLate:'종료된 연결의 송금 신고',enroll:'회원 인증 검토 요청',taxiConfirm:'동행 출발 확정',taxiAlert:'택시 동행 신고 접수'}
export function checkOperations(now:number){return checkIncidents(now,unlock)}
async function notify(action:string){
 const event=events[action];if(!event)return
 try{
  const cipher=await sql("SELECT hook FROM alerts WHERE id=1").first<string>('hook')
  if(!cipher)return
  const url=await unlock('alerts:discord',cipher)
  if(!validUrl(url))return
  await fetch(url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(3000),headers:{'Content-Type':'application/json'},body:JSON.stringify({content:'삼육동행 · '+event+' · <t:'+Math.floor(Date.now()/1000)+':t>',allowed_mentions:{parse:[]}})})
 }catch{ /* External notification failures must not undo a successful operation. */ }
}
function validUrl(s:string){return /^https:\/\/discord\.com\/api\/webhooks\/\d{15,24}\/[\w.-]{30,180}$/.test(s)}
async function readBody(req:Request){
 const reader=req.body?.getReader();check(reader);
 const d=new TextDecoder();let total=0,raw='';
 while(true){const chunk=await reader.read();if(chunk.done)break;total+=chunk.value.length;check(total<=4_500_000,'첨부한 사진이 너무 큽니다.');raw+=d.decode(chunk.value,{stream:true})}
 try{return JSON.parse(raw+d.decode())}catch{throw new Alert('올바르지 않은 요청입니다.')}
}
export async function performAction(req:Request,practice?:PracticeRole){
 try{
 check(req.headers.get('x-ride')==='1'&&req.headers.get('content-type')?.startsWith('application/json')&&(!req.headers.get('sec-fetch-site')||req.headers.get('sec-fetch-site')==='same-origin'),'이 사이트에서 다시 시도해 주세요.',403);
 const b=await readBody(req);check(b&&typeof b==='object');const a=str(b.action,24),now=Date.now()
 if(practice){
  const response=await practiceAction(practice,a,b)
  if(response)return response
 }
 if(a==='studentLogout')return endSession(req.headers.get('x-ride-session')||'')
 if(a==='mailConfirm')return await mailAction(b,false)
 const {user,admin}=practice?practiceIdentity(practice):await identity(req)
 if(['restrictStudent','liftRestriction','appealRestriction'].includes(a)){
  const appeal=a==='appealRestriction'
  check(!practice&&(appeal?user&&req.headers.has('x-ride-session')&&!admin:operatorView(req,admin)),'권한이 없습니다.',403)
  const note=reviewNote(b.note)
  check(note&&Number.isSafeInteger(b.rev)&&b.rev>0,'개인정보 없이 사유를 5~150자로 입력하세요.')
  check(await changeRestriction(a,appeal?'':str(b.id,12),b.rev,note,user,now),'처리 상태가 달라졌습니다. 최신 내역을 확인하세요.',409)
  return json({ok:true})
 }
 if(a==='reviewReceiptOnce'){
  check(!practice&&operatorView(req,admin),'운영자 전용입니다.',403)
  const id=str(b.id,12)
  check(b.confirm===true&&b.release===true&&/^P[A-F0-9]{11}$/.test(id),'연결 번호와 재검토 후 해제 동의를 확인하세요.')
  const part=await sql('SELECT id,parent,amount,rev,state,created,accountOpenedAt,changed,reportedAt FROM parts WHERE id=?',id).first<Entry>()
  check(part&&part.rev===b.rev&&await reviewReceiptOnce(part),'승인한 수령 내역과 현재 상태가 다릅니다. 최신 내역을 확인하세요.',409)
  return json({ok:true})
 }
 if(['save','issue','revoke','reconcile','archive','releaseUnopened','reopenDispute','approve','reject','resolve','cleanup'].includes(a))check(admin,'운영자 전용입니다.',403)
 if(!admin||['apply','match','accept','reveal','send','receive'].includes(a))check(user,'개인 조회키가 필요합니다. 내역에서 복원해 주세요.',401)
 if(a==='registerPayout'||a==='removePayout'){
  check(!practice&&user&&req.headers.has('x-ride-session')&&!operatorView(req,admin),'본인 학생 계정으로 로그인해 주세요.',403)
  const id=str(b.id,12),rev=integer(b.rev,1,1e9)
  const own=await sql('SELECT '+eligibleClaim('r')+' eligible,'+renewalRequired+' renewal FROM requests r WHERE r.id=? AND r.student=?',id,user).first<{eligible:number;renewal:number}>()
  check(own,'본인의 교통비 신청을 확인해 주세요.',403)
  let grant=null
  if(a==='registerPayout'){
   check(own.eligible,'재학 인증과 신청 상태를 확인해 주세요.',403)
   requirePaymentKey()
   grant=await preparePayout(id,user,b.payout,now)
   check(grant,'계좌 정보와 두 동의 항목을 확인해 주세요.')
   check(!own.renewal||isBalancePayout(grant.payout),'계좌 등록 방식이 바뀌었어요. 새로고침한 뒤 새 동의 내용을 확인해 주세요.',409)
  }
  check(await changePayout(id,user,rev,grant,now),stale,409)
  return json({ok:true})
 }
 if(a==='setMatchMail'){
  const session=req.headers.get('x-ride-session')
  check(!practice&&user&&session,'신청한 재학생 계정으로 로그인해 주세요.',403)
  const id=str(b.id,12)
  check(typeof b.enabled==='boolean')
  const cipher=b.enabled?await prepareMatchMail(user,id,session,b.matchMail):null
  check(!b.enabled||cipher,'로그인한 학교 이메일 주소와 알림 설정을 확인해 주세요.')
  const updated=await sql(`UPDATE requests SET email=?,rev=rev+1 WHERE id=? AND student=?
    AND state IN ('pending','ready') AND (?=0 OR ${eligibleStudent('requests.student')})`,
    cipher,id,user,+b.enabled).run()
  check(updated.meta.changes,'알림을 설정할 수 있는 신청인지 확인해 주세요.',409)
  return json({ok:true})
 }
 if(a==='retryProofCleanup'){
  check(!practice&&operatorView(req,admin),'운영자 전용입니다.',403)
  const cleanupPending=await retryReviewed()
  return json({ok:true,cleanupPending})
 }
 if(a.startsWith('mail'))return await mailAction(b,admin)
 if(a==='ktxIssue'||a==='ktxSubmit'){
  check(user&&!practice&&req.headers.has('x-ride-session'),'재학생 계정으로 로그인해 주세요.',403)
  return json(await studentMission(user,b,now))
 }
 if(a==='ktxReview'){
  check(!practice&&operatorView(req,admin),'운영자 전용입니다.',403)
  return json(await reviewMission(b))
 }
 if(a.startsWith('ktx')){
  throw new Alert('현장 인증 방식이 바뀌었습니다. 새로고침 후 사진 미션을 이용해 주세요.')
 }
 if(a==='enrollmentFeedback'){
  check(user&&!practice&&req.headers.has('x-ride-session'),'학교 이메일로 먼저 로그인해 주세요.',403)
  check(b.action===a&&Object.keys(b).length===3&&typeof b.report==='boolean'&&
   typeof b.reason==='string'&&Object.hasOwn(failureLabels,b.reason),'오류 유형을 확인해 주세요.')
  check(await sql('SELECT 1 FROM student_mail WHERE student=? AND school=1 AND account IS NOT NULL',user).first(),
   '학교 이메일 확인이 필요해요.',403)
  check(await recordFeedback(user,b.reason,b.report,now),'잠시 후 다시 시도해 주세요.',429)
  return json({ok:true})
 }
 if(a.startsWith('enroll')){
  if(a==='enroll')check(req.headers.has('x-ride-session'),'이메일로 먼저 로그인해 주세요.',403)
  return await enrollAction(b,user,admin,()=>notify('enroll'))
 }
 if(a==='campusNames'){
  check(!practice&&operatorView(req,admin),'운영자 전용입니다.',403)
  check(env.BUCKET,'추가 지점 설정을 사용할 수 없습니다.',503)
  const names=campusNames(b.names),version=str(b.version,128,false)
  check(names&&(!version||/^[A-Za-z0-9_-]+$/.test(version)),'추가 지점 설정을 확인하세요.')
  const item=await env.BUCKET.put(campusPath,JSON.stringify(names),{
   onlyIf:version?{etagMatches:version}:{etagDoesNotMatch:'*'}
  })
  check(item,'다른 창에서 지점이 변경되었습니다. 다시 불러온 후 저장하세요.',409)
  return json({names,version:item.etag})
 }
 if(a==='healthMail'){
  check(!practice&&operatorView(req,admin)&&b.consent===true,'운영자 전용입니다.',403)
  const address=str(b.address,254,false)
  if(address){
   check(env.RESEND_API_KEY&&noticeAddress(address),'운영자 이메일 주소와 발송 설정을 확인하세요.')
   await sql('INSERT OR REPLACE INTO alerts(id,hook) VALUES(2,?)',await lock('alerts:health',address)).run()
  }else await sql('DELETE FROM alerts WHERE id=2').run()
  return json({ok:true})
 }
 if(a==='alertSave'){
  check(admin&&b.consent===true,'운영자 전용입니다.',403)
  const url=str(b.url,320,false)
  if(url){
   check(validUrl(url),'Discord 웹후크 주소를 확인하세요.')
   await sql('INSERT OR REPLACE INTO alerts(id,hook) VALUES(1,?)',await lock('alerts:discord',url)).run()
  }else await sql('DELETE FROM alerts WHERE id=1').run()
  return json({ok:true})
 }
 if(await settleAll()&&!practice)publicFunding.clear()
 if(a==='releaseDisputeOnce'||a==='restoreSentDispute'||a==='releaseUnopenedDispute'){
  check(!practice&&operatorView(req,admin),'운영자 전용입니다.',403)
  return await disputeAction(b,user,admin)
 }
 if(['startDispute','answerDispute','finishDispute','reopenDispute'].includes(a))return await disputeAction(b,user,admin)
 if(a==='readNotices'){
  check(user,'개인 내역을 먼저 불러오세요.',401)
  check(Array.isArray(b.ids)&&b.ids.length>0&&b.ids.length<=40&&b.ids.every((id:unknown)=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)),'알림을 다시 선택해 주세요.')
  await markRead(user,b.ids);return json({ok:true})
 }
 if(transferActions.includes(a)){
  const response=await transferAction(b,user,admin)
  if(response.ok&&!practice&&(a==='reportLate'||a==='answerTransfer'&&b.answer==='paid'))await notify(a)
  return response
 }
 const cfg=await settings(practice)
 const requireAdmin=()=>check(admin,'운영자만 사용할 수 있습니다.',403)
 if(a==='apply'||a==='taxiJoin')
  check(!await sql("SELECT 1 FROM student_mail m WHERE m.student=? AND (m.school=0 OR EXISTS(SELECT 1 FROM enrollments e WHERE e.student=m.student AND e.state='alumni'))",user).first(),'교통비 신청과 택시 동행은 재학생만 이용할 수 있습니다. 재학생이라면 학교 이메일 계정으로 로그인해 주세요.',403)
 if(a.startsWith('taxi')){const r=await taxiAction(b,user,admin);if(r.ok&&(a==='taxiConfirm'||a==='taxiAlert'))await notify(a);return r}
 if(a==='save'){
  requireAdmin()
  const date=str(b.date,10,false),name=str(b.name,70),place=str(b.place,100,false),contact=str(b.contact,100,false)
  check(supportContact(contact).kind!=='invalid','공개 문의처를 확인하세요. 카카오톡 1:1 오픈채팅 참여 링크, 이메일, 전화번호 또는 안내 문구를 입력해 주세요.')
  const cap=integer(b.cap),rev=integer(b.rev,0,1e8),open=integer(b.accepting,0,1),fund=integer(b.funding,0,1)
  check(!date||(/^\d{4}-\d\d-\d\d$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date),'총회 날짜를 확인해 주세요.')
  check(!(open||fund)||(date&&place&&contact&&cap),'접수 시작 전 날짜, 장소, 한도, 문의처를 입력해 주세요.')
  check(rev===cfg.rev,stale,409)
  if(fund&&!cfg.funding)requirePaymentKey()
  const notice=str(b.notice??'',240,false)
  const raw=b.urgent??cfg.urgent
  check(typeof raw==='string'&&raw.length<=480,'긴급 공지는 240자 이내로 입력하세요.')
  const urgent=raw.replace(/\r\n?/g,'\n').trim()
  check(urgent.length<=240&&!/[\u0000-\u0009\u000b-\u001f]/.test(urgent),'긴급 공지는 240자 이내로 입력하세요.')
  const urgentId=urgent===cfg.urgent?cfg.urgentId:urgent?rng():''
  const responseMinutes=integer(b.responseMinutes??cfg.responseMinutes,5,180)
  const previousPolicy=cfg.ktxMode||''
  const rawPolicy=b.ktxMode??previousPolicy
  check(rawPolicy===''||rawPolicy===ktxPhotoMode,'현장 사진 인증 설정을 확인해 주세요.')
  const ktxMode=date===ktxEvent?rawPolicy:''
  if(ktxMode&&ktxMode!==previousPolicy)
   check(b.ktxReviewed===true,'택시 외 교통비의 현장 인증 검토 기준을 확인해 주세요.')
  check(!ktxMode||contact,'현장 인증 문의처를 유지해 주세요.')
  const requireCode=1
  const stage=str(b.stage??cfg.stage,12);check(Object.hasOwn(phases,stage),'행사 단계를 선택하세요.')
  const kakao=str(b.kakao??cfg.kakao,32,false)
  check(!kakao||/^[a-f0-9]{32}$/i.test(kakao),'카카오 JavaScript 키 32자를 확인해 주세요.')
  if(!date||!contact)check(!await sql("SELECT 1 FROM trips WHERE state<>'ended'").first(),'택시 동행 회차가 남아 있습니다. 행사 날짜와 문의처를 유지해 주세요.')
  const res=await sql("INSERT INTO settings(id,name,date,place,cap,contact,accepting,funding,notice,requireCode,kakao,stage,responseMinutes,urgent,urgentId,ktxMode,rev) VALUES(1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET name=excluded.name,date=excluded.date,place=excluded.place,cap=excluded.cap,contact=excluded.contact,accepting=excluded.accepting,funding=excluded.funding,notice=excluded.notice,requireCode=excluded.requireCode,kakao=excluded.kakao,stage=excluded.stage,responseMinutes=excluded.responseMinutes,urgent=excluded.urgent,urgentId=excluded.urgentId,ktxMode=excluded.ktxMode,rev=settings.rev+1 WHERE settings.rev=?",name,date,place,cap,contact,open,fund,notice,requireCode,kakao,stage,responseMinutes,urgent,urgentId,ktxMode,rev).run()
  check(res.meta.changes,cap<cfg.cap?'이미 접수된 개인별 합산 금액보다 한도를 낮출 수 없습니다. 최신 설정과 신청 내역을 확인해 주세요.':stale,409)
 }else if(a==='issue'){
  throw new Alert('현장 코드 발급이 종료되었습니다. 학교 이메일과 수윙스로 재학 인증을 진행하세요.',403)
 }else if(a==='revoke'){
  requireAdmin();const c=str(b.code,12)
  const res=await sql("DELETE FROM tickets WHERE code=? AND NOT EXISTS(SELECT 1 FROM requests WHERE code=?) AND NOT EXISTS(SELECT 1 FROM members WHERE code=?)",c,c,c).run();check(res.meta.changes,stale,409)
 }else if(a==='apply'){

  const hasKakao=Object.hasOwn(b,'kakao')
  if(hasKakao)check(practice==='student','카카오 T 판독은 운영자 연습에서만 사용할 수 있어요.',403)
  const lateUntil=!practice&&!admin&&req.headers.has('x-ride-session')&&!req.headers.has('x-ride-console')?
   parkingDeadline(env.LATE_PARKING_GRANT,user,cfg,now):undefined
  check((cfg.accepting||lateUntil)&&cfg.rev===b.configRev,'신청이 닫혔거나 기준이 바뀌었습니다. 새로고침해 주세요.',409)
  const settlement=str(b.settlement??'',12,false)||null
  const inbound=integer(b.inbound),outbound=integer(b.outbound)
  if(lateUntil){
   check(!settlement&&!inbound&&Array.isArray(b.receipts)&&b.receipts.length===1&&b.receipts[0]?.kind==='parking',
    '마감 후에는 교내 주차비 한 건만 신청할 수 있어요.',409)
   check(!await sql('SELECT 1 FROM requests WHERE code=?',lateParkingCode).first(),'이미 추가 신청을 접수했어요.',409)
  }
  const billGate=eligibleSettlement('?','?','?')
  const billArgs=settlement?[settlement,user,inbound?'inbound':'outbound']:[]
  const ride=hasKakao?practiceMark(b.kakao,inbound,outbound):null
  if(hasKakao)check(ride&&Array.isArray(b.photos)&&b.photos.length===1,'카카오 T 상세 한 건의 이용일, 학교 위치, 방향과 금액을 다시 확인해 주세요.')
  const sameRide="SELECT 1 FROM requests old JOIN json_each(old.scan) f WHERE old.student=? AND old.state NOT IN ('cancelled','rejected') AND json_extract(f.value,'$.practiceTrip')=?"
  if(ride)check(!await sql(sameRide,user,ride.practiceTrip).first(),duplicate,409)
  check((practice==='student'||req.headers.has('x-ride-session'))&&await sql("SELECT 1 WHERE "+eligibleStudent('?'),user).first(),'학교 이메일과 수윙스 재학 인증을 먼저 마쳐 주세요.',403)
  if(!practice)check(await sql('SELECT 1 WHERE '+unrestricted('?'),user).first(),'신규 신청이 제한되어 있어요. 내역에서 사유 및 이의 신청을 확인하세요.',403)
  const code=lateUntil?lateParkingCode:settlement?'taxi:'+settlement+':'+rng():'mail:'+crypto.randomUUID()
  check(inbound+outbound>0&&b.consent===true,'실부담액과 동의 항목을 확인해 주세요.')
  if(settlement){
   check(!(inbound&&outbound)&&b.photos?.length===1,'확정된 동행의 한 방향에 해당하는 택시 영수증 한 장만 첨부하세요.')
   check(await sql('SELECT 1 WHERE '+billGate,...billArgs).first(),'조원 모두 재학 인증을 마친 뒤 해당 방향의 출발을 확정한 대표자만 정산할 수 있습니다.',403)
  }
  const usage=()=>sql(usedSql,user).first<{used:number;claimCount:number;parkingCount:number}>()
  const previous=await usage()
  const exclusive='교내 주차비는 한 번만 신청할 수 있고 개인 교통비나 조별 택시비와 함께 신청할 수 없어요.'
  check(previous&&!previous.parkingCount,exclusive,409)
  const used=previous.used
  // The unique indexes are the final authority on overlapping directions.
  // A joint round trip occupies both directions. The guided practice has one bill.
  const conflict=()=>settlement?
   sql("SELECT 1 FROM requests WHERE settlement=? AND state NOT IN ('rejected','cancelled')",settlement).first():
   sql(`SELECT 1 FROM requests WHERE student=? AND settlement IS NULL AND state NOT IN ('rejected','cancelled')
     AND (?=1 OR (inbound>0 AND ?>0) OR (outbound>0 AND ?>0) OR (inbound=0 AND outbound=0))`,
     user,practice?1:0,inbound,outbound).first()
  const alreadyClaimed=settlement?'이미 접수한 조별 택시비입니다. 내역을 확인해 주세요.':
   '이미 신청한 방향이 포함돼 있어요. 내역에서 확인하고 아직 신청하지 않은 방향만 제출해 주세요.'
  if(!practice&&Array.isArray(b.receipts)&&b.receipts[0]?.kind==='parking')check(!previous.claimCount,exclusive,409)
  check(!await conflict(),alreadyClaimed,409)
  check(Array.isArray(b.photos)&&b.photos.length>=1&&b.photos.length<=2,'증빙 사진을 1~2장 선택하세요.')
  const claim=practice?{items:[]}:checkClaimReceipts(b.receipts,{photoCount:b.photos.length,group:!!settlement,eventDate:cfg.date,inbound,outbound})
  if('error' in claim)throw new Alert(claim.error)
  const amounts=practice?{items:[]}:checkReceiptAmounts(b.receiptAmounts,claim.items.map(x=>x.receipt),{inbound,outbound})
  if('error' in amounts)throw new Alert(amounts.error)
  const keys=practice?[]:await approvalKeys(b.receiptRefs,b.photos.length)
  check(keys,'결제 승인번호는 사진별로 영문·숫자 6~12자를 중복 없이 입력해 주세요. 번호가 없다면 비워 두세요.')
  const parking=claim.items[0]?.receipt.kind==='parking'
  if(lateUntil)check(parking&&claim.items.length===1&&b.photos.length===1,'교내 주차비 결제 증빙 한 장을 제출해 주세요.',409)
  const needsCheckin=!practice&&!lateUntil&&requiresCheckin(cfg.date,claim.items.map(item=>item.receipt))
  if(needsCheckin)check(cfg.ktxMode===ktxPhotoMode,'현장 인증이 닫혀 있어 카카오 T 택시비만 신청할 수 있어요.',409)
  const photoSubmitted="EXISTS(SELECT 1 FROM ktx_missions WHERE student=? AND event=? AND state IN ('pending','approved') AND submitted IS NOT NULL)"
  if(parking&&!lateUntil)check(await sql('SELECT 1 WHERE '+photoSubmitted,user,ktxEvent).first(),'교내 주차비는 총회 현장 사진을 먼저 제출해 주세요. 사진 검토 중에도 신청할 수 있어요.',409)
  const expected=b.expectedUsed===undefined?null:integer(b.expectedUsed)
  const changedLimit='다른 신청으로 남은 지원 한도가 바뀌었어요. 최신 금액을 확인하고 다시 제출해 주세요.'
  check(expected===null||expected===used,changedLimit,409)
  check(cfg.cap>used,'개인 교통비와 대표 정산을 합한 지원 한도를 모두 사용했습니다.',409)
  const id=rng(),upload=new ProofUpload('proof',id),marks:Awaited<ReturnType<typeof mark>>[]=[]
  let grant=null
  if(practice){
   check(b.payout===undefined,'연습에서는 실제 계좌를 입력하지 마세요.',403)
  }else{
   check(user&&req.headers.has('x-ride-session'),'재학생 계정으로만 계좌를 등록할 수 있어요.',403)
   check(b.payout!==undefined,'새 신청은 수령 계좌 등록이 필요해요. 입력란이 없다면 새로고침 후 다시 신청해 주세요.')
   requirePaymentKey()
   grant=await preparePayout(id,user,b.payout,now,true)
   check(grant,'본인 계좌와 즉시 제공 동의를 확인해 주세요. 이전 신청 화면은 새로고침해 주세요.')
  }
  const notice=b.matchMail===undefined||practice?null:await prepareMatchMail(user!,id,req.headers.get('x-ride-session')||'',b.matchMail)
  check(b.matchMail===undefined||notice,'로그인한 학교 이메일 주소를 확인하거나 후원 연결 메일을 해제해 주세요.')
  try{
   for(const photo of b.photos){
    const buf=decodeProofJpeg(photo)
    check(buf!=='size','JPEG 증빙 크기를 확인하세요.')
    check(buf!=='format','사진을 다시 선택하세요.')
    const fingerprint=await mark(buf,b.scan?.[marks.length],claim.items[marks.length])
    if(!practice){
     const amount=amounts.items[marks.length],item=claim.items[marks.length]
     // A structured reading is an additional check. A missing or edited
     // generic amount must never suppress disagreement with the taxi fare.
     const fare=item.comparison?Number(item.comparison.split('/').at(-1)):undefined
     if(fare&&fare!==amount.inbound+amount.outbound){amount.detected=fare;amount.mismatch=true}
     fingerprint.allocation=amount
     if(keys[marks.length])fingerprint.approvalKey=keys[marks.length]
    }
    if(needsCheckin&&fingerprint.receipt?.kind!=='kakao')fingerprint.checkinEvent=ktxEvent
    if(ride)Object.assign(fingerprint,ride,{hash:''})
    check(!marks.some(m=>m.digest===fingerprint.digest),'같은 영수증 사진은 한 번만 첨부해 주세요.',409)
    marks.push(fingerprint)
    await upload.add(buf)
   }
   const gate=eligibleStudent('?')+' AND '+unrestricted('?')+(settlement?' AND '+billGate:'')+
    (needsCheckin?' AND settings.date=? AND settings.ktxMode=?':'')+
    (parking&&!lateUntil?' AND '+photoSubmitted:'')
   const args=[user,user,...billArgs]
   if(needsCheckin)args.push(ktxEvent,ktxPhotoMode)
   if(parking&&!lateUntil)args.push(user,ktxEvent)
   // A late submission gets no general intake window. Recheck the cutoff during
   // the insert, even if the attachment took a long time to upload.
   const intake=lateUntil?
    "accepting=0 AND funding=1 AND stage='settle' AND date=? AND "+serverTime+"<?":'accepting=1'
   const intakeArgs=lateUntil?[ktxEvent,Date.now(),lateUntil]:[]
   const digests=[marks[0].digest,marks[1]?.digest??null,keys[0]??null,keys[1]??null]
   // Calculate the remaining cap inside the actual insert. Two devices cannot
   // spend the same budget. New clients must reconfirm an updated preview.
   const res=await upload.commit(sql(`INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,proof,rev,settlement,scan,email,payout,payoutUntil,heldAccount)
    SELECT ?,?,?,?,?,MIN(?,cap-used),'pending',?,?,?,1,?,?,?,?,?,? FROM settings CROSS JOIN (${usedSql})
    WHERE id=1 AND ${intake} AND rev=? AND cap>used AND (? IS NULL OR used=?)
      AND ${parking?'claimCount':'parkingCount'}=0
      AND ${gate} AND NOT EXISTS(${sameProof})${ride?' AND NOT EXISTS('+sameRide+')':''}`,
    id,user,code,inbound,outbound,inbound+outbound,now,now,JSON.stringify(upload.paths),settlement,JSON.stringify(marks),notice,grant?.payout??null,grant?.payoutUntil??null,null,
    user,...intakeArgs,cfg.rev,expected,expected,...args,...digests,...(ride?[user,ride.practiceTrip]:[])))
   if(!res.meta.changes){
    if(await sql(sameProof,...digests).first())throw new Alert(duplicate,409)
    const latest=await usage()
    if(parking?latest?.claimCount:latest?.parkingCount)throw new Alert(exclusive,409)
    if(await conflict())throw new Alert(alreadyClaimed,409)
    throw new Alert(latest?.used!==used?changedLimit:stale,409)
   }
  }catch(e){await upload.cancel();throw e}
  if(!practice)await notify(a)
  return json({id})
 }else if(a==='match'){
  check(cfg.funding,'후원 연결이 닫혀 있습니다.')
  requirePaymentKey()
  check(b.consent===true,'표시명 제공 동의를 확인해 주세요.')
  const max=integer(b.max,1,1e6),sender=str(b.sender,12)
  check(/^[가-힣A-Za-z0-9 ]{2,12}$/.test(sender),'표시명은 한글, 영문, 숫자 2~12자로 입력하세요.')
  const cheer=str(b.cheer??'',100,false)
  check(!/(https?:|www\.|@|\d[\d .-]{5,}\d)/i.test(cheer),'응원에 연락처, 계좌, 링크를 포함하지 마세요.')

  const split=b.split===true
  const min=split?1000:1
  check(max>=min,'분할 후원은 1,000원부터 가능합니다.')
  check(b.configRev===undefined||b.configRev===cfg.rev,'후원 기준이 바뀌었습니다. 시간을 확인하고 다시 연결해 주세요.',409)
  const partId='P'+rng().slice(1),created=Date.now(),expiresAt=created+cfg.responseMinutes*60000
  // A successful offer consumes the dashboard version in the same transaction.
  // A delayed retry cannot silently become a new offer after 'sent' or 'done'.
  // Older forms without a version can still make a single non-overlapping gift.
  const version=b.matchVersion===undefined?null:integer(b.matchVersion,0,Number.MAX_SAFE_INTEGER)
  const instantOnly=!practice&&b.instantOnly===true
  const confirmOnly=b.confirmOnly===true
  if(confirmOnly)check(!practice&&!instantOnly&&b.directConsent!==true&&b.confirmConsent===true&&version!==null&&b.configRev===cfg.rev,
   '학생 확인 후 후원 안내를 확인해 주세요.')
  if(instantOnly)check(b.directConsent===true&&version!==null,'송금 안내를 확인하고 후원 화면을 새로고침해 주세요.')
  const ceiling=version===null||practice?1:pendingReceiptLimit
  const checkWaiver=!practice&&version!==null&&req.headers.has('x-ride-session')&&user!.startsWith('student:')
  const modeFilter=instantOnly||practice?'':` AND NOT ${renewalRequired} AND ${confirmOnly?'':'NOT '}${confirmationEligible}`
  const candidate=`WITH prior AS (
     SELECT p.state,p.parent,r.student FROM parts p JOIN requests r ON r.id=p.parent WHERE p.donor=?
     UNION ALL SELECT state,id,student FROM requests WHERE donor=?
    )
    SELECT * FROM (${availability}${modeFilter}) candidate
    WHERE available>0 AND student<>? AND (available<=? OR ?=1)
      AND EXISTS(SELECT 1 FROM settings WHERE funding=1 AND rev=?)
      AND (? IS NULL OR ?=(SELECT COUNT(*) FROM match_events WHERE donor=? AND kind='matched'))
      AND NOT EXISTS(SELECT 1 FROM prior WHERE state IN ('offered','authorized','overdue','hold'))
      AND ((SELECT COUNT(*) FROM prior WHERE state='sent')<?${checkWaiver?' OR '+receiptWaiver:''})
      AND NOT EXISTS(SELECT 1 FROM prior WHERE student=candidate.student AND state IN ('sent','unconfirmed'))
      AND (?=1 OR NOT EXISTS(SELECT 1 FROM prior WHERE parent=candidate.id AND state='done')
        AND NOT EXISTS(SELECT 1 FROM transfer_timeouts t WHERE t.donor=? AND t.parent=candidate.id))
      ${instantOnly?'AND payout IS NOT NULL AND heldAccount IS NULL AND payoutUntil>'+serverTime:''}
    ORDER BY EXISTS(SELECT 1 FROM match_events pr
      WHERE pr.kind='nextMatchPriority' AND pr.ref=candidate.id AND pr.student=candidate.student
        AND pr.donor IS NULL AND pr.amount=candidate.available) DESC,
      created,id LIMIT 1`
  const args=[user,user,user,max,+split,cfg.rev,version,version,user,ceiling,...(checkWaiver?[user]:[]),practice?1:0,user]
  if(instantOnly)args.push(created)
  const row=await assignOffer({candidate,args,partId,user:user!,max,sender,cheer:cheer||null,created,expiresAt,
   instantOnly,direct:!practice&&b.directConsent===true,guestNetwork:user!.startsWith('guest:')?req.headers.get('cf-connecting-ip'):null})
  check(row!=='limited','잠시 후 다시 시도해 주세요. 계좌 확인 요청이 많아 후원을 연결하지 않았습니다.',409)
  check(row!=='retry','동시에 여러 후원이 연결됐어요. 내역을 확인한 뒤 다시 시도해 주세요.',409)
  if(!row){
   const {results}=await sql("SELECT state FROM parts WHERE donor=? UNION ALL SELECT state FROM requests WHERE donor=?",user,user).all<Pick<RecordView,'state'>>()
   const exempt=checkWaiver&&!!await sql('SELECT '+receiptWaiver+' AS exempt',user).first('exempt')
   const {blocked,pending}=donationPolicy(results,exempt)
   if(blocked==='hold')throw new Alert('신고 확인 중에는 새 후원을 연결할 수 없습니다. 내역에서 답변을 확인해 주세요.',409)
   if(blocked==='overdue')throw new Alert('송금 제한시간이 끝난 후원이 있습니다. 내역에서 송금 여부를 먼저 알려 주세요.',409)
   if(blocked==='active')throw new Alert('학생 동의나 송금을 기다리는 후원이 있습니다. 내역을 먼저 확인해 주세요.',409)
   if(blocked==='limit')throw new Alert('수령 확인 대기가 '+pendingReceiptLimit+'건입니다. 수령 확인이나 미확인 마감으로 대기 건수가 줄면 다시 후원할 수 있습니다.',409)
   if(version===null?pending>0:version!==await sql("SELECT COUNT(*) n FROM match_events WHERE donor=? AND kind='matched'",user).first('n'))
    throw new Alert('이전 후원 내역이 바뀌었습니다. 새로고침 후 다시 확인해 주세요.',409)
   if(confirmOnly)throw new Alert('지금 이 조건에 맞는 학생 확인 후 후원 건이 없어요. 연결되지 않았습니다.',409)
   if(instantOnly)throw new Alert('지금 이 조건으로 바로 송금할 수 있는 신청이 없어요. 후원은 연결되지 않았습니다.',409)
   throw new Alert('현재 한도에 맞는 다른 학생의 대기 신청이 없습니다. 분할 후원도 선택할 수 있습니다.',409)
  }
  if(!practice)notifyMatch(partId)
  return json(row)
 }else if(a==='reconcile'){
  requireAdmin()
  const id=str(b.id,12), rev=integer(b.rev,0,1e9), version=integer(b.version,0,1e9), amount=integer(b.amount,1)
  check(typeof b.checked==='boolean')
  // A single conditional append guards against concurrent edits and a concurrent archive.
  // Legacy full receipts predate parts and may have received=0 on the original row.
  const result=await sql(`INSERT INTO reconciliation_log (id,version,checked,amount,at)
   SELECT r.id,?+1,?,?,? FROM requests r
   WHERE r.id=? AND r.rev=? AND r.student NOT LIKE 'archived:%'
    AND NOT ${openLateSql('r.id')}
    AND ((r.state='done' AND r.amount=?) OR
         (r.state IN ('partial','unconfirmed') AND r.received=? AND r.received<r.amount))
    AND NOT EXISTS (SELECT 1 FROM parts p WHERE p.parent=r.id AND p.state<>'done' AND NOT (r.state='unconfirmed' AND p.state='unconfirmed'))
    AND (r.state<>'unconfirmed' OR (SELECT SUM(p.amount) FROM parts p WHERE p.parent=r.id AND p.state='unconfirmed') BETWEEN 1 AND (r.amount-r.received))
    AND COALESCE((SELECT SUM(p.amount) FROM parts p WHERE p.parent=r.id AND p.state='done'),CASE WHEN r.state='done' THEN r.amount ELSE 0 END)=?
    AND COALESCE((SELECT MAX(version) FROM reconciliation_log l WHERE l.id=r.id),0)=?
    AND COALESCE((SELECT checked FROM reconciliation_log l WHERE l.id=r.id ORDER BY version DESC LIMIT 1),0)<>?`,
    version,+b.checked,amount,Date.now(),id,rev,amount,amount,amount,version,+b.checked).run()
  check(result.meta.changes,'수령액 또는 대조 상태가 달라졌습니다. 마감 여부와 최신 금액을 다시 확인해 주세요.',409)
 }else if(a==='archive'){
  requireAdmin(); check(!cfg.accepting&&!cfg.funding&&b.confirm==='마감 후 삭제','두 접수를 모두 닫고 확인 문구를 입력하세요.')
  check(!await mailOpen(),'먼저 회원가입과 인증 접수를 닫아 주세요.')
  check(!await sql("SELECT 1 FROM trips WHERE state<>'ended'").first(),'먼저 모든 택시 동행 회차를 종료해 주세요.')
  check(!await sql("SELECT 1 FROM taxi_alerts WHERE seen=0").first(),'택시 동행 신고를 먼저 확인하세요.')
  check(!await sql("SELECT 1 FROM disputes WHERE closed=0").first(),'미종결 신고를 먼저 확인하세요.')
  check(!await sql('SELECT 1 FROM transfer_timeouts WHERE lateAt>0 AND lateClosedAt=0').first(),'기한이 지난 송금 신고를 먼저 확인하세요.')
  check(!await sql("SELECT 1 FROM requests WHERE state NOT IN ('done','partial','unconfirmed','rejected','cancelled')").first(),'진행 중인 신청과 신고를 먼저 처리해 주세요.')
  check(!await sql("SELECT 1 FROM enrollments WHERE state='pending'").first(),'회원 인증 검토를 먼저 완료해 주세요.')
  check(!await sql("SELECT 1 FROM ktx_missions WHERE state='pending'").first(),'현장 사진 검토를 먼저 완료해 주세요.')
  check(!await retryReviewed(),'삭제 대기 중인 증빙이 남았습니다. 사진 정리 후 마감해 주세요.',409)
  const safe=" NOT EXISTS(SELECT 1 FROM transfer_timeouts WHERE lateAt>0 AND lateClosedAt=0) AND NOT EXISTS(SELECT 1 FROM taxi_alerts WHERE seen=0) AND NOT EXISTS(SELECT 1 FROM ktx_missions WHERE image IS NOT NULL OR state='pending') AND NOT EXISTS(SELECT 1 FROM enrollments WHERE image IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM requests WHERE proof IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM disputes WHERE closed=0) AND NOT EXISTS(SELECT 1 FROM settings WHERE accepting=1 OR funding=1) AND NOT EXISTS(SELECT 1 FROM requests WHERE state NOT IN ('done','partial','unconfirmed','rejected','cancelled')) AND NOT EXISTS(SELECT 1 FROM trips WHERE state<>'ended') AND NOT EXISTS(SELECT 1 FROM mail_service WHERE enabled=1) AND NOT EXISTS(SELECT 1 FROM enrollments WHERE state='pending')"
  const result=await env.DB!.batch([...['disputes','transfer_timeouts','reconciliation_log','match_events','parts','ktx_missions','ktx_checkins','enrollments','suwings_review_counts','taxi_alerts','taxi_passengers','taxi_settlements','mail_challenges','student_sessions','student_mail','members','trips','tickets'].map(t=>sql("DELETE FROM "+t+" WHERE"+safe)),sql("UPDATE requests SET student='archived:'||id,payout=NULL,heldAccount=NULL,payoutUntil=NULL,accountOpenedAt=NULL,donor=NULL,email=NULL,sender=NULL,cheer=NULL,payment=NULL,code=id,inbound=0,outbound=0,note=NULL,created=0,changed=0,riskCheckedAt=NULL,scan=NULL,settlement=NULL WHERE"+safe)])
  check(result.some(x=>x.meta.changes),'처리할 기록이 없거나 접수 상태가 변경되었습니다.',409)
 }else{
  const id=str(b.id,12),part=id.startsWith('P'),r=await sql(part?'SELECT p.*,r.student FROM parts p JOIN requests r ON p.parent=r.id WHERE p.id=?':'SELECT * FROM requests WHERE id=?',id).first<Entry>()
  if(part&&user&&(a==='send'||a==='reveal')){
   // A retry after a lost response must not look like a failed notification.
   if(a==='send'&&r?.donor===user&&r.state==='sent'&&b.rev===r.rev-1)return json({ok:true,state:r.state})
   if(r?.donor===user&&r.state==='overdue')throw new Alert(overdueText,409,'overdue')
   if(!r&&await sql('SELECT 1 FROM transfer_timeouts WHERE id=? AND donor=? AND releasedAt>0',id,user).first())throw new Alert(lapsedText,409,'lapsed')
  }
  check(r&&r.rev===b.rev,['accept','release'].includes(a)?'동의 시간이 지났거나 연결 상태가 바뀌었어요. 새 내역을 확인해 주세요.':stale,409)
  if(a==='releaseUnopened'){requireAdmin();return await releaseUnopened(b,r)}
  const student=!!user&&r.student===user,donor=!!user&&r.donor===user
  check(admin||student||donor,'요청 권한이 없습니다.',403)
  if(r.state==='unconfirmed'&&(a==='report'||a==='receive')){
   check(!practice&&(student||donor),'당사자만 마감 내역을 정정할 수 있습니다.',403)
   if(a==='receive')check(student,'신청자만 입금을 확인할 수 있습니다.',403)
   if(a==='report')check(validReport(b),'신고 유형과 확인 항목을 선택하고 개인정보 없이 내용을 적어 주세요.')
   check(await correctReceipt(r,a,b,student?'student':'donor',Date.now()),'최신 미확인 자동 마감 건인지 확인하세요. 다른 미확인 건은 운영진에게 재검토를 요청해 주세요.',409)
   if(a==='report')await notify(a)
   return json({ok:true})
  }
  // Historical transfers may still be marked sent, received or disputed.
  // Do not make a new commitment or disclose an account without rechecking.
  if(a==='approve'||a==='accept'||a==='reveal'){
   check(await sql('SELECT 1 FROM requests r WHERE r.id=? AND '+eligibleClaim('r'),part?r.parent:id).first(),'수령인의 수윙스 재학 인증이 필요합니다.',403)
  }
  const at=(...allowed:State[])=>check(allowed.includes(r.state),stale,409)
  let riskAt:number|null=null,overlap=0,ktxAt:number|null=null
  let decision:string|null=null,serial=0,peers='[]'
  let checkedScan:string|undefined
  let reviewedKeys:(string|undefined)[]=[]
  let next:State, note='',payment=r.payment,owner=r.donor,email=r.email
  switch(a){
   case 'closePartial':
    requireAdmin();at('ready')
    check(!part&&(r.received||0)<r.amount,'마감할 신청을 확인하세요.')
    next=await sql("SELECT 1 FROM parts WHERE parent=? AND state='unconfirmed'",id).first()?'unconfirmed':'partial'
    check(next==='unconfirmed'||(r.received||0)>0,'수령 금액을 확인하세요.')
    break
   case 'approve':case 'reject':
    requireAdmin();at('pending');next=a==='approve'?'ready':'rejected';
    if(a==='reject'){
     note=str(b.note,160)
     if(b.duplicate===true){
      check(!practice&&reviewNote(note),'중복 확인 사유를 개인정보 없이 5~150자로 남겨 주세요.')
      decision=JSON.stringify({at:now,note,duplicate:true})
     }
    }else {
     const marks=parseScan(r.scan),mission=claimCheckin(marks)
     if(r.code===lateParkingCode){
      check(!practice&&cfg.date===ktxEvent&&marks.length===1&&marks[0].receipt?.kind==='parking'&&
       !r.settlement&&r.inbound===0&&r.outbound===marks[0].receipt.amount&&paths(r).length===1,checkinChanged,409)
      check(b.lateParkingConfirmed===true&&b.riskConfirmed===true,
       '총회 참석 증빙과 교내 주차비 결제 내역을 직접 확인해 주세요.')
      riskAt=now
     }else if(mission){
      check(!practice&&mission.valid&&cfg.date===ktxEvent,checkinChanged,409)
      ktxAt=await approvedTime(r.student)
      const hold=checkinHold(ktxAt,now)
      check(!hold,hold,409)
      check(b.ktxAt===ktxAt&&b.riskConfirmed===true,'현장 사진 승인 여부와 교통비 증빙을 확인해 주세요.',409)
     }
     if(!practice&&marks.some(m=>m.receipt?.kind==='coach'||m.receipt?.kind==='transit'))
      check(b.busConfirmed===true&&b.generalConfirmed===true&&b.riskConfirmed===true,'판독 결과와 대중교통 증빙 원본을 대조해 주세요.',409)
     if(marks.some(m=>m.receipt?.kind==='parking'))
      check(b.parkingConfirmed===true,'교내 주차비 결제처, 행사일, 실결제액과 중복 여부를 확인해 주세요.',409)
     if(!practice&&cfg.date===ktxEvent&&marks.some(m=>m.receipt?.kind==='other'))
      check(b.generalConfirmed===true,'기타 증빙에 KTX·시외·고속버스·택시·주차비가 포함되지 않았는지 확인해 주세요.',409)
     check(await sql('SELECT 1 WHERE '+unrestricted('?'),r.student).first(),'신규 지원이 제한된 신청입니다.',409)
     if(!practice&&b.reviewedRefs!==undefined){
      const keys=await approvalKeys(b.reviewedRefs,marks.length)
      check(keys&&keys.some(Boolean),'사진에 보이는 결제 승인번호를 중복 없이 입력해 주세요.')
      for(const [i,m] of marks.entries()){
       if(!keys[i])continue
       check(!m.approvalKey||m.approvalKey===keys[i],'신청자가 입력한 승인번호와 일치하지 않습니다. 원본을 다시 대조하세요.',409)
       m.approvalKey=keys[i]
      }
      reviewedKeys=marks.map(m=>m.approvalKey)
      check(!reviewedKeys[0]||reviewedKeys[0]!==reviewedKeys[1],'같은 결제를 두 번 승인할 수 없습니다.',409)
      checkedScan=JSON.stringify(marks)
     }
     const safety=await approvalRisk(id)
     const {warnings,overlapsTaxi}=safety
     serial=safety.serial
     peers=JSON.stringify(safety.peers)
     if(!practice&&safety.safetyHold){
      const review=b.fraudReview,reason=reviewNote(review?.reason)
      check(safety.reviewToken,'이미 승인된 건과 구분되지 않거나 한 신청에 반복된 결제입니다. 원본과 기존 내역을 확인하세요.',409)
      check(review?.token===safety.reviewToken&&review.independent===true&&reason,'최신 중복 의심 내역·실결제액을 대조하고 별도 결제 확인 근거를 남겨 주세요.',409)
      decision=JSON.stringify({at:now,note:reason,duplicate:false})
     }else if(!practice)check(b.fraudReview===undefined,'대조 대상이 바뀌었습니다. 새로고침해 주세요.',409)
     overlap=Number(overlapsTaxi)
     // A previous admin tab can confirm other warnings without having seen
     // the taxi overlap. Require its explicit snapshot whenever it exists.
     check((b.taxiOverlap??false)===overlapsTaxi,'같은 방향의 개인 교통비와 조별 택시비의 중복 확인 상태가 바뀌었습니다. 새로고침 후 다시 검토해 주세요.',409)
     check(!warnings.length||b.riskConfirmed===true,'추가 확인 항목과 증빙 원본을 먼저 대조하세요.',409)
     if(warnings.length)riskAt=Date.now()
    }
    break;
   case 'cancel':
    check(student||admin);at('pending','ready','offered');next='cancelled';owner=null;email=null;break;
   case 'release':
    check(student||donor||admin);at('offered');next='ready';owner=null;email=null;break;
   case 'accept':{
    check(student&&b.consent===true);at('offered');
    if(b.useRegistered===true){
     check(!practice&&part&&user&&req.headers.has('x-ride-session')&&r.parent&&owner&&r.heldAccount,'이 연결에 사용할 수 있는 등록 계좌가 없어요.',409)
     payment=await authorizeHeldAccount(r.parent,user,r.heldAccount,id,owner)
     email=null;next='authorized';break
    }
    const account=str(b.account,30).replace(/[- ]/g,'');check(/^\d{7,20}$/.test(account),'계좌번호를 확인해 주세요.')
    // Older Workers must not be able to disclose a tracked account without recording it.
    payment='v2:'+await lock('v2:'+id+':'+owner,{bank:str(b.bank,24),account,holder:str(b.holder,32)})
    email=null;next='authorized';break}
   case 'reveal':{
    check(donor&&r.payment,'송금 정보를 볼 수 없습니다.',403);at('authorized')
    const tracked=r.payment.startsWith('v2:')
    const {bank,holder,account:number}=await unlock((tracked?'v2:':'')+id+':'+user,tracked?r.payment.slice(3):r.payment)
    const account={bank,holder,account:number}
    if(part){
     const opened=await openAccount({...r,parent:r.parent!},user)
     check(opened,'연결이 바뀌었거나 문제 확인 중입니다. 송금을 멈추고 내역을 확인해 주세요.',409)
     return json({...account,...opened})
    }
    // Older direct connections predate split funding and have no transfer deadline.
    // The disclosure and release share a conditional write. Never return plaintext
    // on a lost race. Repeated reads keep the original timestamp and payment rev.
    const revealed=await sql(`UPDATE requests
      SET accountOpenedAt=CASE WHEN accountOpenedAt=0 THEN ? ELSE accountOpenedAt END
      WHERE id=? AND rev=? AND state='authorized' AND donor=? AND payment=? AND ${eligibleClaim('requests')}`,
      Date.now(),id,r.rev,user,r.payment).run()
    check(revealed.meta.changes,'연결이 바뀌었거나 문제 확인 중입니다. 송금을 멈추고 내역을 확인해 주세요.',409)
    return json(account)
   }
   case 'send':check(donor);at('authorized');check(!r.payoutUntil,'계좌 확인 후 송금 여부를 알려 주세요.',409);next='sent';payment=null;break;
   case 'receive':check(student);at('sent','authorized','overdue');check(!r.payoutUntil,'후원자가 계좌를 아직 열지 않았어요.',409);next='done';payment=null;break;
   case 'report':
    check(student||donor||admin,'신고 권한이 없습니다.',403);at('authorized','overdue','sent')
    check(validReport(b),'신고 유형과 확인 항목을 선택하고 연락처·계좌·링크 없이 2~160자로 작성하세요.')
    next='hold';payment=null;break;
   case 'resolve':throw new Alert('신고 관리에서 양측의 답변을 확인하고 처리하세요.',409)
   case 'cleanup':requireAdmin();check(r.state!=='pending');await cleanup(r);return json({ok:true})
   default:throw new Alert('처리할 수 없는 작업입니다.')
  }
  if(next!=='ready'&&hasMatchMail(email))email=null
  const sender=owner&&['authorized','sent','hold'].includes(next)?r.sender||null:null

  const changed=Date.now(),notices=changeNotices(a,r,changed)
  if(a==='report')notices.push(recordDispute(b,r,student?'student':donor?'donor':'operator',changed))
  if(part){
   check(['accept','reveal','release','send','receive','report'].includes(a),'분할 후원 상태를 확인해 주세요.')
   const guardConsent=a==='accept'?" AND NOT "+pausedSql('parts.parent')+" AND EXISTS(SELECT 1 FROM requests r WHERE r.id=parts.parent AND "+eligibleClaim('r')+")":a==='send'?guardTransfer:''
   const change=owner?
    sql("UPDATE parts SET state=?,changed=?,note=?,payment=?,sender=?,heldAccount=NULL,payoutUntil=NULL,accountOpenedAt=CASE WHEN state='offered' THEN 0 ELSE accountOpenedAt END,reportedAt=COALESCE(?,reportedAt),expiresAt=NULL,rev=rev+1 WHERE id=? AND rev=? AND state=?"+guardDeadline+guardConsent,next,changed,note,payment,sender,a==='send'?changed:null,id,r.rev,r.state,changed,...(a==='send'?[changed]:[])):
    sql('DELETE FROM parts WHERE id=? AND rev=? AND state=?'+guardDeadline,id,r.rev,r.state,changed)
   // Keep the parent summary and the per-donor transition in one transaction.
   const result=await env.DB!.batch([change,...notices,parentUpdate(r.parent!,changed),...(a==='receive'?[syncTimeout(id,changed)]:[]),
    ...(a==='release'?[returnedOffer(r.parent!,changed)]:[])])
   if(!result[0].meta.changes&&a==='send'&&r.transferExpiresAt&&r.transferExpiresAt<=Date.now()){
    await settleTransfers()
    throw new Alert(overdueText,409,'overdue')
   }
   check(result[0].meta.changes,stale,409)
  }else{
   // The approval must still cover the same stored evidence and policy, and
   // the same student's approved mission, at the moment the row is released.
   const guardKtx=ktxAt===null?'':" AND EXISTS(SELECT 1 FROM ktx_missions k JOIN settings s ON s.id=1 AND s.date=k.event WHERE k.event=? AND k.student=requests.student AND k.state='approved' AND k.submitted=?)"
   const guardApproval=(a==='approve'||a==='accept'?' AND '+eligibleClaim('requests'):'')+(a==='approve'?`
   AND requests.scan IS ? AND ${unrestricted('requests.student')}
   ${checkedScan?`AND NOT EXISTS (SELECT 1 FROM requests old JOIN json_each(old.scan) photo
     WHERE old.id<>requests.id AND old.state NOT IN ('cancelled','rejected')
      AND json_extract(photo.value,'$.approvalKey') IN (?,?))`:''}
   AND NOT EXISTS (SELECT 1 FROM requests newer JOIN json_each(newer.scan) fresh JOIN json_each(requests.scan) original
    WHERE newer.rowid>? AND newer.state NOT IN ('cancelled','rejected') AND (
     json_extract(fresh.value,'$.kakaoRide')=json_extract(original.value,'$.kakaoRide')
     OR json_extract(fresh.value,'$.kakaoWindow')=json_extract(original.value,'$.kakaoWindow')
     OR (json_extract(fresh.value,'$.receipt.kind') IN ('ktx','coach','transit')
      AND json_extract(fresh.value,'$.receipt.kind')=json_extract(original.value,'$.receipt.kind'))
     OR (length(json_extract(original.value,'$.hash'))=16 AND (
      ${[1,5,9,13].map(i=>`substr(json_extract(fresh.value,'$.hash'),${i},4)=substr(json_extract(original.value,'$.hash'),${i},4)`).join(' OR ')}))))
   AND NOT EXISTS (SELECT 1 FROM json_each(?) peer LEFT JOIN requests x ON x.id=json_extract(peer.value,'$[0]')
    WHERE x.id IS NULL OR x.state IN ('cancelled','rejected') OR (x.state<>'pending')<>json_extract(peer.value,'$[1]'))
   AND (SELECT ${taxiOverlap} FROM requests r WHERE r.id=requests.id)=${overlap} AND NOT EXISTS (
    SELECT 1 FROM requests old JOIN json_each(old.scan) f JOIN json_each(requests.scan) n
    WHERE old.id<>requests.id AND old.state NOT IN ('cancelled','rejected','pending')
     AND (json_extract(f.value,'$.digest')=json_extract(n.value,'$.digest')
       OR json_extract(f.value,'$.approvalKey')=json_extract(n.value,'$.approvalKey')
       OR (json_extract(f.value,'$.kakaoRide')=json_extract(n.value,'$.kakaoRide')
        AND COALESCE(json_extract(f.value,'$.approvalKey')<>json_extract(n.value,'$.approvalKey'),0)=0))
   )`:'')
   const terminal=a==='closePartial'&&next==='unconfirmed'?"('done','unconfirmed')":"('done')"
   // A late report can arrive without changing the claim revision. Check it
   // in the same write that would free the receipt or close the shortfall.
   const guardLate=a==='cancel'||a==='closePartial'?' AND NOT '+openLateSql('requests.id'):''
   const scanValue=checkedScan?'?':'scan'
   const saveDecision=decision?`scan=json_set(${scanValue},'$[0].decision',json(?)),`:checkedScan?'scan=?,':''
   const change=sql(`UPDATE requests SET ${saveDecision}state=?,changed=?,note=?,payment=?,donor=?,email=?,sender=?,cheer=?,riskCheckedAt=COALESCE(?,riskCheckedAt),
    accountOpenedAt=CASE WHEN state='offered' AND ?='authorized' THEN 0 ELSE accountOpenedAt END,expiresAt=NULL,rev=rev+1
    WHERE id=? AND rev=? AND state=? AND NOT EXISTS(SELECT 1 FROM parts WHERE parent=requests.id AND state NOT IN ${terminal}) AND (?<>'cancelled' OR received=0)`+guardDeadline+guardApproval+guardKtx+guardLate,
    ...(checkedScan?[checkedScan]:[]),...(decision?[decision]:[]),next,changed,note,payment,owner,email,sender,owner?r.cheer||null:null,riskAt,next,id,r.rev,r.state,next,changed,
    ...(a==='approve'?[r.scan??null,...(checkedScan?[reviewedKeys[0]??null,reviewedKeys[1]??null]:[]),serial,peers]:[]),...(ktxAt===null?[]:[ktxEvent,ktxAt]))
   const [result]=await env.DB!.batch([change,...notices])
   if(!result.meta.changes&&checkedScan)throw new Alert('이미 사용된 승인번호이거나 검토 대상이 바뀌었습니다. 최신 결제 내역을 확인하세요.',409)
   if(!result.meta.changes&&guardLate)check(!await sql('SELECT 1 WHERE '+openLateSql('?'),id).first(),'기한이 지난 송금 신고를 먼저 확인하세요.',409)
   check(result.meta.changes,stale,409)
   if(r.proof){
    try{await cleanup(r)}
    catch{return json({ok:true,cleanupPending:true})}
   }
  }
  if(a==='report')await notify(a)
 }
 return json({ok:true})
 }catch(e){return error(e)}
}

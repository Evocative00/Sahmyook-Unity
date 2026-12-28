import {createHash} from 'node:crypto'
import type {RestrictionRecord} from './claim-restrictions'
import type {ReceiptAmount} from './receipt-amounts'
import {env} from 'cloudflare:workers'
import {noteSuccess} from './health-server'
import {enrollmentFormat,selectedFormat,type Evidence,type EnrollmentState,type MemberKind} from './data'
import {mailState} from './mail-server'
import {ProofUpload} from './proof-store'
import {decodeProofJpeg} from './proof-jpeg'
import {clearEvidence} from './proof-cleanup'
import {hasReviewCells} from './suwings-manual'
import {decodeSuwings,suwingsPng} from './suwings-png'
import {wingsHints,eligibleStudent,eligibleAccountWhere} from './eligibility-server'
import {isReviewReason} from './suwings-reasons'
import {busCheck} from './bus-claim'
import {kakaoCheck,type CheckedReceipt,type ReceiptReview} from './kakao-claim'
const q=(s:string,...args:unknown[])=>env.DB!.prepare(s).bind(...args)
const str=(x:unknown)=>typeof x==='string'?x.trim():''
const json=(error='',status=400)=>Response.json(error?{error}:{ok:true},{status:error?status:200,headers:{'Cache-Control':'no-store'}})
const random=()=>crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase()
const enc=new TextEncoder()
const hex=(data:ArrayBuffer)=>Array.from(new Uint8Array(data),x=>x.toString(16).padStart(2,'0')).join('')
async function fingerprint(input:Uint8Array<ArrayBuffer>){
 const secret=env.MAIL_KEY
 if(!secret)return ''
 const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
 return hex(await crypto.subtle.sign('HMAC',key,input))
}
export async function approvalKeys(raw:unknown,count:number){
 if(raw===undefined)return []
 if(!Array.isArray(raw)||raw.length!==count)return null
 const keys:(string|undefined)[]=[]
 for(const ref of raw){
  if(typeof ref!=='string'||ref.length>20)return null
  const code=ref.trim().toUpperCase()
  if(!code){keys.push(undefined);continue}
  if(!/^[A-Z0-9]{6,12}$/.test(code))return null
  const key=await fingerprint(enc.encode('receipt-approval:v1:'+code))
  if(!key||keys.includes(key))return null
  keys.push(key)
 }
 return keys
}
function studentFingerprint(no:string){
 return /^\d{10}$/.test(no)?fingerprint(enc.encode('enrollment:'+no)):''
}
export async function enrollmentState(user:string|null,admin:boolean):Promise<EnrollmentState>{
 const my=user?await q("SELECT state,CASE WHEN state='rejected' THEN note ELSE '' END note,kind FROM enrollments WHERE student=? AND (state<>'approved' OR "+eligibleStudent('?')+")",user,user).first<EnrollmentState>():null
 const data:EnrollmentState={...(my||{state:'none'}),format:enrollmentFormat}
 if(admin){
  // Use the same eligibility criteria as applications. Never list approved members.
  const [images,counts,reasons]=await env.DB!.batch<Record<string,unknown>>([
   q("SELECT id,state,updated,hint,note,kind FROM enrollments WHERE image IS NOT NULL ORDER BY updated"),
   q(`SELECT category, COUNT(*) AS n FROM (
     SELECT CASE
      WHEN en.id IS NULL THEN 'unsubmitted'
      WHEN ${eligibleAccountWhere} THEN CASE WHEN en.hint='suwings-auto' THEN 'automatic' ELSE 'manual' END
      WHEN en.kind='alumni' AND en.state='alumni' THEN 'alumni'
      WHEN en.state='pending' THEN CASE WHEN en.kind='alumni' THEN 'alumniPending' ELSE 'studentPending' END
      WHEN en.state='rejected' THEN 'rejected'
      ELSE 'legacy' END category
     FROM student_mail sm LEFT JOIN enrollments en ON en.student=sm.student
   ) GROUP BY category`),
   q('SELECT reason,hits FROM suwings_review_counts')
  ])
  data.queue=(images.results as unknown as Evidence[]).map(row=>{
   if(row.state!=='pending'||row.hint!=='suwings')return row
   return {...row,note:'',reason:isReviewReason(row.note)?row.note:undefined}
  })
  const byState=new Map(counts.results.map(r=>[r.category,Number(r.n)]))
  const count=(key:string)=>byState.get(key)??0
  data.breakdown={
   automatic:count('automatic'),manual:count('manual'),unsubmitted:count('unsubmitted'),
   studentPending:count('studentPending'),alumniPending:count('alumniPending'),
   rejected:count('rejected'),legacy:count('legacy')
  }
  data.approvedStudents=data.breakdown.automatic+data.breakdown.manual
  data.approvedAlumni=count('alumni')
  data.reviewReasons={}
  for(const {reason,hits} of reasons.results)if(isReviewReason(reason))data.reviewReasons[reason]=Number(hits)
 }
 return data
}
async function submitAlumni(b:Record<string,unknown>,user:string,now:number,notifyPending:()=>Promise<void>){
 const bytes=b.consent===true?decodeProofJpeg(str(b.image)):'size'
 if(bytes==='size')return json('졸업 증빙 사진과 동의 여부를 확인하세요.')
 if(bytes==='format')return json('증빙 사진 형식을 확인하세요.')
 // The existing one_alumni index guards against approval of the exact same
 // photo twice. Never use a number or a positive OCR hint from an old tab.
 const digest=await fingerprint(bytes)
 if(!digest)return json('이메일 인증 설정을 확인해 주세요.',503)
 const numberKey='document:'+digest
 const id=random(),upload=new ProofUpload('enrollment',id)
 const path=await upload.add(bytes)
 const hint=b.hint==='status'?'status':'manual'
 try{
  // Personal and school email holders share the same bounded diploma queue.
  const r=await upload.commit(q("INSERT INTO enrollments(id,student,numberKey,state,image,note,hint,updated,kind) SELECT ?,?,?,'pending',?,'',?,?,'alumni' FROM student_mail WHERE student=? AND account IS NOT NULL AND EXISTS(SELECT 1 FROM mail_service WHERE id=1 AND enabled=1) "+
   "AND (SELECT COUNT(*) FROM enrollments WHERE kind='alumni' AND state='pending')<100 "+
   "ON CONFLICT(student) DO UPDATE SET id=excluded.id,numberKey=excluded.numberKey,state='pending',image=excluded.image,note='',hint=excluded.hint,updated=excluded.updated,kind=excluded.kind WHERE enrollments.state='rejected' AND enrollments.image IS NULL",id,user,numberKey,path,hint,now,user))
  if(!r.meta.changes){await upload.cancel();return json('접수가 닫혔거나 이미 제출했거나 검토 대기가 많습니다. 새로고침한 뒤 잠시 후 다시 시도해 주세요.',409)}
 }catch(e){await upload.cancel();throw e}
 await notifyPending()
 return json()
}
export async function enrollAction(b:Record<string,unknown>,user:string|null,admin:boolean,notifyPending:()=>Promise<void>){
 const now=Date.now()
 if(b.action==='enroll'){
  if(!user)return json('먼저 이메일을 확인하세요.',403)
  const kind=b.kind===undefined?'student':b.kind
  if(kind!=='student'&&kind!=='alumni')return json('재학생과 동문 중에서 선택하세요.')
  const mail=await mailState(user,false)
  if(!mail.open||!mail.verified)return json('이메일 인증 및 접수 상태를 확인하세요.',403)
  if(kind==='student'&&!mail.school)return json('재학생 인증은 삼육대 학교 이메일 계정으로만 할 수 있습니다.',403)
  // A prior rejection may have committed while its DELETE was unavailable.
  // Clear only this account's old key before permitting a new submission.
  const previous=await q("SELECT id,image FROM enrollments WHERE student=? AND state='rejected' AND image IS NOT NULL",user)
   .first<{id:string;image:string}>()
  if(previous){
   try{await clearEvidence(previous)}
   catch{return json('이전 증빙 사진을 정리하고 있습니다. 잠시 후 다시 제출해 주세요.',503)}
  }
  if(kind==='alumni')return submitAlumni(b,user,now,notifyPending)
  // Older tabs post an entire JPEG. Never persist, forward or attempt to
  // recognize that file. The first two-cell client did not send a version.
  const selected=b.manualSelection===true
  if('image' in b||(selected?b.format!==selectedFormat:'format' in b&&b.format!==enrollmentFormat))
   return json('이전 인증 화면입니다. 브라우저에서 이 탭을 새로고침(F5)한 뒤 ‘수윙스 캡처 선택’을 눌러 주세요.')
  if(b.consent!==true||typeof b.number!=='string'||!/^\d{10}$/.test(b.number))
   return json('학번 10자리와 수윙스 인증 동의를 확인해 주세요.')
  const pixels=decodeSuwings(b.suwings)
  if(!pixels)return json('학번과 학적상태 두 칸을 받지 못했어요. ‘다시 선택’을 눌러 수윙스 원본 캡처를 선택해 주세요.')
  // Never accept a browser-supplied hint, OCR result or approval flag.
  const {inspectSuwings}=await import('./suwings-ocr')
  const reading=inspectSuwings(pixels)
  if(selected&&(b.cellsOnly!==true||!hasReviewCells(pixels)))
   return json('학번과 학적상태의 항목명과 값만 보이도록 범위를 다시 지정해 주세요.')
  if(!selected&&reading.state==='invalid')return json('수윙스 학적정보조회에서 학번과 학적상태가 보이도록 다시 캡처해 주세요.')
  if(reading.state==='ineligible')return json('수윙스 학적상태가 ‘재학’인 학생만 지원받을 수 있습니다.',403)
  if(reading.number&&reading.number!==b.number)return json('수윙스에 표시된 학번과 입력한 학번이 다릅니다. 학번을 확인해 주세요.')
  // A manual selection can only request review, even if its OCR is perfect.
  const approved=!selected&&reading.state==='approved'&&reading.number===b.number
  if(!selected&&!approved&&reading.state!=='review')return json('수윙스 학적정보조회 화면을 다시 캡처해 주세요.')
  const numberKey=await studentFingerprint(b.number)
  if(!numberKey)return json('학교 이메일 인증 설정을 확인해 주세요.',503)
  const state=approved?'approved':'pending',hint=approved?'suwings-auto':'suwings'
  const id=random(),upload=new ProofUpload('enrollment',id)
  const path=approved?null:await upload.add(suwingsPng(pixels),'png')
  try{
   // Re-check registration at write time. The one_enrollment unique index
   // arbitrates simultaneous automatic and manual approvals for one number.
   // The temporary review note is replaced on approval/rejection. Only a
   // fixed category count survives, with no student or submission identifier.
   const reason=selected?'position':reading.state==='review'?reading.reason:''
   const increment=reason?q(`INSERT INTO suwings_review_counts(reason,hits)
     SELECT ?,1 WHERE changes()=1 ON CONFLICT(reason) DO UPDATE SET hits=hits+1`,reason):undefined
   const r=await upload.commit(q("INSERT INTO enrollments(id,student,numberKey,state,image,note,hint,updated,kind) SELECT ?,?,?,?,?,?,?,?,'student' FROM student_mail WHERE student=? AND account IS NOT NULL AND school=1 AND EXISTS(SELECT 1 FROM mail_service WHERE id=1 AND enabled=1) "+
    "ON CONFLICT(student) DO UPDATE SET id=excluded.id,numberKey=excluded.numberKey,state=excluded.state,image=excluded.image,note=excluded.note,hint=excluded.hint,updated=excluded.updated,kind=excluded.kind "+
    "WHERE enrollments.image IS NULL AND (enrollments.state='rejected' OR (enrollments.state='approved' AND enrollments.kind='student' AND enrollments.hint NOT IN "+wingsHints+"))",id,user,numberKey,state,path,reason,hint,now,user),increment)
   if(!r.meta.changes){await upload.cancel();return json('접수가 닫혔거나 이미 제출한 증빙입니다. 새로고침해 주세요.',409)}
  }catch(e){
   await upload.cancel()
   if(/UNIQUE constraint.*enrollments\.numberKey/i.test(String(e)))return json('이미 승인한 학번입니다. 본인 학번이라면 운영자에게 문의해 주세요.',409)
   throw e
  }
  noteSuccess(approved?'auto':'manual',now)
  if(!approved)await notifyPending()
  return Response.json({ok:true,state},{headers:{'Cache-Control':'private, no-store'}})
 }
 if(!admin)return json('운영자 전용입니다.',403)
 const id=str(b.id)
 const row=await q('SELECT state,image,numberKey,hint,kind FROM enrollments WHERE id=?',id).first<{state:string;image:string;numberKey:string;hint:string;kind:MemberKind}>()
 if(!row?.image)return json('이미 처리한 증빙입니다.',409)
 if(b.action==='enrollClean'){
  if(row.state==='pending')return json('먼저 검토를 완료하세요.')
 }else{
  if(!['enrollApprove','enrollReject'].includes(str(b.action)))return json('작업을 확인하세요.')
  const approve=b.action==='enrollApprove',graduating=approve&&row.kind==='alumni',note=approve?'':str(b.note)
  if(approve&&!graduating){
   if(row.hint!=='suwings')return json('이전 방식의 증빙은 승인할 수 없습니다. 수윙스 학적정보조회 화면으로 재제출을 요청하세요.',409)
   if(b.academicStatus!=='재학')return json('학적상태 칸에서 ‘재학’을 확인해야만 승인할 수 있습니다.')
   if(!row.numberKey||row.numberKey!==await studentFingerprint(str(b.number)))return json('제출한 번호와 다릅니다. 증빙을 확인하세요.')
  }
  if(!approve&&(!note||note.length>120))return json('보완 요청 사유를 작성하세요.')
  // Every confirmed passenger must stay eligible through settlement, including cancellation and reapplication.
  const fareOpen="EXISTS(SELECT 1 FROM taxi_settlements s WHERE (s.leader=enrollments.student OR EXISTS("+
   "SELECT 1 FROM taxi_passengers p WHERE p.settlement=s.id AND p.student=enrollments.student)) AND (s.confirmed=0 OR NOT EXISTS("+
   "SELECT 1 FROM requests r WHERE r.settlement=s.id AND r.student=s.leader AND r.state IN ('done','partial'))))"
  try{
   const guard=!approve?"":graduating?" AND NOT "+fareOpen:
    " AND kind='student' AND hint='suwings' AND EXISTS(SELECT 1 FROM student_mail sm WHERE sm.student=enrollments.student AND sm.account IS NOT NULL AND sm.school=1)"
   const r=await q("UPDATE enrollments SET state=?,updated=?,note=? WHERE id=? AND state='pending' AND kind=?"+guard,approve?graduating?'alumni':'approved':'rejected',now,note,id,row.kind).run()
   if(!r.meta.changes){
    if(graduating&&await q("SELECT 1 FROM enrollments WHERE id=? AND state='pending' AND "+fareOpen,id).first())
     return json('택시 조 대표와 출발이 확정된 동승자는 공동 택시비 전액 수령 확인 또는 일부 수령 마감 후 동문으로 승인할 수 있습니다. 출발 확정 전에는 대표를 해제해 주세요.',409)
    return json('다른 화면에서 검토했습니다.',409)
   }
  }catch(e){
   if(/UNIQUE constraint/.test(String(e)))return json(graduating?'이미 승인한 동문 인증과 중복됩니다. 기존 인증을 확인하세요.':'이미 승인한 번호입니다. 중복 여부를 확인하세요.',409)
   throw e
  }
 }
 try{await clearEvidence({id,image:row.image})}
 catch{return Response.json({ok:true,cleanupPending:true},{headers:{'Cache-Control':'private, no-store'}})}
 return json()
}

const flags={unpaid:'미결제·취소 문구',estimate:'예상 요금 가능성',amount:'신청액과 영수증 금액 대조 필요',unclear:'결제 내역 확인 필요',unreadable:'직접 판독 필요',duplicate:'같은 사진 반복'}
// checkinEvent is assigned by the apply handler after validating the whole claim.
// Client-supplied scan metadata may contribute only a hash and known warning flags.
type ImageMark={
 approvalKey?:string;allocation?:ReceiptAmount;restriction?:RestrictionRecord
 decision?:{at:number;note:string;duplicate:boolean}
 digest:string;hash:string;checks:string[];practiceTrip?:string;receipt?:ReceiptReview;kakaoRide?:string;kakaoWindow?:string;checkinEvent?:string}
export async function mark(buf:Uint8Array<ArrayBuffer>,entry?:{hash?:string;flags?:string[]},claim?:CheckedReceipt):Promise<ImageMark>{
 const digest=hex(await crypto.subtle.digest('SHA-256',buf))
 const hash=/^[a-f0-9]{16}$/.test(str(entry?.hash))?str(entry?.hash):''
 const checks:string[]=entry&&Array.isArray(entry.flags)?Object.entries(flags).filter(([k])=>entry.flags?.includes(k)).map(([,desc])=>desc):[flags.unreadable]
 if(!hash&&!checks.includes(flags.unreadable))checks.push(flags.unreadable)
 const mark:ImageMark={digest,hash,checks}
 if(claim){
  mark.receipt=claim.receipt
  if(claim.comparison){
   // Compare a ride with a revised fare without keeping the actual timestamps.
   const window=claim.comparison.slice(0,claim.comparison.lastIndexOf('/'))
   mark.kakaoRide=await fingerprint(enc.encode('kakao-ride:'+claim.comparison))||undefined
   mark.kakaoWindow=await fingerprint(enc.encode('kakao-window:'+window))||undefined
  }
 }
 return mark
}
export function parseScan(scan?:string|null):ImageMark[]{return scan?JSON.parse(scan):[]}
const bits=[0,1,1,2,1,2,2,3,1,2,2,3,2,3,3,4]
function similar(a:string,b:string,maxDifferences=3){
 if(!a||!b)return false
 let differences=0
 for(let i=0;i<16;i++){differences+=bits[parseInt(a[i],16)^parseInt(b[i],16)];if(differences>maxDifferences)return false}
 return true
}
// Looser image similarity is a review hint only when both ride times also
// agree on the same day. An identical template alone is not sufficient.
function revisedFare(a:ImageMark,b:ImageMark){
 return !!a.kakaoWindow&&a.kakaoWindow===b.kakaoWindow&&a.kakaoRide!==b.kakaoRide&&similar(a.hash,b.hash,8)
}
// Timetables and image similarity are hints. Several riders may buy separate
// tickets for the same departure. Do not store stop addresses or raw OCR.
function journeys(m:ImageMark){
 const r=m.receipt
 if(r?.kind==='ktx')return [['ktx',r.station,r.direction,r.date,r.time,r.amount].join('/')]
 if(r?.kind!=='coach'&&r?.kind!=='transit')return []
 const seen=new Set<string>()
 const add=(date:string,time:string,fare:number)=>{
  if(date&&time&&fare>0)seen.add([r.kind,date,time,fare].join('/'))
 }
 add(r.date,r.time,r.inbound+r.outbound)
 add(r.reading.date,r.reading.time,r.reading.amount||r.inbound+r.outbound)
 return [...seen]
}
function compare(a:ImageMark,b:ImageMark,self:boolean,committed:boolean){
 if(a.digest===b.digest)return {reason:self?'동일한 사진 반복':'동일한 사진',block:true}
 if(a.approvalKey&&a.approvalKey===b.approvalKey)return {reason:'같은 결제 승인번호',block:true}
 if(a.kakaoRide&&a.kakaoRide===b.kakaoRide){
  const distinct=a.approvalKey&&b.approvalKey&&a.approvalKey!==b.approvalKey
  return {reason:self?'카카오 T 이용 시각과 금액이 같은 사진 두 장':'카카오 T 이용 시각·금액 일치',
   block:(self||committed)&&!distinct}
 }
 if(revisedFare(a,b))return {reason:'카카오 T 운행 시각 일치 · 사진 유사 · 결제 금액 차이 확인'}
 if(a.kakaoWindow&&a.kakaoWindow===b.kakaoWindow)return {reason:'카카오 T 운행 시각 일치 · 결제 금액 차이 확인'}
 if(journeys(a).some(key=>journeys(b).includes(key)))return {reason:a.receipt?.kind==='ktx'?'KTX 역·방향·일시·금액 일치':'대중교통 이용 일시·금액 일치'}
 if(similar(b.hash,a.hash))return {reason:self?'비슷한 사진 두 장':'비슷한 사진'}
}

// Four 16-bit bands provide candidates for distance <= 3: at least one band must agree.
type Candidate={id:string;mark:ImageMark;committed:boolean}
export function receiptIndex(rows:{id:string;scan?:string|null;state:string}[]){
 const byKey=new Map<string,Candidate[]>()
 const keys=(m:ImageMark)=>['file:'+m.digest,...journeys(m),...(m.approvalKey?['ref:'+m.approvalKey]:[]),
  ...(m.kakaoRide?['ride:'+m.kakaoRide]:[]),...(m.kakaoWindow?['window:'+m.kakaoWindow]:[]),
  ...(m.hash?[0,4,8,12].map(i=>i+':'+m.hash.slice(i,i+4)):[])]
 for(const row of rows){
  if(!row.scan||row.state==='cancelled'||row.state==='rejected')continue
  for(const mark of parseScan(row.scan)){
   const entry={id:row.id,mark,committed:row.state!=='pending'}
   for(const key of keys(mark)){
    const list=byKey.get(key)||[]
    list.push(entry);byKey.set(key,list)
   }
  }
 }
 return (id:string,scan?:string|null,overlap?:number)=>{
  const marks=parseScan(scan)
  const out=new Set<string>(),reasons=new Set<string>()
  const related=new Map<string,{id:string;reason:string;committed:boolean}>()
  let blocked=false
  if(!marks.length)out.add('기존 신청 · 직접 검토')
  if(overlap)reasons.add('합승 참여자의 같은 방향 개인 교통비와 조별 택시비 중복 여부 확인')
  for(const [i,m] of marks.entries()){
   if(m.receipt?.kind==='kakao')out.add(kakaoCheck)
   if(m.receipt?.kind==='transit'||m.receipt?.kind==='coach'){
    out.add(busCheck)
    if(m.receipt.level==='alert')reasons.add('대중교통 판독 경고 · 결제 내역과 실제 부담액 확인')
   }
   for(const c of m.checks){
    out.add(c)
    if([flags.unpaid,flags.estimate,flags.amount,flags.duplicate].includes(c))reasons.add(c)
   }
   if(m.allocation?.unverified)reasons.add('영수증별 금액을 구분할 수 없어 수동 합산 필요')
   if(m.allocation?.mismatch)reasons.add('영수증 '+(i+1)+'의 판독 금액과 신청액 불일치')
   const record=(other:string,mark:ImageMark,committed:boolean)=>{
    const match=compare(m,mark,id===other,committed)
    if(!match)return
    if(match.block)blocked=true
    related.set(other+'/'+match.reason,{id:other,reason:match.reason,committed})
   }
   for(const other of marks.slice(0,i))record(id,other,false)
   const candidates=new Set<Candidate>()
   for(const key of keys(m))for(const row of byKey.get(key)||[])if(row.id!==id)candidates.add(row)
   for(const row of candidates)record(row.id,row.mark,row.committed)
  }
  const all=[...related.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([,entry])=>entry)
  const duplicates=all.slice(0,25).map(({id,reason})=>({id,reason}))
  for(const item of duplicates)if(out.size<10)out.add(item.reason+(item.id===id?'':' · '+item.id))
  if(all.length)reasons.add('중복 의심 증빙 '+all.length+'건 · 결제 건별 대조 필요'+(all.length>25?' (25건 표시)':''))
  if(all.some(x=>x.reason.startsWith('카카오 T 이용 시각')))reasons.add('같은 시각·금액의 별도 택시는 양쪽 승인번호가 모두 필요합니다. 첫 승인 전 원본 번호를 확인하세요.')
  if(blocked)reasons.add('이미 승인된 건과 구분되지 않거나 한 신청 안에서 반복된 결제입니다. 중복이면 반려하고 오탐은 운영 문의로 확인하세요.')
  for(const reason of reasons)out.add(reason)
  const safetyReasons=[...reasons],safetyHold=!!reasons.size
  // This is a stale-view check, not an authorisation credential. Recomputed at approval.
  const reviewToken=safetyHold&&!blocked?createHash('sha256').update(JSON.stringify([id,safetyReasons,all])).digest('hex'):undefined
  return {warnings:[...out],duplicates,safetyHold,safetyReasons,reviewToken,
   peers:all.filter(x=>x.id!==id).map(x=>[x.id,+x.committed])}
 }
}

// A transfer and a shared taxi on the same leg may both be legitimate. Flag for review.
export const taxiOverlap=`EXISTS(
 SELECT 1 FROM taxi_passengers tp JOIN requests x ON x.settlement=tp.settlement
 WHERE r.settlement IS NULL AND tp.student=r.student AND x.state NOT IN ('rejected','cancelled')
  AND ((r.inbound>0 AND x.inbound>0) OR (r.outbound>0 AND x.outbound>0))
 UNION ALL
 SELECT 1 FROM taxi_passengers tp JOIN requests x ON x.student=tp.student
 WHERE tp.settlement=r.settlement AND x.settlement IS NULL AND x.state NOT IN ('rejected','cancelled')
  AND ((r.inbound>0 AND x.inbound>0) OR (r.outbound>0 AND x.outbound>0))
 )`

export async function approvalRisk(id:string){
 const rows=(await q("SELECT rowid AS serial,id,scan,state,CASE WHEN id=? THEN "+taxiOverlap+" ELSE 0 END overlap FROM requests r WHERE state NOT IN ('rejected','cancelled') AND student NOT LIKE 'archived:%'",id).all<{serial:number;id:string;scan:string|null;state:string;overlap:number}>()).results
 const item=rows.find(r=>r.id===id)
 return {...receiptIndex(rows)(id,item?.scan,item?.overlap),overlapsTaxi:!!item?.overlap,
  serial:rows.reduce((n,r)=>Math.max(n,r.serial),0)}
}

// Don't return other applicants' IDs or read the entire evidence table on
// every student refresh. Check a pending applicant's strong taxi key only.
export async function matchingTaxi(id:string,marks:ImageMark[]){
 const keys=marks.map(m=>m.kakaoRide).filter(Boolean)
 if(!keys.length)return false
 return !!await q(`SELECT 1 FROM requests r JOIN json_each(r.scan) f
  WHERE r.id<>? AND r.state NOT IN ('cancelled','rejected')
   AND json_extract(f.value,'$.kakaoRide') IN (?,?) LIMIT 1`,id,keys[0],keys[1]??null).first()
}

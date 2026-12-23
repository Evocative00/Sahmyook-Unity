import {env} from 'cloudflare:workers'
import {enrollmentFormat,type Evidence,type EnrollmentState} from './data'
import {mailState} from './mail-server'
import {ProofUpload,deleteProofs} from './proof-store'
import {inspectSuwings} from './suwings-ocr'
import {decodeSuwings,suwingsPng} from './suwings-png'
import {wingsHints,eligibleStudent} from './eligibility-server'
const q=(s:string,...args:unknown[])=>env.DB!.prepare(s).bind(...args)
const str=(x:unknown)=>typeof x==='string'?x.trim():''
const json=(error='',status=400)=>Response.json(error?{error}:{ok:true},{status:error?status:200,headers:{'Cache-Control':'no-store'}})
const random=()=>crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase()
const enc=new TextEncoder()
const hex=(data:ArrayBuffer)=>Array.from(new Uint8Array(data),x=>x.toString(16).padStart(2,'0')).join('')
async function fingerprint(no:string){
 const secret=env.MAIL_KEY
 if(!secret||!/^\d{10}$/.test(no))return ''
 const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
 return hex(await crypto.subtle.sign('HMAC',key,enc.encode('enrollment:'+no)))
}
export async function enrollmentState(user:string|null,admin:boolean):Promise<EnrollmentState>{
 const my=user?await q("SELECT state,note FROM enrollments WHERE student=? AND (state<>'approved' OR "+eligibleStudent('?')+")",user,user).first<EnrollmentState>():null
 const data:EnrollmentState={...(my||{state:'none'}),format:enrollmentFormat}
 if(admin)data.queue=(await q("SELECT id,state,updated,hint,note FROM enrollments WHERE image IS NOT NULL ORDER BY updated").all<Evidence>()).results
 return data
}
export async function enrollAction(b:Record<string,unknown>,user:string|null,admin:boolean,notifyPending:()=>Promise<void>){
 const now=Date.now()
 if(b.action==='enroll'){
  if(!user)return json('먼저 학교 메일을 확인하세요.',403)
  const mail=await mailState(user,false)
  if(!mail.open||!mail.verified)return json('학교 메일 인증 및 접수 상태를 확인하세요.',403)
  // Older tabs post an entire JPEG. Never persist, forward or attempt to
  // recognize that file. The first two-cell client did not send a version.
  if('image' in b||('format' in b&&b.format!==enrollmentFormat))
   return json('이전 인증 화면입니다. 브라우저에서 이 탭을 새로고침(F5)한 뒤 ‘수윙스 캡처 선택’을 눌러 주세요.')
  if(b.consent!==true||typeof b.number!=='string'||!/^\d{10}$/.test(b.number))
   return json('학번 10자리와 수윙스 인증 동의를 확인해 주세요.')
  const pixels=decodeSuwings(b.suwings)
  if(!pixels)return json('학번과 학적상태 두 칸을 받지 못했어요. ‘다시 선택’을 눌러 수윙스 원본 캡처를 선택해 주세요.')
  // Never accept a browser-supplied hint, OCR result or approval flag.
  const reading=inspectSuwings(pixels)
  if(reading.state==='invalid')return json('수윙스 학적정보조회에서 학번과 학적상태가 보이도록 다시 캡처해 주세요.')
  if(reading.state==='ineligible')return json('수윙스 학적상태가 ‘재학’인 학생만 지원받을 수 있습니다.',403)
  if(reading.number&&reading.number!==b.number)return json('수윙스에 표시된 학번과 입력한 학번이 다릅니다. 학번을 확인해 주세요.')
  const approved=reading.state==='approved'&&reading.number===b.number
  if(!approved&&reading.state!=='review')return json('수윙스 학적정보조회 화면을 다시 캡처해 주세요.')
  const numberKey=await fingerprint(b.number)
  if(!numberKey)return json('학교 이메일 인증 설정을 확인해 주세요.',503)
  const state=approved?'approved':'pending',hint=approved?'suwings-auto':'suwings'
  const id=random(),upload=new ProofUpload('enrollment',id)
  const path=approved?null:await upload.add(suwingsPng(pixels),'png')
  try{
   // Re-check registration at write time. The one_enrollment unique index
   // arbitrates simultaneous automatic and manual approvals for one number.
   const r=await upload.commit(q("INSERT INTO enrollments(id,student,numberKey,state,image,note,hint,updated) SELECT ?,?,?,?,?,'',?,? FROM student_mail WHERE student=? AND account IS NOT NULL AND EXISTS(SELECT 1 FROM mail_service WHERE id=1 AND enabled=1) "+
    "ON CONFLICT(student) DO UPDATE SET id=excluded.id,numberKey=excluded.numberKey,state=excluded.state,image=excluded.image,note='',hint=excluded.hint,updated=excluded.updated "+
    "WHERE enrollments.image IS NULL AND (enrollments.state='rejected' OR (enrollments.state='approved' AND enrollments.hint NOT IN "+wingsHints+"))",id,user,numberKey,state,path,hint,now,user))
   if(!r.meta.changes){await upload.cancel();return json('접수가 닫혔거나 이미 제출한 증빙입니다. 새로고침해 주세요.',409)}
  }catch(e){
   await upload.cancel()
   if(/UNIQUE constraint.*enrollments\.numberKey/i.test(String(e)))return json('이미 승인한 학번입니다. 본인 학번이라면 운영자에게 문의해 주세요.',409)
   throw e
  }
  if(!approved)await notifyPending()
  return Response.json({ok:true,state},{headers:{'Cache-Control':'private, no-store'}})
 }
 if(!admin)return json('운영자 전용입니다.',403)
 const id=str(b.id)
 const row=await q('SELECT state,image,numberKey,hint FROM enrollments WHERE id=?',id).first<{state:string;image:string;numberKey:string;hint:string}>()
 if(!row?.image)return json('이미 처리한 증빙입니다.',409)
 if(b.action==='enrollClean'){
  if(row.state==='pending')return json('먼저 검토를 완료하세요.')
 }else{
  if(!['enrollApprove','enrollReject'].includes(str(b.action)))return json('작업을 확인하세요.')
  const approve=b.action==='enrollApprove',note=approve?'':str(b.note)
  if(approve&&row.hint!=='suwings')return json('이전 방식의 증빙은 승인할 수 없습니다. 수윙스 학적정보조회 화면으로 재제출을 요청하세요.',409)
  if(approve&&b.academicStatus!=='재학')return json('학적상태 칸에서 ‘재학’을 확인해야만 승인할 수 있습니다.')
  if(approve&&(!/^\d{10}$/.test(str(b.number))||row.numberKey!==await fingerprint(str(b.number))))return json('제출한 학번과 다릅니다. 증빙을 확인하세요.')
  if(!approve&&(!note||note.length>120))return json('보완 요청 사유를 작성하세요.')
  try{
   const guard=approve?" AND hint='suwings' AND EXISTS(SELECT 1 FROM student_mail sm WHERE sm.student=enrollments.student AND sm.account IS NOT NULL)":""
   const r=await q("UPDATE enrollments SET state=?,updated=?,note=? WHERE id=? AND state='pending'"+guard,approve?'approved':'rejected',now,note,id).run()
   if(!r.meta.changes)return json('다른 화면에서 검토했습니다.',409)
  }catch(e){if(/UNIQUE constraint/.test(String(e)))return json('이미 승인한 학번입니다. 중복 여부를 확인하세요.',409);throw e}
 }
 await deleteProofs([row.image],q("UPDATE enrollments SET image=NULL WHERE id=? AND state<>'pending'",id))
 return json()
}

const flags={unpaid:'미결제·취소 문구',estimate:'예상 요금 가능성',amount:'신청액과 영수증 금액 대조 필요',unclear:'결제 내역 확인 필요',unreadable:'직접 판독 필요',duplicate:'같은 사진 반복'}
type ImageMark={digest:string;hash:string;checks:string[]}
export async function mark(buf:Uint8Array<ArrayBuffer>,entry?:{hash?:string;flags?:string[]}):Promise<ImageMark>{
 const digest=hex(await crypto.subtle.digest('SHA-256',buf))
 const hash=/^[a-f0-9]{16}$/.test(str(entry?.hash))?str(entry?.hash):''
 const checks:string[]=entry&&Array.isArray(entry.flags)?Object.entries(flags).filter(([k])=>entry.flags?.includes(k)).map(([,desc])=>desc):[flags.unreadable]
 if(!hash&&!checks.includes(flags.unreadable))checks.push(flags.unreadable)
 return {digest,hash,checks}
}
export function parseScan(scan?:string|null):ImageMark[]{return scan?JSON.parse(scan):[]}
const bits=[0,1,1,2,1,2,2,3,1,2,2,3,2,3,3,4]
function similar(a:string,b:string){
 if(!a||!b)return false
 let differences=0
 for(let i=0;i<16;i++){differences+=bits[parseInt(a[i],16)^parseInt(b[i],16)];if(differences>3)return false}
 return true
}
// Four 16-bit bands provide candidates for distance <= 3: at least one band must agree.
// Only the server digest is authoritative. Browser OCR and perceptual hashes are hints.
type Candidate={id:string;mark:ImageMark}
export function receiptIndex(rows:{id:string;scan?:string|null;state:string}[]){
 const byKey=new Map<string,Candidate[]>()
 const keys=(m:ImageMark)=>['file:'+m.digest,...(m.hash?[0,4,8,12].map(i=>i+':'+m.hash.slice(i,i+4)):[])]
 for(const row of rows){
  if(!row.scan||row.state==='cancelled'||row.state==='rejected')continue
  for(const mark of parseScan(row.scan)){
   for(const key of keys(mark)){
    const list=byKey.get(key)||[]
    list.push({id:row.id,mark});byKey.set(key,list)
   }
  }
 }
 return (id:string,scan?:string|null,overlap?:number)=>{
  const marks=parseScan(scan)
  const out=new Set<string>()
  if(!marks.length)out.add('기존 신청 · 직접 검토')
  if(overlap)out.add('합승 참여자의 개인 귀갓길 비용과 조별 택시비 중복 여부 확인')
  for(const [i,m] of marks.entries()){
   for(const c of m.checks)out.add(c)
   for(const other of marks.slice(0,i)){
    if(other.digest===m.digest)out.add('동일한 사진 반복')
    else if(similar(other.hash,m.hash))out.add('비슷한 사진 두 장')
   }
   for(const key of keys(m)){
    for(const row of byKey.get(key)||[]){
     if(out.size>=9)break
     if(row.id===id)continue
     if(row.mark.digest===m.digest)out.add('동일한 사진 · '+row.id)
     else if(similar(row.mark.hash,m.hash))out.add('비슷한 사진 · '+row.id)
    }
   }
  }
  return [...out]
 }
}

// Both a personal return trip and a group receipt can be legitimate. Flag, never auto-deny.
export const taxiOverlap=`CASE WHEN r.outbound>0 THEN EXISTS(
 SELECT 1 FROM taxi_passengers tp JOIN requests x ON x.settlement=tp.settlement
 WHERE r.settlement IS NULL AND tp.student=r.student AND x.state NOT IN ('rejected','cancelled')
 UNION ALL
 SELECT 1 FROM taxi_passengers tp JOIN requests x ON x.student=tp.student
 WHERE tp.settlement=r.settlement AND x.settlement IS NULL AND x.outbound>0 AND x.state NOT IN ('rejected','cancelled')
 ) ELSE 0 END`

export async function approvalRisk(id:string){
 const rows=(await q("SELECT id,scan,state,CASE WHEN id=? THEN "+taxiOverlap+" ELSE 0 END overlap FROM requests r WHERE state NOT IN ('rejected','cancelled') AND student NOT LIKE 'archived:%'",id).all<{id:string;scan:string|null;state:string;overlap:number}>()).results
 const item=rows.find(r=>r.id===id)
 return receiptIndex(rows)(id,item?.scan,item?.overlap)
}

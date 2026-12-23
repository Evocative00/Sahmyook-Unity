import {env} from 'cloudflare:workers'
import type {Evidence,EnrollmentState,MemberKind} from './data'
import {mailState} from './mail-server'
import {ProofUpload,deleteProofs} from './proof-store'
const q=(s:string,...args:unknown[])=>env.DB!.prepare(s).bind(...args)
const str=(x:unknown)=>typeof x==='string'?x.trim():''
const json=(error='',status=400)=>Response.json(error?{error}:{ok:true},{status:error?status:200,headers:{'Cache-Control':'no-store'}})
const random=()=>crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase()
const enc=new TextEncoder()
const hex=(data:ArrayBuffer)=>Array.from(new Uint8Array(data),x=>x.toString(16).padStart(2,'0')).join('')
async function fingerprint(no:string,kind:MemberKind){
 const secret=env.MAIL_KEY
 if(!secret||!/^\d{6,14}$/.test(no))return ''
 const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
 return hex(await crypto.subtle.sign('HMAC',key,enc.encode((kind==='alumni'?'alumni:':'enrollment:')+no)))
}
export async function enrollmentState(user:string|null,admin:boolean):Promise<EnrollmentState>{
 const my=user?await q("SELECT state,note,kind FROM enrollments WHERE student=?",user).first<EnrollmentState>():null
 const data:EnrollmentState=my||{state:'none'}
 if(admin)data.queue=(await q("SELECT id,state,updated,hint,note,kind FROM enrollments WHERE image IS NOT NULL ORDER BY updated").all<Evidence>()).results
 return data
}
export async function enrollAction(b:Record<string,unknown>,user:string|null,admin:boolean){
 const now=Date.now()
 if(b.action==='enroll'){
  if(!user)return json('먼저 이메일을 확인하세요.',403)
  const kind=b.kind===undefined?'student':b.kind
  if(kind!=='student'&&kind!=='alumni')return json('재학생과 동문 중에서 선택하세요.')
  const mail=await mailState(user,false)
  if(!mail.open||!mail.verified)return json('이메일 인증 및 접수 상태를 확인하세요.',403)
  if(kind==='student'&&!mail.school)return json('재학생 인증은 삼육대 학교 이메일 계정으로만 할 수 있습니다.',403)
  const numberKey=await fingerprint(str(b.number),kind)
  const photo=str(b.image)
  if(!numberKey||b.consent!==true||!photo.startsWith('data:image/jpeg;base64,')||photo.length>=2200000)return json('번호와 증빙 사진, 동의 여부를 확인하세요.')
  const bytes=Uint8Array.from(atob(photo.slice(23)),c=>c.charCodeAt(0))
  if(bytes[0]!==255||bytes[1]!==216||bytes.at(-1)!==217||bytes.at(-2)!==255)return json('증빙 사진 형식을 확인하세요.')
  const id=random(),upload=new ProofUpload('enrollment',id)
  const path=await upload.add(bytes)
  const hint=['status','match'].includes(str(b.hint))?str(b.hint):'manual'
  try{
   // Re-check the opening at the database write.
   const r=await upload.commit(q("INSERT INTO enrollments(id,student,numberKey,state,image,note,hint,updated,kind) SELECT ?,?,?,'pending',?,'',?,?,? FROM student_mail WHERE student=? AND (school=1 OR ?='alumni') AND EXISTS(SELECT 1 FROM mail_service WHERE id=1 AND enabled=1) "+
    // Anyone with an email address can reach the alumni form. Keep it from filling the shared proof storage.
    "AND (?<>'alumni' OR (SELECT COUNT(*) FROM enrollments WHERE kind='alumni' AND state='pending')<100) "+
    "ON CONFLICT(student) DO UPDATE SET id=excluded.id,numberKey=excluded.numberKey,state='pending',image=excluded.image,note='',hint=excluded.hint,updated=excluded.updated,kind=excluded.kind WHERE enrollments.state='rejected' AND enrollments.image IS NULL",id,user,numberKey,path,hint,now,kind,user,kind,kind))
   if(!r.meta.changes){await upload.cancel();return json(kind==='alumni'?'접수가 닫혔거나 이미 제출했거나 검토 대기가 많습니다. 새로고침한 뒤 잠시 후 다시 시도해 주세요.':'접수가 닫혔거나 이미 제출한 증빙입니다. 새로고침해 주세요.',409)}
  }catch(e){await upload.cancel();throw e}
  return json()
 }
 if(!admin)return json('운영자 전용입니다.',403)
 const id=str(b.id)
 const row=await q('SELECT state,image,numberKey,kind FROM enrollments WHERE id=?',id).first<{state:string;image:string;numberKey:string;kind:MemberKind}>()
 if(!row?.image)return json('이미 처리한 증빙입니다.',409)
 if(b.action==='enrollClean'){
  if(row.state==='pending')return json('먼저 검토를 완료하세요.')
 }else{
  if(!['enrollApprove','enrollReject'].includes(str(b.action)))return json('작업을 확인하세요.')
  const approve=b.action==='enrollApprove',graduating=approve&&row.kind==='alumni',note=approve?'':str(b.note)
  if(approve&&row.numberKey!==await fingerprint(str(b.number),row.kind))return json('제출한 번호와 다릅니다. 증빙을 확인하세요.')
  if(!approve&&(!note||note.length>120))return json('보완 요청 사유를 작성하세요.')
  // Only the representative can claim a team's fare, and alumni cannot apply. Wait until that claim passes review.
  const fareOpen="EXISTS(SELECT 1 FROM taxi_settlements s WHERE s.leader=enrollments.student AND (s.confirmed=0 OR NOT EXISTS("+
   "SELECT 1 FROM requests r WHERE r.settlement=s.id AND r.student=s.leader AND r.state NOT IN ('pending','rejected','cancelled'))))"
  try{
   const r=await q("UPDATE enrollments SET state=?,updated=?,note=? WHERE id=? AND state='pending' AND kind=? AND (?=0 OR NOT "+fareOpen+")",approve?graduating?'alumni':'approved':'rejected',now,note,id,row.kind,+graduating).run()
   if(!r.meta.changes){
    if(graduating&&await q("SELECT 1 FROM enrollments WHERE id=? AND state='pending' AND "+fareOpen,id).first())
     return json('택시 조 대표를 맡고 있어 아직 동문으로 승인할 수 없습니다. 대표를 해제하거나 공동 택시비 신청 검토를 마친 뒤 승인해 주세요.',409)
    return json('다른 화면에서 검토했습니다.',409)
   }
  }catch(e){if(/UNIQUE constraint/.test(String(e)))return json('이미 승인한 번호입니다. 중복 여부를 확인하세요.',409);throw e}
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

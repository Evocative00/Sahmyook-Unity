'use client'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {ImagePlus,LockKeyhole,ShieldCheck,Upload} from 'lucide-react'
import {enrollmentFormat,type Dashboard,type MemberKind} from './data'
import {Field,Agree,Note,photo,time,type Run} from './Ride'
import {prepareSuwings} from './suwings-crop'
import './suwings.css'

// Carries the signup choice over the reload that follows sign-in.
export const joining:{kind:MemberKind}={kind:'student'}
type Props={data:Dashboard;run:Run}
type Capture=Awaited<ReturnType<typeof prepareSuwings>>

function CaptureGuide(){
 return <div className="suwings-guide">
  <div>
   <strong>SU-WINGs → 학적정보조회 → 학적기본</strong>
   <p>‘학번’과 ‘학적상태’가 한 화면에 보여야 해요. 옆의 ‘학적변동상태’는 판정에 쓰지 않아요.</p>
  </div>
  <div className="suwings-sample" aria-hidden="true">
   <span>학번</span><b>20••••••••</b>
   <span>학적상태</span><b>재학</b>
  </div>
 </div>
}

function SuwingsForm({run}:{run:Run}){
 const [capture,setCapture]=useState<Capture|null>(null)
 const [number,setNumber]=useState(''),[error,setError]=useState('')
 const [busy,setBusy]=useState<'reading'|'sending'|null>(null)
 const mismatch=!!capture?.number&&number!==capture.number
 const previewTitle=useRef<HTMLHeadingElement>(null)
 useEffect(()=>{if(capture)previewTitle.current?.focus()},[capture])

 function clear(){
  setCapture(null);setNumber('');setError('')
 }
 async function read(file:File){
  if(busy)return
  clear();setBusy('reading')
  try{
   const result=await prepareSuwings(file)
   setCapture(result);setNumber(result.number)
  }catch(err){
   setError(err instanceof Error?err.message:'화면을 읽을 수 없어요. 수윙스 학적정보조회를 다시 캡처해 주세요.')
  }finally{setBusy(null)}
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(busy||!capture||mismatch||!/^\d{10}$/.test(number)||!new FormData(e.currentTarget).has('consent'))return
  setBusy('sending')
  try{
   const result=await run('enroll',{kind:'student',number,suwings:capture.suwings,format:enrollmentFormat,consent:true},'수윙스 인증 요청을 접수했습니다.')
   if(result?.ok)clear()
  }finally{setBusy(null)}
 }

 return <form method="post" className="suwings-form stack" onSubmit={submit} aria-busy={!!busy}>
  {!capture?<><div>
   <h2>수윙스 학적 화면을 올려 주세요</h2>
   <p>휴대폰이나 PC에서 본인의 학적기본 탭을 캡처하세요. 글자가 작으면 화면을 확대한 뒤 캡처해도 돼요.</p>
  </div>
  <CaptureGuide/>
  <label className="upload suwings-upload">
   <ImagePlus aria-hidden="true"/>{busy?'수윙스 화면을 읽고 있어요…':'수윙스 캡처 선택'}
   <input aria-label="수윙스 학적 화면 캡처 선택" type="file" accept="image/png,image/jpeg,image/webp" disabled={!!busy} onChange={e=>{
    const file=e.target.files?.[0]
    e.target.value=''
    if(file)void read(file)
   }}/>
  </label>
  {error&&<p className="suwings-error" role="alert">{error}</p>}
  <p className="small suwings-private"><LockKeyhole size={16} aria-hidden="true"/>이 기기에서 학번과 학적상태 두 칸만 잘라요. 전체 화면은 전송하지 않아요.</p>
  <p className="small">학번 10자리와 학적상태 ‘재학’이 확인되면 자동 승인돼요. 글자를 읽기 어려운 경우에만 운영자가 검토해요. 휴학·졸업 등 다른 상태는 지원받을 수 없어요.</p>
  </>:<>
   <div className="row">
    <h2 tabIndex={-1} ref={previewTitle}>보낼 부분을 확인하세요</h2>
    <button type="button" className="link" disabled={!!busy} onClick={clear}>다시 선택</button>
   </div>
   <div className="suwings-crop"><img src={capture.preview} width={320} height={224} alt="서버에 제출할 수윙스 화면 일부"/></div>
   <p className="small">학번과 학적상태 두 칸만 보여야 해요. 이름, 생년월일 등 다른 정보가 보이면 다시 선택해 주세요.</p>
   <Field label="학번 10자리">
    <input type="text" name="number" pattern="[0-9]{10}" inputMode="numeric" autoComplete="off" required maxLength={10} value={number} placeholder="화면에 표시된 숫자 10자리" disabled={!!busy} onChange={e=>setNumber(e.target.value.replace(/\D/g,''))} aria-invalid={mismatch} aria-describedby="suwings-reading"/>
   </Field>
   <p id="suwings-reading" role="status" className={mismatch?'suwings-error':'small'}>
    {mismatch?'읽은 학번과 달라요. 수윙스 화면을 다시 확인해 주세요.':capture.state==='review'?(capture.number?'학번을 확인해 주세요.':'화면에 보이는 학번을 입력해 주세요.')+' 자동으로 읽기 어려워 운영자가 확인합니다.':'학적상태가 ‘재학’으로 읽혔어요. 학번이 맞는지 확인해 주세요. 제출 후 서버에서 다시 확인합니다.'}
   </p>
   <Agree>미리보기 속 학번과 학적상태를 재학 확인 및 중복 방지에 사용하는 데 동의합니다. 자동 승인 시 이미지는 저장하지 않고, 수동 검토 시 처리가 끝나면 삭제합니다. 변환된 학번과 결과는 행사 마감 정리 때 삭제합니다.</Agree>
   <button className="btn main" disabled={!!busy||mismatch}>{busy?'제출 중…':capture.state==='review'?'운영자 검토 요청':'재학 인증하기'}</button>
  </>}
 </form>
}

function AlumniForm({run,busy,wait}:{run:Run;busy:boolean;wait:(value:boolean)=>void}){
 const [image,setImage]=useState(''),[message,say]=useState('')
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const form=new FormData(e.currentTarget)
  const number=String(form.get('number')||'')
  if(busy||!image||!form.has('consent'))return
  wait(true);say('졸업 증빙 사진을 확인하고 있습니다.')
  try{
   let hint='manual'
   try{
    const text=(await (await import('./receipt-reader')).readText(image)).replace(/\s/g,'')
    if(/주민등록번호|\d{6}-?[1-8]\d{6}|휴대전화|계좌번호/.test(text)){say('민감한 항목이 보입니다. 가리거나 잘라 다시 선택하세요.');setImage('');return}
    const school=text.includes(number)&&/삼육대|SAHMYOOK/i.test(text)
    hint=/졸업예정|졸업유예|재학|휴학|제적|수료/.test(text)?'status':school&&/졸업|학위/.test(text)?'match':'manual'
   }catch{ /* The reviewer checks the submitted photo if recognition fails. */ }
   await run('enroll',{number,image,hint,kind:'alumni',consent:true},'졸업 증빙을 제출했습니다. 운영자 검토를 기다려 주세요.')
   say('')
  }finally{wait(false)}
 }
 return <form className="stack" method="post" onSubmit={submit} aria-busy={busy}>
  <h2>졸업 증빙 제출</h2>
  <Note>삼육대학교 졸업증명서나 학위증에서 학교명·졸업 사실·학번 또는 학위번호만 남기세요. 사진과 이름, 생년월일, 주민번호, 주소, 연락처, QR코드는 미리 가려 주세요. 동문으로 인증되면 이 계정으로는 교통비 신청과 택시 동행을 이용할 수 없어요.</Note>
  <Field label="학번 또는 학위번호"><input name="number" pattern="[0-9]{6,14}" autoComplete="off" inputMode="numeric" maxLength={14} required placeholder="증빙에 표시된 숫자만 입력"/></Field>
  <Field label="가린 증빙 사진"><span className="upload"><Upload/>사진 선택<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={async e=>{
   const f=e.target.files?.[0];e.target.value='';if(!f)return
   wait(true);say('');setImage('')
   try{setImage(await photo(f))}catch(err){say((err as Error).message)}finally{wait(false)}
  }}/></span></Field>
  {image&&<div className="preview"><img src={image} alt="제출할 졸업 증빙"/><button type="button" disabled={busy} onClick={()=>setImage('')}>삭제</button></div>}
  <Agree>중복 확인을 위한 번호 처리와 운영자 확인용 사진 제출에 동의합니다. 사진은 검토 뒤 삭제하고, 번호를 변환한 값과 확인 결과는 마감 정리 때 삭제합니다. 동의하지 않아도 인증 없이 후원할 수 있습니다.</Agree>
  {message&&<p role="status">{message}</p>}
  <button className="btn main" disabled={!image||busy}>{busy?'처리 중…':'동문 인증 요청'}</button>
 </form>
}

export function Enrollment({data:d,run}:Props){
 const {state,note,kind}=d.enrollment
 const [chosen,choose]=useState<MemberKind>(kind||joining.kind)
 const [busy,wait]=useState(false)
 const alumni=!d.mail.school||chosen==='alumni'
 return <section className="box stack">
  <p className="success"><ShieldCheck aria-hidden="true"/>{d.mail.school?'학교 메일':'이메일'} 확인 완료</p>
  {state==='rejected'&&<p className="reason">보완 요청　{note}</p>}
  {state==='approved'?<>
   <div role="status"><h2>재학 인증을 마쳤어요</h2>
    <p>이번 행사에서 교통비 지원을 신청하거나 택시 동행에 참여할 수 있어요.</p></div>
   <div className="pair"><a className="btn main" href="#apply">교통비 신청</a><a className="btn soft" href="#taxi">택시 동행</a></div>
  </>:state==='alumni'?<>
   <div role="status"><h2>동문 인증을 마쳤어요</h2>
    <p>로그인한 상태로 후원하면 연결된 학생에게 동문 인증 표시가 보여요. 이름과 이메일은 보이지 않아요.</p></div>
   <a className="btn main" href="#give">후원하기</a>
  </>:state==='pending'?<div role="status">
   <h2>운영자가 {kind==='alumni'?'졸업 증빙':'재학 증빙'}을 검토 중이에요</h2>
   <p>이 창을 닫아도 괜찮아요. 검토 결과는 이 화면과 마이페이지에서 확인할 수 있어요.</p>
  </div>:!d.mail.open?<Note>지금은 재학·동문 인증을 받지 않아요. 인증 기간은 운영진에게 문의하세요.</Note>:<>
   {d.mail.school&&<div className="tabs dual" role="group" aria-label="인증 유형">
    <button type="button" disabled={busy} aria-pressed={!alumni} onClick={()=>choose('student')}>재학생 인증</button>
    <button type="button" disabled={busy} aria-pressed={alumni} onClick={()=>choose('alumni')}>동문 인증</button>
   </div>}
   {alumni?<AlumniForm run={run} busy={busy} wait={wait}/>:d.enrollment.format!==enrollmentFormat?<>
    <h2>재학 인증 화면이 업데이트됐어요</h2>
    <p>이 탭에서 새 화면을 열고 원본 캡처를 다시 선택해 주세요. 선택한 사진은 자동으로 전송되지 않아요.</p>
    <button type="button" className="btn main" onClick={()=>window.location.reload()}>최신 인증 화면 열기</button>
   </>:<SuwingsForm run={run}/>}
  </>}
  {state!=='alumni'&&<p className="small">후원만 하시나요? 인증 없이 <a className="link" href="#give">후원하기</a>를 이용할 수 있어요.</p>}
  <a className="link" href="#me">마이페이지 보기</a>
 </section>
}

export function EnrollmentReview({data,run}:Props){
 const rows=data.enrollment.queue||[]
 if(!rows.length)return null
 const pending=rows.filter(r=>r.state==='pending').length
 const cleanup=rows.length-pending
 return <section className="stack">
 <div className="row">
  <h2>직접 확인할 인증 내역</h2>
  <span className="tag pending">{[pending&&'확인 대기 '+pending+'건',cleanup&&'사진 삭제 재시도 '+cleanup+'건'].filter(Boolean).join(' · ')}</span>
 </div>
 {rows.map(r=>{
  const alumni=r.kind==='alumni',suwings=!alumni&&r.hint==='suwings'
  return <div className="box stack" key={r.id}>
   <div className="row"><b>{r.id} <span className="tag">{alumni?'동문':suwings?'수윙스':'이전 증빙'}</span></b><span className="small">{time(r.updated)}</span></div>
   {r.state==='pending'?<>
    {alumni?<Note>{r.hint==='match'?'기기 판독에서 학교·번호·졸업 문구가 일치했습니다.':r.hint==='status'?'졸업 외 학적 문구가 감지됐습니다.':'직접 판독이 필요합니다.'} 삼육대학교 졸업 사실을 직접 확인하고, 사진에 표시된 학번이나 학위번호를 입력해 대조하세요. 졸업예정과 수료는 승인하지 마세요.</Note>:suwings?<Note>자동으로 읽기 어려운 수윙스 화면입니다. ‘학번’ 10자리와 ‘학적상태’의 값이 정확히 ‘재학’인지 확인하세요. ‘학적변동상태’나 다른 항목으로 승인할 수 없습니다. 불분명하거나 재학이 아니면 재제출을 요청하세요.</Note>:
     <Note>이전 인증 방식으로 접수한 증빙입니다. 수윙스 학적 화면으로 재제출을 요청하세요.</Note>}
    {(suwings||alumni)&&<div className={alumni?'proofs':'suwings-crop'}><a href={'/api?evidence='+r.id} target="_blank" rel="noreferrer"><img src={'/api?evidence='+r.id} alt={alumni?'졸업 증빙':'수윙스 학번과 학적상태'} loading="lazy"/></a></div>}
    {alumni&&<form className="stack" method="post" onSubmit={e=>{
     e.preventDefault()
     const f=new FormData(e.currentTarget)
     if(confirm('졸업 사실을 확인했나요? 검토가 끝나면 사진을 삭제합니다.'))run('enrollApprove',{id:r.id,number:f.get('number')},'동문으로 인증했습니다.')
    }}>
     <Field label="사진 속 학번 또는 학위번호"><input autoComplete="off" name="number" type="text" inputMode="numeric" pattern="[0-9]{6,14}" maxLength={14} required/></Field>
     <button className="btn main">번호 대조 후 동문 승인</button>
    </form>}
    {suwings&&<form className="stack" method="post" onSubmit={e=>{
     e.preventDefault()
     const f=new FormData(e.currentTarget)
     if(f.get('academicStatus')==='재학'&&confirm('재학을 승인하고 검토 이미지를 삭제할까요?'))run('enrollApprove',{id:r.id,number:f.get('number'),academicStatus:f.get('academicStatus')},'재학 인증을 마쳤습니다.')
    }}>
     <Field label="수윙스에 표시된 학번 10자리"><input autoComplete="off" name="number" type="text" inputMode="numeric" pattern="[0-9]{10}" maxLength={10} required/></Field>
     <label className="agree"><input type="checkbox" name="academicStatus" value="재학" required/><span>학적상태 칸에 정확히 ‘재학’이라고 표시된 것을 확인했습니다.</span></label>
     <button className="btn main">학번 대조 후 재학 승인</button>
    </form>}
    <form className="stack" method="post" onSubmit={e=>{e.preventDefault();if(confirm('증빙을 삭제하고 다시 제출하도록 안내할까요?'))run('enrollReject',{id:r.id,note:new FormData(e.currentTarget).get('note')},'보완을 요청했습니다.')}}>
     <Field label="보완 요청 사유"><input name="note" maxLength={120} required placeholder="개인정보를 제외하고 작성하세요"/></Field><button className="btn soft">재제출 요청</button>
    </form>
   </>:<button type="button" className="btn soft" onClick={()=>run('enrollClean',{id:r.id},'증빙을 삭제했습니다.')}>증빙 삭제 재시도</button>}
  </div>
 })}</section>
}

'use client'
import {useEffect,useRef,useState,type ChangeEvent,type FormEvent} from 'react'
import {ChevronDown,FolderOpen,ImagePlus,LockKeyhole,ShieldCheck,Upload,ScanLine,MessageSquareWarning} from 'lucide-react'
import {enrollmentFormat,selectedFormat,type Dashboard,type MemberKind} from './data'
import {Field,Agree,Note,photo,time,type Run} from './Ride'
import {CaptureIssue,prepareManual,prepareSuwings} from './suwings-crop'
import {SuwingsSelect} from './SuwingsSelect'
import {failureLabels,sendEnrollmentFeedback,type FailureReason} from './enrollment-feedback'
import {reasonLabels,retakeTips} from './suwings-reasons'
import './suwings.css'

// Carries the signup choice over the reload that follows sign-in.
export const joining:{kind:MemberKind}={kind:'student'}
type Props={data:Dashboard;run:Run}
type Capture=Awaited<ReturnType<typeof prepareSuwings>>

function CaptureGuide(){
 return <div className="suwings-guide">
  <div>
   <strong>SU-WINGs → 학적정보조회 → 학적기본</strong>
   <p>파란 윗선과 ‘학번’부터 ‘학적상태’까지 왼쪽 표 7줄, 오른쪽 칸 일부를 함께 담아 주세요. 원본을 선택하면 표시한 두 줄만 잘라요.</p>
  </div>
  <div className="suwings-sample" aria-hidden="true">
   <span>학번</span><b>20••••••••</b><i/>
   {['성명','대학','증명서조직명','Year','현재학기수'].map(label=><div key={label}><span>{label}</span><b/><i/></div>)}
   <span>학적상태</span><b>재학</b><i/>
  </div>
 </div>
}

function ReportIssue({reason}:{reason:FailureReason}){
 const [open,toggle]=useState(false)
 const [type,choose]=useState<FailureReason>(reason)
 const [state,set]=useState<'idle'|'sending'|'sent'|'failed'>('idle')
 async function report(){
  if(state==='sending'||state==='sent')return
  set('sending')
  set(await sendEnrollmentFeedback(type,true)?'sent':'failed')
 }
 return <div className="su-report">
  <button type="button" aria-expanded={open} onClick={()=>toggle(!open)}><MessageSquareWarning aria-hidden="true" size={17}/>인증 오류 신고</button>
  {open&&(state==='sent'?<p role="status">신고를 접수했어요. 재학 인증이나 검토 요청은 따로 제출해 주세요.</p>:<>
   <p>어디서 막혔나요? 선택한 유형만 집계해요. 사진이나 학번은 보내지 않아요.</p>
   <div><select aria-label="신고할 오류 유형" value={type} disabled={state==='sending'} onChange={e=>choose(e.target.value as FailureReason)}>
    {(Object.keys(failureLabels) as FailureReason[]).map(key=><option key={key} value={key}>{failureLabels[key]}</option>)}
   </select>
   <button className="btn soft" type="button" disabled={state==='sending'} onClick={report}>{state==='sending'?'보내는 중…':'신고 보내기'}</button></div>
   {state==='failed'&&<p role="alert">신고를 보내지 못했어요. 잠시 후 다시 시도해 주세요. 인증은 계속할 수 있어요.</p>}
  </>)}
 </div>
}

function SuwingsForm({run}:{run:Run}){
 const [capture,setCapture]=useState<Capture|null>(null)
 const [number,setNumber]=useState(''),[error,setError]=useState('')
 const [busy,setBusy]=useState<'reading'|'sending'|null>(null)
 const [manual,setManual]=useState(false)
 const [source,setSource]=useState<HTMLCanvasElement|null>(null)
 const [selecting,setSelecting]=useState(false)
 const [failure,setFailure]=useState<FailureReason>('other')
 const mismatchCounted=useRef(false)
 const [selection,setSelection]=useState(0)
 const review=capture?.state==='review'
 const mismatch=!!capture?.number&&number!==capture.number
 const previewTitle=useRef<HTMLHeadingElement>(null)
 const numberField=useRef<HTMLInputElement>(null)
 useEffect(()=>{if(capture)previewTitle.current?.focus()},[capture])
 useEffect(()=>{if(manual)numberField.current?.focus()},[manual])

 function record(reason:FailureReason){
  setFailure(reason)
  void sendEnrollmentFeedback(reason,false)
 }
 function clear(){
  setCapture(null);setNumber('');setError('');setManual(false)
  setSource(null);setSelecting(false);setFailure('other');mismatchCounted.current=false
 }
 function selected(pixels:Uint8Array){
  try{
   const result=prepareManual(pixels)
   setCapture(result);setNumber(result.number);setManual(true);setSelecting(false);setError('')
   setSelection(n=>n+1);mismatchCounted.current=false
  }catch(err){
   setError(err instanceof Error?err.message:'범위를 다시 지정해 주세요.')
   if(!(err instanceof CaptureIssue&&err.kind==='ineligible'))record('recognition')
  }
 }
 async function read(e:ChangeEvent<HTMLInputElement>){
  const input=e.currentTarget,file=input.files?.[0]
  if(busy||!file)return
  clear();setBusy('reading');setSelection(n=>n+1)
  try{
   const result=await prepareSuwings(file,setSource)
   setCapture(result);setNumber(result.number)
   if(result.state==='review')record('recognition')
  }catch(err){
   setError(err instanceof Error?err.message:'화면을 읽을 수 없어요. 수윙스 학적정보조회를 다시 캡처해 주세요.')
   const kind=err instanceof CaptureIssue?err.kind:'file'
   if(kind!=='ineligible')record(kind)
  }finally{
   // Keep the picker grant through the read, then allow the same file again.
   input.value=''
   setBusy(null)
  }
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(busy||!capture||(review&&!manual)||mismatch||!/^\d{10}$/.test(number)||!new FormData(e.currentTarget).has('consent'))return
  setBusy('sending')
  try{
   const result=await run('enroll',{kind:'student',number,suwings:capture.suwings,consent:true,
    ...(capture.selected?{format:selectedFormat,manualSelection:true,cellsOnly:true}:{format:enrollmentFormat})},'수윙스 인증 요청을 접수했습니다.')
   if(result?.ok)clear()
   else record('submit')
  }finally{setBusy(null)}
 }

 const pickerLabel=!capture?'수윙스 캡처 선택':review?'다시 캡처한 사진 선택':'다시 선택'
 const picker=<label className={'upload '+(!capture?'suwings-upload':review?'suwings-retake':'suwings-replace')}>
  {(!capture||review)&&<ImagePlus aria-hidden="true"/>}
  {busy==='reading'?'수윙스 화면을 읽고 있어요…':pickerLabel}
  <input aria-label={capture?pickerLabel:'수윙스 학적 화면 캡처 선택'} type="file" accept="image/png,image/jpeg,image/webp" disabled={!!busy} onChange={read}/>
 </label>

 return <form method="post" className="suwings-form stack" onSubmit={submit} aria-busy={!!busy}>
  {selecting&&source?<div className="stack">
   <SuwingsSelect key={selection} image={source} onSelect={selected} onCancel={()=>{setSelecting(false);setError('')}}/>
   {error&&<p role="alert" className="suwings-error">{error}</p>}
  </div>:!capture?<><div>
   <h2>수윙스 학적 화면을 올려 주세요</h2>
   <p>휴대폰이나 PC에서 본인의 학적기본 탭을 캡처하세요. 글자가 작으면 화면을 확대한 뒤 캡처해도 돼요.</p>
  </div>
  <CaptureGuide/>
  {picker}
  {error&&<div role="alert" className="suwings-advice">
   <strong className="suwings-error">{error}</strong>
   {source&&<p>다크 모드 캡처도 ‘직접 범위 지정 후 검토 요청’에서 선택할 수 있어요. 두 칸을 확인한 뒤 다음 화면에서 검토 요청을 보내 주세요.</p>}
   {failure==='file'&&<p>아래 ‘파일에서 선택’을 눌러 보세요. 카카오톡 사진 선택창에 ‘⋮’가 보이면 ‘찾아보기’도 시도해 보세요.</p>}
  </div>}
  {/* Without an image filter the host can offer a document picker instead of
      its gallery. Both inputs go through the same byte and dimension checks. */}
  {!source&&<label className="upload suwings-files">
   <FolderOpen size={19} aria-hidden="true"/>파일에서 선택
   <input aria-label="파일에서 선택" type="file" disabled={!!busy} onChange={read}/>
  </label>}
  {source&&<button type="button" className="btn soft" disabled={!!busy} onClick={()=>{setSelecting(true);setError('')}}><ScanLine size={18} aria-hidden="true"/>직접 범위 지정 후 검토 요청</button>}
  <p className="small suwings-private"><LockKeyhole size={16} aria-hidden="true"/>이 기기에서 학번과 학적상태 두 칸만 잘라요. 전체 화면은 전송하지 않아요.</p>
  <p className="small">학번 10자리와 학적상태 ‘재학’이 확인되면 자동 승인돼요. 글자를 읽기 어려운 경우에만 운영자가 검토해요. 휴학·졸업 등 다른 상태는 지원받을 수 없어요.</p>
  </>:<>
   <div className="row">
    <h2 tabIndex={-1} ref={previewTitle}>{capture.selected?'검토할 두 칸을 확인하세요':review?'자동으로 확인하기 어려워요':'보낼 부분을 확인하세요'}</h2>
    {!review&&picker}
   </div>
   {capture.selected?<p>직접 고른 두 칸은 운영자가 확인해요. 다음 정보를 확인하고 아래 검토 요청을 보내 주세요.</p>:review&&<div className="suwings-advice" role="status">
    <strong>{capture.reason?reasonLabels[capture.reason]:'학번과 학적상태를 확인해 주세요'}</strong>
    <p>{capture.reason?retakeTips[capture.reason]:'수윙스 화면을 확대하고 왼쪽 표 7줄이 모두 보이도록 다시 캡처해 주세요.'}</p>
   </div>}
   <div className="suwings-crop"><img src={capture.preview} width={320} height={224} alt="서버에 제출할 수윙스 화면 일부"/></div>
   <p className="small">학번과 학적상태 두 칸만 보여야 해요. 이름이나 생년월일이 보이면 다른 사진을 선택하세요.</p>
   {review&&<div className="suwings-actions">
    {picker}
    {capture.selected?<button type="button" className="btn soft" disabled={!!busy} onClick={()=>{setSelecting(true);setCapture(null);setManual(false)}}>범위 다시 지정</button>:<button type="button" className="btn soft" disabled={!!busy} aria-expanded={manual} onClick={()=>setManual(!manual)}>
     이 사진으로 운영자 검토 요청 <ChevronDown aria-hidden="true"/>
    </button>}
   </div>}
   {(!review||manual)&&<>
   <Field label="학번 10자리">
    <input ref={numberField} type="text" name="number" pattern="[0-9]{10}" inputMode="numeric" autoComplete="off" required maxLength={10} value={number} placeholder="화면에 표시된 숫자 10자리" disabled={!!busy} onChange={e=>{
     const next=e.target.value.replace(/\D/g,'')
     setNumber(next)
     if(next.length===10&&capture.number&&next!==capture.number&&!mismatchCounted.current){
      mismatchCounted.current=true;record('mismatch')
     }
    }} aria-invalid={mismatch} aria-describedby="suwings-reading"/>
   </Field>
   <p id="suwings-reading" role="status" className={mismatch?'suwings-error':'small'}>
    {mismatch?'읽은 학번과 달라요. 수윙스 화면을 다시 확인해 주세요.':review?(capture.number?'미리보기와 학번이 같은지 확인해 주세요.':'미리보기에 보이는 학번을 입력해 주세요.'):'학적상태가 ‘재학’으로 읽혔어요. 학번이 맞는지 확인해 주세요. 제출 후 서버에서 다시 확인합니다.'}
   </p>
   <Agree key={selection}>미리보기 속 학번과 학적상태를 재학 확인 및 중복 방지에 사용하는 데 동의합니다. 자동 승인 시 이미지는 저장하지 않고, 수동 검토 시 처리가 끝나면 삭제합니다. 변환된 학번과 결과는 행사 마감 정리 때 삭제합니다.</Agree>
   <button type="submit" className="btn main" disabled={!!busy||mismatch}>{busy?'제출 중…':review?'운영자 검토 요청 보내기':'재학 인증하기'}</button>
   </>}
  </>}
  <p className="small su-diagnostic">인증이 막히면 개선을 위해 실패 단계별 횟수를 집계해요. 필요하면 오류를 직접 신고해 주세요.</p>
  <ReportIssue reason={failure} key={failure+'-'+selection}/>
 </form>
}

function AlumniForm({run,busy,wait}:{run:Run;busy:boolean;wait:(value:boolean)=>void}){
 const [image,setImage]=useState(''),[message,say]=useState('')
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const form=new FormData(e.currentTarget)
  if(busy||!image||!form.has('consent'))return
  wait(true);say('졸업 증빙 사진을 확인하고 있습니다.')
  try{
   let hint='manual'
   try{
    const text=(await (await import('./receipt-reader')).readText(image)).replace(/\s/g,'')
    if(/주민등록번호|\d{6}-?[1-8]\d{6}|휴대전화|계좌번호/.test(text)){say('민감한 항목이 보입니다. 가리거나 잘라 다시 선택하세요.');setImage('');return}
    if(/졸업예정|졸업유예|재학|휴학|제적|수료/.test(text))hint='status'
   }catch{ /* The reviewer checks the submitted photo if recognition fails. */ }
   await run('enroll',{image,hint,kind:'alumni',consent:true},'졸업 증빙을 제출했습니다. 운영자 검토를 기다려 주세요.')
   say('')
  }finally{wait(false)}
 }
 return <form className="stack" method="post" onSubmit={submit} aria-busy={busy}>
  <h2>졸업 증빙 제출</h2>
  <Note>삼육대학교 졸업증명서나 학위증 한 장을 올려 주세요. 학교명과 졸업 또는 학위 수여 사실이 보이면 됩니다. 학번이나 학위번호가 없어도 괜찮아요.</Note>
  <p className="small">이름, 얼굴 사진, 생년월일, 학번, 학위번호, 주민등록번호, 주소, 연락처와 QR코드는 미리 가려 주세요. 동문 인증 후에는 이 계정으로 교통비 신청과 택시 동행을 이용할 수 없어요.</p>
  <Field label="가린 증빙 사진"><span className="upload"><Upload/>사진 선택<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={async e=>{
   const f=e.target.files?.[0];e.target.value='';if(!f)return
   wait(true);say('');setImage('')
   try{setImage(await photo(f))}catch(err){say((err as Error).message)}finally{wait(false)}
  }}/></span></Field>
  {image&&<div className="preview"><img src={image} alt="제출할 졸업 증빙"/><button type="button" disabled={busy} onClick={()=>setImage('')}>삭제</button></div>}
  <Agree key={image?'selected':'empty'}>운영자가 졸업 사실을 확인하고 같은 사진의 중복 사용을 확인하는 데 동의합니다. 사진은 검토 후 삭제하고, 사진의 중복 확인용 변환값과 인증 결과는 마감 정리 때 삭제합니다. 동의하지 않아도 후원할 수 있습니다.</Agree>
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
    {suwings&&r.reason&&<p className="suwings-review-reason">자동 판독 보류 사유 · <strong>{reasonLabels[r.reason]}</strong></p>}
    {alumni?<Note>{r.hint==='status'&&'졸업 외 학적 문구가 감지됐습니다. '}삼육대학교 졸업 또는 학위 수여 사실을 확인한 뒤 승인하세요. 졸업예정과 수료는 승인할 수 없습니다.</Note>:suwings?<Note>자동으로 읽기 어려운 수윙스 화면입니다. ‘학번’ 10자리와 ‘학적상태’의 값이 정확히 ‘재학’인지 확인하세요. ‘학적변동상태’나 다른 항목으로 승인할 수 없습니다. 불분명하거나 재학이 아니면 재제출을 요청하세요.</Note>:
     <Note>이전 인증 방식으로 접수한 증빙입니다. 수윙스 학적 화면으로 재제출을 요청하세요.</Note>}
    {(suwings||alumni)&&<div className={alumni?'proofs':'suwings-crop'}>
     <a href={'/api?evidence='+r.id} target="_blank" rel="noreferrer">
      <img src={'/api?evidence='+r.id} alt={alumni?'졸업 증빙':'수윙스 학번과 학적상태'} loading="lazy"/>
      {alumni&&<span className="link">새 탭에서 크게 보기</span>}
     </a>
    </div>}
    {alumni&&<button type="button" className="btn main" onClick={()=>{
     if(confirm('삼육대학교 졸업을 확인했나요? 동문으로 승인하면 증빙 사진이 삭제됩니다.'))run('enrollApprove',{id:r.id},'동문으로 인증했습니다.')
    }}>동문 승인</button>}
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

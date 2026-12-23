'use client'
import {useState} from 'react'
import {ShieldCheck,Upload} from 'lucide-react'
import type {Dashboard,MemberKind} from './data'
import {Field,Agree,Note,photo,time,type Run} from './Ride'

// Carries the signup choice over the reload that follows sign-in.
export const joining:{kind:MemberKind}={kind:'student'}
type Props={data:Dashboard;run:Run}
export function Enrollment({data:d,run}:Props){
 const [image,setImage]=useState(''),[message,say]=useState(''),[busy,wait]=useState(false)
 const state=d.enrollment.state
 const [chosen,choose]=useState<MemberKind>(state==='rejected'&&d.enrollment.kind||joining.kind)
 // A personal address can only prove graduation.
 const kind:MemberKind=d.mail.school?chosen:'alumni',alumni=kind==='alumni'
 const reviewing=d.enrollment.kind==='alumni'?'졸업':'학적'
 return <div className="stack">
 <div className="box stack">
 <p className="success"><ShieldCheck/>{d.mail.school?'학교 메일':'이메일'} 확인 완료</p>
 {state==='approved'?<>
 <h2>학생 확인을 마쳤어요</h2><p>이번 행사에서 별도 현장 코드 없이 참여할 수 있어요.</p>
 <div className="pair"><a className="btn main" href="#apply">교통비 신청</a><a className="btn soft" href="#taxi">택시 동행</a></div>
 </>:state==='alumni'?<>
 <h2>동문 인증을 마쳤어요</h2><p>로그인한 상태로 후원하면 연결된 학생에게 동문 인증 표시가 보여요. 이름과 이메일은 보이지 않아요.</p>
 <div className="pair"><a className="btn main" href="#give">후원하기</a><a className="btn soft" href="#me">마이페이지</a></div>
 </>:state==='pending'?<>
 <h2>운영자가 {reviewing} 증빙을 확인 중이에요</h2><p>검토가 끝나면 이 화면과 내역에서 결과를 확인할 수 있어요. 잘못 제출한 경우 운영진에게 문의하세요.</p>
 </>:!d.mail.open?<Note>현재 증빙을 접수하는 기간이 아닙니다. 확인이 필요하면 운영진에게 문의하세요.</Note>:
 <form className="stack" onSubmit={async e=>{
  e.preventDefault()
  const number=String(new FormData(e.currentTarget).get('number')||'')
  if(busy||!image)return
  wait(true);say('증빙을 읽는 중입니다. 이미지 원본 대신 아래 미리보기만 제출합니다.')
  try{
   let hint='manual'
   try{
    const text=(await (await import('./receipt-reader')).readText(image)).replace(/\s/g,'')
    if(/주민등록번호|\d{6}-?[1-8]\d{6}|휴대전화|계좌번호/.test(text)){say('민감한 항목이 보입니다. 가리거나 잘라 다시 선택하세요.');setImage('');return}
    const school=text.includes(number)&&/삼육대|SAHMYOOK/i.test(text)
    hint=(alumni?/졸업예정|졸업유예|재학|휴학|제적|수료/:/휴학|졸업유예|제적|수료/).test(text)?'status':school&&(alumni?/졸업|학위/:/재학/).test(text)?'match':'manual'
   }catch{ /* The reviewer checks the original submitted crop if recognition fails. */ }
   await run('enroll',{number,image,hint,kind,consent:true},(alumni?'졸업':'학적')+' 증빙을 제출했습니다. 운영자 검토를 기다려 주세요.')
   say('')
  }finally{wait(false)}
 }}>
 {d.mail.school&&<div className="tabs dual" role="group" aria-label="인증 유형">
  <button type="button" disabled={busy} aria-pressed={!alumni} onClick={()=>{choose('student');setImage('')}}>재학생 인증</button>
  <button type="button" disabled={busy} aria-pressed={alumni} onClick={()=>{choose('alumni');setImage('')}}>동문 인증</button>
 </div>}
 <h2>{alumni?'졸업 증빙 제출':'학적 증빙 제출'}</h2>{state==='rejected'&&<p className="reason">보완 요청　{d.enrollment.note}</p>}
 {alumni?<Note>삼육대학교 졸업증명서나 학위증에서 학교명·졸업 사실·학번 또는 학위번호만 남기세요. 사진과 이름, 생년월일, 주민번호, 주소, 연락처, QR코드는 미리 가려 주세요. 동문으로 인증되면 이 계정으로는 교통비 신청과 택시 동행을 이용할 수 없어요.</Note>:<Note>이번 학기 재학증명서 또는 학교 학적 화면에서 학교명·학번·재학 상태·발급일이나 학기만 남기세요. 사진과 이름, 생년월일, 주민번호, 주소, 연락처, QR코드는 미리 가려 주세요.</Note>}
 <Field label={alumni?'학번 또는 학위번호':'학번'}><input name="number" pattern="[0-9]{6,14}" autoComplete="off" inputMode="numeric" maxLength={14} required placeholder="증빙에 표시된 숫자만 입력"/></Field>
 <Field label="가린 증빙 사진"><span className="upload"><Upload/>사진 선택<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={async e=>{
  const f=e.target.files?.[0];e.target.value='';if(!f)return
  wait(true);say('');setImage('')
  try{setImage(await photo(f))}catch(err){say((err as Error).message)}finally{wait(false)}
 }}/></span></Field>
 {image&&<div className="preview"><img src={image} alt="제출할 증빙"/><button type="button" disabled={busy} onClick={()=>setImage('')}>삭제</button></div>}
 <Agree key={kind}>중복 확인을 위한 {alumni?'번호':'학번'} 처리와 운영자 확인용 사진 제출에 동의합니다. 사진은 검토 뒤 삭제하고, 번호를 변환한 값과 확인 결과는 마감 정리 때 삭제합니다. {alumni?'동의하지 않아도 인증 없이 후원할 수 있습니다.':'동의하지 않으면 현장 확인을 이용할 수 있습니다.'}</Agree>
 {message&&<p role="status">{message}</p>}
 <button className="btn main" disabled={!image||busy}>{busy?'처리 중…':alumni?'동문 인증 요청':'학적 확인 요청'}</button></form>}
 <a className="link" href="#me">마이페이지 보기</a></div>
 </div>
}

export function EnrollmentReview({data,run}:Props){
 const rows=data.enrollment.queue||[]
 return <div className="stack"><h2>재학·졸업 증빙 검토 {rows.filter(x=>x.state==='pending').length}건</h2>
 {!rows.length&&<div className="box">확인할 증빙이 없습니다.</div>}
 {rows.map(r=>{const alumni=r.kind==='alumni';return <div className="box stack" key={r.id}>
 <div className="row"><b>{r.id} <span className={'tag '+(alumni?'pending':'')}>{alumni?'동문':'재학생'}</span></b><span className="small">{time(r.updated)}</span></div>
 {r.state==='pending'?<>
 <Note>{r.hint==='match'?'기기 판독에서 학교·번호·'+(alumni?'졸업':'재학')+' 문구가 일치했습니다.':r.hint==='status'?(alumni?'졸업':'재학')+' 외 학적 문구가 감지됐습니다.':'직접 판독이 필요합니다.'} {alumni?'삼육대학교 졸업 사실을 직접 확인하고, 사진에 표시된 학번이나 학위번호를 입력해 대조하세요. 졸업예정과 수료는 승인하지 마세요.':'현재 학기와 학교명을 직접 확인하고, 사진에 표시된 학번을 입력해 대조하세요.'}</Note>
 <div className="proofs"><a href={'/api?evidence='+r.id} target="_blank" rel="noreferrer"><img src={'/api?evidence='+r.id} alt="검토할 증빙" loading="lazy"/></a></div>
 <form className="stack" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);if(confirm((alumni?'졸업 사실을':'현재 재학을')+' 확인했나요? 검토가 끝나면 사진을 삭제합니다.'))run('enrollApprove',{id:r.id,number:f.get('number')},alumni?'동문으로 인증했습니다.':'학적을 승인했습니다.')}}>
 <Field label={alumni?'사진 속 학번 또는 학위번호':'사진 속 학번'}><input autoComplete="off" name="number" type="text" inputMode="numeric" pattern="[0-9]{6,14}" required/></Field>
 <button className="btn main">번호 대조 후 승인</button></form>
 <form className="stack" onSubmit={e=>{e.preventDefault();if(confirm('증빙을 삭제하고 다시 제출하도록 안내할까요?'))run('enrollReject',{id:r.id,note:new FormData(e.currentTarget).get('note')},'보완을 요청했습니다.')}}>
 <Field label="보완 요청 사유"><input name="note" maxLength={120} required placeholder="개인정보를 제외하고 작성하세요"/></Field><button className="btn soft">재제출 요청</button></form>
 </>:<button className="btn soft" onClick={()=>run('enrollClean',{id:r.id},'증빙을 삭제했습니다.')}>증빙 삭제 재시도</button>}
 </div>})}</div>
}

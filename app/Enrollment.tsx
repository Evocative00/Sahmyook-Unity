'use client'
import {useState} from 'react'
import {ShieldCheck,Upload} from 'lucide-react'
import type {Dashboard} from './data'
import {Field,Agree,Note,photo,time,type Run} from './Ride'

type Props={data:Dashboard;run:Run}
export function Enrollment({data:d,run}:Props){
 const [image,setImage]=useState(''),[message,say]=useState(''),[busy,wait]=useState(false)
 const state=d.enrollment.state
 return <div className="stack">
 <div className="box stack">
 <p className="success"><ShieldCheck/>학교 메일 확인 완료</p>
 {state==='approved'?<>
 <h2>학생 확인을 마쳤어요</h2><p>이번 행사에서 별도 현장 코드 없이 참여할 수 있어요.</p>
 <div className="pair"><a className="btn main" href="#apply">교통비 신청</a><a className="btn soft" href="#taxi">택시 동행</a></div>
 </>:state==='pending'?<>
 <h2>운영자가 학적 증빙을 확인 중이에요</h2><p>검토가 끝나면 이 화면과 내역에서 결과를 확인할 수 있어요. 잘못 제출한 경우 운영진에게 문의하세요.</p>
 </>:!d.mail.open?<Note>현재 사전 인증 기간이 아닙니다. 현장 확인이 필요하면 운영진에게 문의하세요.</Note>:
 <form className="stack" onSubmit={async e=>{
  e.preventDefault()
  const number=String(new FormData(e.currentTarget).get('number')||'')
  if(busy||!image)return
  wait(true);say('학적을 읽는 중입니다. 이미지 원본 대신 아래 미리보기만 제출합니다.')
  try{
   let hint='manual'
   try{
    const text=(await (await import('./receipt-reader')).readText(image)).replace(/\s/g,'')
    if(/주민등록번호|\d{6}-?[1-8]\d{6}|휴대전화|계좌번호/.test(text)){say('민감한 항목이 보입니다. 가리거나 잘라 다시 선택하세요.');setImage('');return}
    hint=/휴학|졸업유예|제적|수료/.test(text)?'status':text.includes(number)&&/삼육대|SAHMYOOK/i.test(text)&&/재학/.test(text)?'match':'manual'
   }catch{ /* The reviewer checks the original submitted crop if recognition fails. */ }
   await run('enroll',{number,image,hint,consent:true},'학적 증빙을 제출했습니다. 운영자 검토를 기다려 주세요.')
   say('')
  }finally{wait(false)}
 }}>
 <h2>학적 증빙 제출</h2>{state==='rejected'&&<p className="reason">보완 요청　{d.enrollment.note}</p>}
 <Note>이번 학기 재학증명서 또는 학교 학적 화면에서 학교명·학번·재학 상태·발급일이나 학기만 남기세요. 사진과 이름, 생년월일, 주민번호, 주소, 연락처, QR코드는 미리 가려 주세요.</Note>
 <Field label="학번"><input name="number" pattern="[0-9]{6,14}" autoComplete="off" inputMode="numeric" maxLength={14} required placeholder="증빙에 표시된 숫자만 입력"/></Field>
 <Field label="가린 학적 증빙 사진"><span className="upload"><Upload/>사진 선택<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={async e=>{
  const f=e.target.files?.[0];e.target.value='';if(!f)return
  wait(true);say('');setImage('')
  try{setImage(await photo(f))}catch(err){say((err as Error).message)}finally{wait(false)}
 }}/></span></Field>
 {image&&<div className="preview"><img src={image} alt="제출할 학적 증빙"/><button type="button" disabled={busy} onClick={()=>setImage('')}>삭제</button></div>}
 <Agree>중복 확인을 위한 학번 처리와 운영자 확인용 사진 제출에 동의합니다. 사진은 검토 뒤 삭제하고, 학번을 변환한 값과 확인 결과는 마감 정리 때 삭제합니다. 동의하지 않으면 현장 확인을 이용할 수 있습니다.</Agree>
 {message&&<p role="status">{message}</p>}
 <button className="btn main" disabled={!image||busy}>{busy?'처리 중…':'학적 확인 요청'}</button></form>}
 <Note>내역의 개인 조회키를 꼭 보관하세요. 다른 기기에서 기존 내역을 복원할 때 필요합니다.</Note>
 <a className="link" href="#me">내역과 조회키 보기</a></div>
 </div>
}

export function EnrollmentReview({data,run}:Props){
 const rows=data.enrollment.queue||[]
 return <div className="stack"><h2>학적 검토 {rows.filter(x=>x.state==='pending').length}건</h2>
 {!rows.length&&<div className="box">확인할 학적 증빙이 없습니다.</div>}
 {rows.map(r=><div className="box stack" key={r.id}>
 <div className="row"><b>{r.id}</b><span className="small">{time(r.updated)}</span></div>
 {r.state==='pending'?<>
 <Note>{r.hint==='match'?'기기 판독에서 학교·학번·재학 문구가 일치했습니다.':r.hint==='status'?'재학 외 학적 문구가 감지됐습니다.':'직접 판독이 필요합니다.'} 현재 학기와 학교명을 직접 확인하고, 사진에 표시된 학번을 입력해 대조하세요.</Note>
 <div className="proofs"><a href={'/api?evidence='+r.id} target="_blank" rel="noreferrer"><img src={'/api?evidence='+r.id} alt="학적 확인용 증빙" loading="lazy"/></a></div>
 <form className="stack" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);if(confirm('현재 재학을 확인했나요? 검토가 끝나면 사진을 삭제합니다.'))run('enrollApprove',{id:r.id,number:f.get('number')},'학적을 승인했습니다.')}}>
 <Field label="사진 속 학번"><input autoComplete="off" name="number" type="text" inputMode="numeric" pattern="[0-9]{6,14}" required/></Field>
 <button className="btn main">학번 대조 후 승인</button></form>
 <form className="stack" onSubmit={e=>{e.preventDefault();if(confirm('증빙을 삭제하고 다시 제출하도록 안내할까요?'))run('enrollReject',{id:r.id,note:new FormData(e.currentTarget).get('note')},'보완을 요청했습니다.')}}>
 <Field label="보완 요청 사유"><input name="note" maxLength={120} required placeholder="개인정보를 제외하고 작성하세요"/></Field><button className="btn soft">재제출 요청</button></form>
 </>:<button className="btn soft" onClick={()=>run('enrollClean',{id:r.id},'증빙을 삭제했습니다.')}>증빙 삭제 재시도</button>}
 </div>)}</div>
}

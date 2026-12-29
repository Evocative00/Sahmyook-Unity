'use client'

import {useState,type FormEvent} from 'react'
import {Mail} from 'lucide-react'
import {currentLogin} from './student-session'
import {copiedSchoolAddress} from './auth/school-address'
import type {Run} from './Ride'

const retention='발송을 위해 미국의 Resend가 수신 주소와 메일 내용을 최대 30일간 보관해요.'
const timing='후원자가 송금을 알린 뒤 2시간과 24시간이 지나도 수령 확인이 없으면 학교 메일로 안내해요. 여러 건은 묶어서 보낼 수 있어요.'

// Older sessions have no sealed recipient. Keep the address in this input
// only, outside of application drafts, storage and normal form serialization.
function SchoolRecipient({focus=false}:{focus?:boolean}){
 return <label className="field">
  <span>가입할 때 인증한 학교 메일 주소</span>
  <input data-match-recipient type="email" inputMode="email" autoComplete="off" spellCheck={false}
   autoCapitalize="none" autoFocus={focus} required placeholder="아이디@syuin.ac.kr"
   onInput={e=>e.currentTarget.setCustomValidity('')}/>
 </label>
}
function recipient(form:HTMLFormElement,token?:string){
 if(token)return {token}
 const field=form.querySelector<HTMLInputElement>('[data-match-recipient]')
 if(!field)return null
 const address=copiedSchoolAddress(field.value)
 if(address)return {address}
 field.setCustomValidity('가입할 때 인증한 학교 메일 주소를 @syuin.ac.kr까지 입력해 주세요.')
 field.reportValidity()
 return null
}

// Keep an opt-out when the applicant goes back to edit their receipts.
export function useClaimMail(available:boolean){
 const [choice,choose]=useState<boolean>()
 const [receipts,remind]=useState(false)
 const login=available?currentLogin():null
 const token=login?.noticeToken
 const enabled=available&&(choice??!!token)
 const field=available&&<div className="match-mail">
  <label className="agree">
   <input type="checkbox" checked={enabled} onChange={e=>{choose(e.target.checked);remind(false)}}/>
   <span><b>학교 메일로 후원 연결 알림 받기</b> (선택)
    <br/><span className="small">연결이 끝나고 계좌 재등록이 필요할 때도 안내를 받을 수 있어요.</span>
    {enabled&&token&&<span className="small">{login?.masked}</span>}
   </span>
  </label>
  {enabled&&<label className="agree">
   <input type="checkbox" checked={receipts} onChange={e=>remind(e.target.checked)}/>
   <span><b>수령 확인 메일도 받기</b> (선택)<br/><span className="small">{timing}</span></span>
  </label>}
  {enabled&&!token&&<SchoolRecipient/>}
  {enabled&&<p className="small">{retention} 마이페이지에서 끌 수 있어요.</p>}
 </div>
 return {field,read:(form:HTMLFormElement)=>{
  if(!enabled)return
  const who=recipient(form,token)
  return who&&receipts?{...who,receipts:true}:who
 }}
}

export function MatchMailSetting({id,enabled,receiptMail=false,run}:{id:string;enabled:boolean;receiptMail?:boolean;run:Run}){
 const [editing,edit]=useState(false)
 const [receipts,remind]=useState(receiptMail)
 const token=currentLogin()?.noticeToken
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(!editing)return
  const who=recipient(e.currentTarget,token)
  if(!who)return
  void run('setMatchMail',{id,enabled:true,matchMail:receipts?{...who,receipts:true}:who},
   receipts?'후원 연결과 수령 확인 안내를 학교 메일로 보내요.':'후원 연결과 재연결 안내를 학교 메일로 보내요.')
 }
 return <form className="match-mail" method="post" noValidate onSubmit={submit}>
  <div className="row">
   <strong><Mail size={18} aria-hidden="true"/>학교 메일 {enabled?receiptMail?'연결·수령 확인':'연결만':'꺼짐'}</strong>
   <button className="link" type="button" aria-expanded={editing} onClick={()=>{remind(receiptMail);edit(!editing)}}>
    {editing?'취소':!enabled?'알림 켜기':receiptMail?'변경':'수령 알림 추가'}
   </button>
  </div>
  {editing?<><p className="small">새 후원자가 연결되면 인증한 학교 메일로 알려드려요. 연결 종료 후 계좌 재등록이 필요할 때도 안내를 받을 수 있어요. {retention}</p>
   <label className="agree">
    <input type="checkbox" checked={receipts} onChange={e=>remind(e.target.checked)}/>
    <span><b>수령 확인 메일도 받기</b> (선택)<br/><span className="small">{timing}</span></span>
   </label>
   {!token&&<SchoolRecipient focus/>}
   <button className="btn main" type="submit" disabled={enabled&&receiptMail===receipts}>
    {receipts?'연결·수령 확인 메일 받기':'연결 메일만 받기'}
   </button>
  </>:<p className="small">{receiptMail?timing:'후원 연결과 수령 확인 메일을 신청별로 설정할 수 있어요.'} 메일이 오지 않으면 알림함을 확인해 주세요.</p>}
  {enabled&&<>
   <button className="link" type="button" onClick={()=>void run('setMatchMail',{id,enabled:false},
    '이 신청의 학교 메일 알림을 껐어요.')}>이 신청의 메일 알림 끄기</button>
  </>}
 </form>
}

'use client'

import {useState,type FormEvent} from 'react'
import {Mail} from 'lucide-react'
import {currentLogin} from './student-session'
import {copiedSchoolAddress} from './auth/school-address'
import type {Run} from './Ride'

const retention='발송을 위해 미국의 Resend가 수신 주소와 메일 내용을 최대 30일간 보관해요.'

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
 const login=available?currentLogin():null
 const token=login?.noticeToken
 const enabled=available&&(choice??!!token)
 const field=available&&<div className="match-mail">
  <label className="agree">
   <input type="checkbox" checked={enabled} onChange={e=>choose(e.target.checked)}/>
   <span><b>후원자가 연결되면 학교 메일로 알림 받기</b> (선택)
    {enabled&&token&&<span className="small">{login?.masked}</span>}
   </span>
  </label>
  {enabled&&!token&&<SchoolRecipient/>}
  {enabled&&<p className="small">{retention} 마이페이지에서 끌 수 있어요.</p>}
 </div>
 return {field,read:(form:HTMLFormElement)=>enabled?recipient(form,token):undefined}
}

export function MatchMailSetting({id,enabled,run}:{id:string;enabled:boolean;run:Run}){
 const [editing,edit]=useState(false)
 const token=currentLogin()?.noticeToken
 const needsAddress=!enabled&&!token
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const matchMail=enabled?undefined:recipient(e.currentTarget,token)
  if(matchMail===null)return
  void run('setMatchMail',{id,enabled:!enabled,...(matchMail?{matchMail}:{})},
   enabled?'이 신청의 후원 연결 메일을 껐어요.':'새 후원자가 연결되면 학교 메일로 알려드려요.')
 }
 return <form className="match-mail" method="post" noValidate onSubmit={submit}>
  <div className="row">
   <strong><Mail size={18} aria-hidden="true"/>후원 연결 메일 {enabled?'켜짐':'꺼짐'}</strong>
   {needsAddress?<button className="link" type="button" aria-expanded={editing} onClick={()=>edit(!editing)}>{editing?'취소':'알림 켜기'}</button>:
    <button className="link" type="submit">{enabled?'알림 끄기':'알림 켜기'}</button>}
  </div>
  {!enabled&&<p className="small">새 후원자가 연결되면 학교 메일로 알려드려요. {retention}</p>}
  {enabled&&<p className="small">메일이 늦거나 오지 않을 수 있으니 알림함에서도 연결 상태를 확인해 주세요.</p>}
  {needsAddress&&editing&&<>
   <SchoolRecipient focus/>
   <button className="btn main" type="submit">이 신청의 메일 알림 켜기</button>
  </>}
 </form>
}

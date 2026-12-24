'use client'
import {useEffect,useState,type FormEvent} from 'react'
import {ShieldCheck,KeyRound,PencilLine,MailWarning} from 'lucide-react'
import {Field,Note} from './Ride'
import {BusyButton} from './Busy'
import type {MailState} from './data'
import type {MailChallenge} from './auth/mail-request'
import {watchMailDelivery} from './auth/mail-delivery-status'

export function waitLabel(seconds:number){
 if(seconds>=3600)return Math.ceil(seconds/3600)+'시간'
 if(seconds>=120)return Math.ceil(seconds/60)+'분'
 return seconds+'초'
}

// The device can sleep while the student opens Outlook. Recalculate against a deadline.
export function useRemaining(until:number){
 const [now,setNow]=useState(Date.now)
 useEffect(()=>{
  if(!until)return
  function tick(){
   const current=Date.now()
   setNow(current)
   if(current>=until)clearInterval(timer)
  }
  const timer=setInterval(tick,1000)
  tick()
  document.addEventListener('visibilitychange',tick)
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick)}
 },[until])
 return Math.max(0,Math.ceil((until-now)/1000))
}

type RecipientProps={
 address:string
 onEdit:()=>void
}
export function MailRecipient({address,onEdit}:RecipientProps){
 return <div className="mail-recipient">
  <strong>{address}</strong>
  <button type="button" className="link" onClick={onEdit}><PencilLine aria-hidden="true"/>주소 수정</button>
 </div>
}
type CodeProps=RecipientProps&{
 challenge:MailChallenge
 pilot:MailState['pilot']
 cooldown:number
 confirmWait:number
 busy:''|'form'|'code'|'mail'
 onConfirm:(code:string)=>void
 onResend:()=>void
 onLink:()=>void
 onCancel:()=>void
}
export function AccountCode({challenge,pilot,address,cooldown,confirmWait,busy,onConfirm,onResend,onLink,onCancel,onEdit}:CodeProps){
 const [code,setCode]=useState('')
 const [failed,setFailed]=useState(false)
 const left=useRemaining(challenge.expires)
 const type=challenge.request.requestType,reset=type==='PASSWORD_RESET'
 useEffect(()=>watchMailDelivery(pilot,type,challenge.id,challenge.expires,()=>setFailed(true)),
   [pilot,type,challenge.id,challenge.expires])
 function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(!left||confirmWait||!/^\d{6}$/.test(code))return
  onConfirm(code)
  setCode('')
 }
 return <form method="post" onSubmit={submit} className="stack mail-code">
  <h2>{reset?'비밀번호 재설정':'학교 이메일 인증'}</h2>
  <div>
   {failed?<div role="alert" className="mail-warning delivery-failed">
    <MailWarning aria-hidden="true"/><div><strong>인증 메일을 전달하지 못했어요.</strong>
     <p>Outlook에서 학교 이메일 주소를 확인하고 틀린 부분을 고쳐 주세요. 주소가 맞다면 Firebase 링크를 요청해 보세요.</p></div>
   </div>:<p>{reset?'가입한 계정이면 아래 주소로 인증번호를 보내드려요.':'아래 주소로 보낸 인증번호를 입력해 주세요.'}</p>}
   <MailRecipient address={address} onEdit={onEdit}/>
  </div>
  <div className="field">
   <div className="row"><label htmlFor="mail-otp">인증번호 6자리</label>
    <span role="timer" className="code-time">{left?'남은 시간 '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0'):'시간 만료'}</span>
   </div>
   <input id="mail-otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required
     autoFocus readOnly={!left} value={code} aria-describedby="code-hint" placeholder="000000"
     onChange={e=>setCode(e.target.value.replace(/\D/g,'').slice(0,6))}/>
   <span className="muted" id="code-hint" role="status">{left?'5분 동안 유효해요. 5회 틀리면 새 번호를 받아야 해요.':'인증 시간이 지났어요. 새 번호를 받아 주세요.'}</span>
  </div>
  <BusyButton busy={busy==='code'} text="확인 중…" type="submit" className="btn main" disabled={!busy&&(!left||!!confirmWait||code.length!==6)}><ShieldCheck/>{confirmWait?'다시 확인까지 '+waitLabel(confirmWait):'인증번호 확인'}</BusyButton>
  <div className="row">
   <button type="button" className="link" onClick={onCancel}>로그인으로 돌아가기</button>
   <BusyButton busy={busy==='mail'} text="발송 중…" type="button" className="link" disabled={cooldown>0} onClick={onResend}>인증번호 다시 받기{cooldown>0?' ('+waitLabel(cooldown)+')':''}</BusyButton>
  </div>
  {reset&&<p className="small">첫 로그인 전에는 번호가 오지 않을 수 있어요. 아래에서 Firebase 링크 방식으로 바꾼 뒤 재설정 메일을 요청해 주세요.</p>}
  <button type="button" className="btn soft" onClick={onLink}>Firebase 링크 방식으로 전환</button>
  {!failed&&<Note>받은편지함과 정크 메일함에서 ‘삼육동행’을 찾아보세요. 가장 최근에 받은 번호만 사용할 수 있어요. 다른 사람과 공유하지 마세요.</Note>}
 </form>
}

export function ChangePassword({busy,address,onEdit,onSave,onCancel}:RecipientProps&{busy:boolean;onSave:(password:string)=>void;onCancel:()=>void}){
 function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  const fields=event.currentTarget.elements
  const password=fields.namedItem('password') as HTMLInputElement
  const repeat=fields.namedItem('repeat') as HTMLInputElement
  if(password.value.length<8||password.value.length>256){
   password.setCustomValidity('8자 이상 256자 이하로 입력해 주세요.')
   password.reportValidity()
   return
  }
  if(repeat.value!==password.value){
   repeat.setCustomValidity('두 비밀번호가 일치하지 않아요.')
   repeat.reportValidity()
   return
  }
  onSave(password.value)
  event.currentTarget.reset()
 }
 return <form method="post" onSubmit={submit} className="stack">
  <h2>새 비밀번호 설정</h2>
  <MailRecipient address={address} onEdit={onEdit}/>
  <p>이메일 인증을 마쳤어요. 삼육동행에서만 사용할 새 비밀번호를 입력해 주세요.</p>
  <Field label="새 비밀번호"><input name="password" type="password" autoFocus autoComplete="new-password" minLength={8} maxLength={256} placeholder="8자 이상" required onChange={e=>{e.target.setCustomValidity('');(e.target.form?.elements.namedItem('repeat') as HTMLInputElement)?.setCustomValidity('')}}/></Field>
  <Field label="새 비밀번호 확인"><input name="repeat" type="password" autoComplete="new-password" minLength={8} maxLength={256} required onChange={e=>e.target.setCustomValidity('')}/></Field>
  <BusyButton busy={busy} text="변경 중…" className="btn main" type="submit"><KeyRound aria-hidden="true"/>비밀번호 변경하기</BusyButton>
  <button className="link" type="button" onClick={onCancel}>로그인으로 돌아가기</button>
 </form>
}

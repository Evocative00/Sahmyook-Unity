'use client'
import {useEffect,useState,type FormEvent} from 'react'
import {ShieldCheck,KeyRound} from 'lucide-react'
import {Field,Note} from './Ride'

export type PilotRequest={requestType:'VERIFY_EMAIL';idToken:string}|{requestType:'PASSWORD_RESET';email:string}
export type MailChallenge={request:PilotRequest;id:string;expires:number}

export async function requestPilot(request:PilotRequest,answer?:{challengeId:string;code:string}){
 const res=await fetch(answer?'/api/auth-mail/confirm':'/api/auth-mail',{
  method:'POST',credentials:'omit',referrerPolicy:'same-origin',redirect:'error',
  headers:{'Content-Type':'application/json'},body:JSON.stringify({...request,...answer}),signal:AbortSignal.timeout(35000)
 }).catch(()=>null)
 const result=await res?.json().catch(()=>null) as {ok?:boolean;challengeId?:string;oobCode?:string}|null|undefined
 if(res?.status===429)throw Error('요청이 많아요. 잠시 후 다시 시도해 주세요.')
 if(answer&&res?.status===400)throw Error('인증번호가 틀렸거나 만료됐어요. 최근에 받은 번호를 확인하거나 다시 받아 주세요.')
 if(answer&&(res?.status===401||res?.status===403))throw Error('인증을 계속할 수 없어요. 로그인부터 다시 시도해 주세요.')
 if(!res?.ok||result?.ok!==true)throw Error(answer?'인증 결과를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.':'테스트 메일 발송을 확인하지 못했어요. 받은 메일을 먼저 확인한 후 다시 시도해 주세요.')
 return result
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

type CodeProps={
 challenge:MailChallenge
 address:string
 cooldown:number
 onConfirm:(code:string)=>void
 onResend:()=>void
 onCancel:()=>void
}
export function AccountCode({challenge,address,cooldown,onConfirm,onResend,onCancel}:CodeProps){
 const [code,setCode]=useState('')
 const left=useRemaining(challenge.expires)
 const reset=challenge.request.requestType==='PASSWORD_RESET'
 function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(!left||!/^\d{6}$/.test(code))return
  onConfirm(code)
  setCode('')
 }
 return <form method="post" onSubmit={submit} className="stack mail-code">
  <h2>{reset?'비밀번호 재설정':'학교 이메일 인증'}</h2>
  <p>{reset?'가입한 계정이면 아래 주소로 인증번호를 보내드려요.':'아래 주소로 보낸 인증번호를 입력해 주세요.'}<strong className="code-address">{address}</strong></p>
  <div className="field">
   <div className="row"><label htmlFor="mail-otp">인증번호 6자리</label>
    <span role="timer" className="code-time">{left?'남은 시간 '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0'):'시간 만료'}</span>
   </div>
   <input id="mail-otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required
     autoFocus readOnly={!left} value={code} aria-describedby="code-hint" placeholder="000000"
     onChange={e=>setCode(e.target.value.replace(/\D/g,'').slice(0,6))}/>
   <span className="muted" id="code-hint" role="status">{left?'5분 동안 유효해요. 5회 틀리면 새 번호를 받아야 해요.':'인증 시간이 지났어요. 새 번호를 받아 주세요.'}</span>
  </div>
  <button type="submit" className="btn main" disabled={!left||code.length!==6}><ShieldCheck/>인증번호 확인</button>
  <div className="row">
   <button type="button" className="link" onClick={onCancel}>{reset?'처음부터 다시 하기':'로그인으로 돌아가기'}</button>
   <button type="button" className="link" disabled={cooldown>0} onClick={onResend}>인증번호 다시 받기{cooldown>0?' ('+cooldown+'초)':''}</button>
  </div>
  <Note>받은편지함과 정크 메일함에서 ‘삼육동행’을 찾아보세요. 가장 최근에 받은 번호만 사용할 수 있어요. 다른 사람과 공유하지 마세요.</Note>
 </form>
}

export function ChangePassword({onSave,onCancel}:{onSave:(password:string)=>void;onCancel:()=>void}){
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
  <p>이메일 인증을 마쳤어요. 삼육동행에서만 사용할 새 비밀번호를 입력해 주세요.</p>
  <Field label="새 비밀번호"><input name="password" type="password" autoFocus autoComplete="new-password" minLength={8} maxLength={256} placeholder="8자 이상" required onChange={e=>{e.target.setCustomValidity('');(e.target.form?.elements.namedItem('repeat') as HTMLInputElement)?.setCustomValidity('')}}/></Field>
  <Field label="새 비밀번호 확인"><input name="repeat" type="password" autoComplete="new-password" minLength={8} maxLength={256} required onChange={e=>e.target.setCustomValidity('')}/></Field>
  <button className="btn main" type="submit"><KeyRound/>비밀번호 변경하기</button>
  <button className="link" type="button" onClick={onCancel}>로그인으로 돌아가기</button>
 </form>
}

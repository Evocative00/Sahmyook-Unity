'use client'
import {useEffect,useState,type FormEvent} from 'react'
import {ShieldCheck,KeyRound} from 'lucide-react'
import {Field,Note} from './Ride'

export type PilotRequest={requestType:'VERIFY_EMAIL';idToken:string}|{requestType:'PASSWORD_RESET';email:string}
export type MailChallenge={request:PilotRequest;id:string;expires:number;mistakes:number}

export class MailRequestError extends Error {
 constructor(message:string,readonly status:number,readonly retryAt=0){super(message)}
}

export function waitLabel(seconds:number){
 if(seconds>=3600)return Math.ceil(seconds/3600)+'시간'
 if(seconds>=120)return Math.ceil(seconds/60)+'분'
 return seconds+'초'
}

export async function requestPilot(request:PilotRequest,answer?:{challengeId:string;code:string}){
 const res=await fetch(answer?'/api/auth-mail/confirm':'/api/auth-mail',{
  method:'POST',credentials:'omit',referrerPolicy:'same-origin',redirect:'error',
  headers:{'Content-Type':'application/json'},body:JSON.stringify({...request,...answer}),signal:AbortSignal.timeout(50000)
 }).catch(()=>null)
 const result=await res?.json().catch(()=>null) as {ok?:boolean;challengeId?:string;oobCode?:string;expiresAt?:number}|null|undefined
 const status=res?.status||0
 if(status===429){
  const seconds=Number(res?.headers.get('retry-after'))
  const retryAt=Date.now()+(Number.isInteger(seconds)&&seconds>0?Math.min(seconds,86400):60)*1000
  throw new MailRequestError(answer?'번호 확인 요청이 많아요. 잠시 후 다시 입력해 주세요.':'메일 발송 한도에 도달했어요. 잠시 후 다시 요청하거나 Firebase 링크를 선택하세요.',status,retryAt)
 }
 if(answer&&status===400)throw new MailRequestError('인증번호가 틀렸거나 만료됐어요. 최근에 받은 번호를 확인하거나 새 번호를 받아 주세요.',status)
 if(status===401||status===403)throw new MailRequestError('인증을 계속할 수 없어요. 다시 로그인하거나 Firebase 링크를 이용해 주세요.',status)
 if(status===404)throw new MailRequestError('발송 방식이 바뀌었어요. Firebase 링크를 선택하거나 새로고침해 주세요.',status)
 if(!res?.ok||result?.ok!==true){
  const message=request.requestType==='VERIFY_EMAIL'?'인증 결과를 확인하지 못했어요. 다시 로그인해 보시고 인증 전이면 새 번호나 Firebase 링크를 받아 주세요.':'비밀번호 재설정을 계속할 수 없어요. 가입한 주소를 확인하고 새 번호나 Firebase 링크를 받아 주세요.'
  throw new MailRequestError(answer?message:'발송 결과를 확인하지 못했어요. 새 번호를 요청하거나 Firebase 링크를 선택해 주세요.',status)
 }
 // Use the server clock when available. Phone clocks can be several minutes off.
 const serverTime=Date.parse(res.headers.get('date')||'')
 const remaining=(result.expiresAt??NaN)-(Number.isFinite(serverTime)?serverTime:Date.now())
 return {...result,expires:Date.now()+Math.max(0,Math.min(Number.isFinite(remaining)?remaining:300_000,300_000))}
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
 confirmWait:number
 onConfirm:(code:string)=>void
 onResend:()=>void
 onLink:()=>void
 onCancel:()=>void
}
export function AccountCode({challenge,address,cooldown,confirmWait,onConfirm,onResend,onLink,onCancel}:CodeProps){
 const [code,setCode]=useState('')
 const left=useRemaining(challenge.expires)
 const reset=challenge.request.requestType==='PASSWORD_RESET'
 function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(!left||confirmWait||!/^\d{6}$/.test(code))return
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
  <button type="submit" className="btn main" disabled={!left||!!confirmWait||code.length!==6}><ShieldCheck/>{confirmWait?'다시 확인까지 '+waitLabel(confirmWait):'인증번호 확인'}</button>
  <div className="row">
   <button type="button" className="link" onClick={onCancel}>{reset?'처음부터 다시 하기':'로그인으로 돌아가기'}</button>
   <button type="button" className="link" disabled={cooldown>0} onClick={onResend}>인증번호 다시 받기{cooldown>0?' ('+waitLabel(cooldown)+')':''}</button>
  </div>
  {reset&&<p className="small">첫 로그인 전에는 번호가 오지 않을 수 있어요. 아래에서 Firebase 링크 방식으로 바꾼 뒤 재설정 메일을 요청하세요.</p>}
  <button type="button" className="btn soft" onClick={onLink}>Firebase 링크 방식으로 전환</button>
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

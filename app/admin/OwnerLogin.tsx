'use client'

import {useEffect,useRef,useState,type FormEvent} from 'react'
import {ArrowLeft,ArrowRight,ShieldCheck} from 'lucide-react'
import './owner-login.css'

export default function OwnerLogin({practice=false}:{practice?:boolean}){
 const input=useRef<HTMLInputElement>(null)
 const [pending,setPending]=useState(false)
 const [expired,setExpired]=useState(false)
 const [error,setError]=useState('')

 useEffect(()=>{
  setExpired(new URLSearchParams(window.location.search).get('expired')==='1')
 },[])

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(pending)return
  const key=input.current?.value.trim()
  if(!key){setError('운영자 키를 입력해 주세요.');input.current?.focus();return}
  setPending(true);setError('');setExpired(false)
  try{
   const response=await fetch('/owner',{
    method:'POST',headers:{'Content-Type':'application/json','X-Ride':'1'},
    body:JSON.stringify({action:'login',key}),cache:'no-store',redirect:'error'
   })
   if(response.ok){
    if(input.current)input.current.value=''
    window.location.replace(practice?'/admin/practice':'/admin')
    return
   }
   const result=await response.json().catch(()=>null) as {error?:string}|null
   setError(result?.error||(response.status===429?'시도 횟수가 많습니다. 잠시 후 다시 시도해 주세요.':'로그인하지 못했습니다. 운영자 키를 확인해 주세요.'))
   if(response.status===401)input.current?.select()
  }catch{
   setError('서버에 연결하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.')
  }
  setPending(false)
 }

 return <main className="owner-login">
  <div className="owner-login-panel">
   <a className="brand" href="/#home"><img src="/syu.png" width="36" height="36" alt="삼육대학교"/>삼육동행</a>
   <section aria-labelledby="owner-title">
    <div className="owner-login-heading">
     <ShieldCheck size={30} aria-hidden="true"/>
     <h1 id="owner-title">운영자 로그인</h1>
    </div>
    <p>{practice?'운영자만 신청과 후원을 연습할 수 있습니다. 로그인하면 연습 화면이 열립니다.':'신청 내역과 후원금 정산을 관리하는 운영자 전용 페이지입니다.'}</p>
    {expired&&<p className="owner-login-expired" role="status">로그인이 만료되었습니다. 다시 로그인해 주세요.</p>}
    <form method="post" action="/owner" onSubmit={submit} aria-busy={pending}>
     <label htmlFor="owner-key">운영자 키</label>
     <input id="owner-key" type="password" ref={input} required readOnly={pending} autoComplete="current-password" autoCapitalize="none" spellCheck={false}
      aria-describedby="owner-help owner-error" placeholder="발급받은 키를 입력하세요"/>
     <p id="owner-error" role="alert">{error}</p>
     <button type="submit" className="btn main" disabled={pending}>{pending?'확인 중…':'로그인'}<ArrowRight aria-hidden="true"/></button>
    </form>
    <p id="owner-help">운영자 키는 다른 사람과 공유하지 마세요. 키를 잃어버렸다면 배포 담당자에게 재발급을 요청하세요.</p>
   </section>
   <a className="owner-login-back" href="/#home"><ArrowLeft size={17} aria-hidden="true"/>삼육동행 홈으로</a>
  </div>
 </main>
}

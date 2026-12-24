'use client'
import {useEffect,useRef,useState} from 'react'
import {MailNotSentError} from './auth/mail-request'

type Turnstile={
 render:(el:HTMLElement,options:Record<string,unknown>)=>string
 remove:(id:string)=>void
}
type Check={siteKey:string;resolve:(token:string)=>void;reject:(error:Error)=>void}
const failed=()=>new MailNotSentError('보안 확인을 마치지 못했어요. 네트워크를 확인한 뒤 다시 요청하거나 Firebase 링크를 선택해 주세요.',428)
const timeout=()=>new MailNotSentError('보안 확인 시간이 지났어요. 인증번호를 다시 요청해 주세요.',428)

let loading:Promise<Turnstile>|undefined
function loadWidget(){
 const api=()=>(window as Window & {turnstile?:Turnstile}).turnstile
 if(loading)return loading
 loading=new Promise<Turnstile>((resolve,reject)=>{
  const script=document.createElement('script')
  const stop=()=>{
   clearTimeout(timer)
   script.remove()
   loading=undefined
   reject(failed())
  }
  const timer=setTimeout(stop,15000)
  script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
  script.async=true
  script.onerror=stop
  script.onload=()=>{
   clearTimeout(timer)
   const widget=api()
   if(!widget?.render)return stop()
   resolve(widget)
  }
  document.head.appendChild(script)
 })
 return loading
}

// This lives outside the disabled account fieldset. The widget only sees
// the public site key and a constant action, never the account or code.
export function useMailGuard(){
 const [check,setCheck]=useState<Check|null>(null)
 const host=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  const el=host.current
  if(!check||!el)return
  let closed=false,remove:(()=>void)|undefined
  loadWidget().then(api=>{
   if(closed)return
   const id=api.render(el,{
    sitekey:check.siteKey,action:'school_mail',language:'ko',appearance:'interaction-only',
    size:el.clientWidth<310?'compact':'flexible',retry:'never','response-field':false,
    callback:check.resolve,
    'before-interactive-callback':()=>el.scrollIntoView({block:'center'}),
    'error-callback':()=>{check.reject(failed());return true},
    'expired-callback':()=>check.reject(timeout()),
    'timeout-callback':()=>check.reject(timeout()),
    'unsupported-callback':()=>check.reject(failed())
   })
   remove=()=>api.remove(id)
  }).catch(()=>{if(!closed)check.reject(failed())})
  return ()=>{closed=true;remove?.()}
 },[check])

 async function verify(siteKey:string,signal:AbortSignal){
  signal.throwIfAborted()
  let cancel:(()=>void)|undefined
  try{
   return await new Promise<string>((resolve,reject)=>{
    const abort=()=>reject(signal.reason)
    const timer=setTimeout(()=>reject(timeout()),120000)
    signal.addEventListener('abort',abort,{once:true})
    cancel=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort)}
    setCheck({siteKey,resolve,reject})
   })
  }finally{
   cancel?.()
   setCheck(null)
  }
 }
 const panel=check&&<section className="stack" aria-label="인증번호 발송 전 보안 확인">
  <p role="status">자동 발송을 막기 위해 확인 중이에요. 확인란이 나타나면 선택해 주세요.</p>
  <div ref={host}/>
  <button type="button" className="btn soft" onClick={()=>check.reject(new MailNotSentError('보안 확인을 취소했어요. 새 번호는 보내지 않았어요.',428))}>확인 취소</button>
 </section>
 return {verify,panel}
}

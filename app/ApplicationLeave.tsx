'use client'

import {useLayoutEffect,useRef,type RefObject} from 'react'
import {createPortal} from 'react-dom'
import './application-leave.css'

export type ApplicationGuard={ask:(leave:()=>void)=>void;finish:()=>void;handleHash:()=>boolean}
type Props={guard?:RefObject<ApplicationGuard|null>;hasAmount:boolean;hasReceipt:boolean}

// The Navigation API can cancel a hash change before it touches the history stack.
// Older webviews only report the new hash once the location has already changed.
type HashNavigation=Event & {
 hashChange:boolean;navigationType:string;destination:{url:string;index:number}
}
type Navigation=EventTarget & {currentEntry:{index:number}|null}
const isForm=(hash:string)=>hash==='#apply'||hash==='#apply/personal'

export function ApplicationLeave({guard,hasAmount,hasReceipt}:Props){
 const modal=useRef<HTMLDialogElement>(null)
 const leave=useRef<()=>void>(undefined)
 const stay=useRef<()=>void>(undefined)
 useLayoutEffect(()=>{
  const dialog=modal.current!
  const navigation=(window as Window & {navigation?:Navigation}).navigation
  const restoration=history.scrollRestoration
  history.scrollRestoration='manual'
  let active=true,top=window.scrollY
  let route=location.href,entry=history.state,index=navigation?.currentEntry?.index
  let returning:(()=>void)|undefined
  const remember=()=>{if(!dialog.open&&location.href===route)top=window.scrollY}
  const restore=()=>window.scrollTo({top,behavior:'instant'})
  function finish(){
   if(!active)return
   active=false
   leave.current=stay.current=undefined
   if(guard?.current===controller)guard.current=null
   history.scrollRestoration=restoration
   if(dialog.open)dialog.close()
   window.removeEventListener('scroll',remember)
   window.removeEventListener('click',click,true)
   window.removeEventListener('beforeunload',unload)
   navigation?.removeEventListener('navigate',navigate)
  }
  function ask(next:()=>void){
   if(!active||dialog.open)return
   remember()
   leave.current=()=>{finish();next()}
   stay.current=()=>{dialog.close();restore()}
   dialog.showModal()
   dialog.querySelector<HTMLButtonElement>('.main')?.focus({preventScroll:true})
  }
  function unload(e:BeforeUnloadEvent){
   e.preventDefault()
   e.returnValue=true
  }
  function click(e:MouseEvent){
   if(e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return
   const a=e.target instanceof Element?e.target.closest('a[href]'):null
   if(!(a instanceof HTMLAnchorElement)||a.hasAttribute('download')||(a.target&&a.target!=='_self'))return
   const url=new URL(a.href)
   if(url.origin!==location.origin||url.pathname!==location.pathname||url.search!==location.search||isForm(url.hash))return
   e.preventDefault()
   e.stopPropagation()
   ask(()=>location.assign(url.href))
  }
  function navigate(event:Event){
   const e=event as HashNavigation
   if(!e.hashChange||!e.cancelable||isForm(new URL(e.destination.url).hash))return
   const delta=e.destination.index-(navigation?.currentEntry?.index??-1)
   if(e.navigationType==='traverse'&&(!delta||e.destination.index<0))return
   e.preventDefault()
   ask(()=>{
    if(e.navigationType==='traverse')history.go(delta)
    else if(e.navigationType==='replace')location.replace(e.destination.url)
    else location.assign(e.destination.url)
   })
  }
  // Called by Ride before it changes pages. Window hashchange handlers can run
  // in registration order even if a later handler requests the capture phase.
  function handleHash(){
   if(isForm(location.hash)){
    route=location.href;entry=history.state;index=navigation?.currentEntry?.index
    if(!returning)return false
    restore();ask(returning);returning=undefined
    return true
   }
   // Keep Ride mounted and put the address back before presenting the choice.
   const current=navigation?.currentEntry?.index
   if(index!==undefined&&current!==undefined&&index!==current){
    const delta=current-index
    returning=()=>history.go(delta)
    history.go(-delta)
   }else{
    history.pushState(entry,'',route)
    restore();ask(()=>history.back())
   }
   return true
  }
  const controller={ask,finish,handleHash}
  if(guard)guard.current=controller
  window.addEventListener('scroll',remember,{passive:true})
  window.addEventListener('click',click,true)
  window.addEventListener('beforeunload',unload)
  navigation?.addEventListener('navigate',navigate)
  return finish
 },[guard])

 // Inbox actions can temporarily disable Ride's fieldset. Both choices must stay usable.
 return createPortal(<dialog className="application-leave" ref={modal} aria-labelledby="application-leave-title" aria-describedby="application-leave-info"
  onCancel={e=>{e.preventDefault();stay.current?.()}}>
  <h2 id="application-leave-title">신청서에서 나갈까요?</h2>
  <p id="application-leave-info">
   {hasReceipt?'지금 나가면 영수증 사진을 다시 첨부해야 해요.':'아직 교통비 신청을 마치지 않았어요.'}
   {hasAmount&&<> 입력한 금액은 이 탭에서만 유지돼요.</>}
  </p>
  <div>
   <button type="button" className="btn soft" onClick={()=>leave.current?.()}>나가기</button>
   <button type="button" className="btn main" onClick={()=>stay.current?.()}>계속 작성</button>
  </div>
 </dialog>,document.body)
}

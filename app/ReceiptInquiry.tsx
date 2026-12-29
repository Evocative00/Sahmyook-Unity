'use client'
import {useEffect,useRef,useState} from 'react'
import {ChevronRight,MessageCircle,MailCheck} from 'lucide-react'
import {supportContact} from './support-contact'
import type {Dashboard} from './data'
import type {Run} from './Ride'
import './receipt-inquiry.css'

type Props={inquiry:NonNullable<Dashboard['receiptInquiry']>;contact:string;busy:boolean;run:Run;onReview?:()=>void}

// Mount once per private event, including when it first arrives during polling.
// Defer to open dialogs, and leave neither text nor a receipt in shared storage.
export function ReceiptInquiry({inquiry,contact,busy,run,onReview}:Props){
 const deposit=inquiry.kind==='studentDeposit'
 const registration=inquiry.kind==='payoutRegistration'
 const title=registration?'계좌 재등록 요청':deposit?'후원금 입금 확인 요청':inquiry.kind==='donorTransfer'?'후원금 송금 확인 요청':
  inquiry.kind==='donorDelay'?'후원금 수령 확인 안내':'후원금 확인 요청'
 const ref=useRef<HTMLDialogElement>(null)
 const [later,defer]=useState(false)
 const [failed,fail]=useState(false)
 const {kind,href}=supportContact(contact)
 useEffect(()=>{
  const dialog=ref.current!
  if(later)return
  function show(){
   if(dialog.isConnected&&!document.hidden&&!document.querySelector('dialog[open]'))dialog.showModal()
  }
  const frame=requestAnimationFrame(show)
  document.addEventListener('visibilitychange',show)
  document.addEventListener('close',show,true)
  return()=>{
   cancelAnimationFrame(frame)
   document.removeEventListener('visibilitychange',show)
   document.removeEventListener('close',show,true)
   dialog.close()
  }
 },[later])
 async function acknowledge(){
  fail(false)
  if(await run('readNotices',{ids:[inquiry.id]},''))defer(true)
  else fail(true)
 }
 return <>
  <button className="inquiry-banner" type="button" aria-haspopup="dialog" onClick={()=>defer(false)}>
   <MailCheck size={22} aria-hidden="true"/><strong>{title}</strong>
   <span>자세히 보기</span><ChevronRight size={16} aria-hidden="true"/>
  </button>
  <dialog ref={ref} className="inquiry-dialog" aria-labelledby="inquiry-title" aria-describedby="inquiry-text"
   onCancel={e=>{e.preventDefault();defer(true)}}>
   <div className="inquiry-label"><MailCheck size={18} aria-hidden="true"/>운영진 개인 안내</div>
   <h2 id="inquiry-title">{title}</h2>
   <p id="inquiry-text">{inquiry.message}</p>
   {(deposit||registration)&&onReview?<button type="button" className="btn main" disabled={busy}
    onClick={()=>{defer(true);onReview()}}>{registration?'내 신청에서 계좌 등록하기':'신고 확인 및 답변'}</button>
   :href?<a className={'btn '+(kind==='chat'?'inquiry-chat':'main')} href={href}
    target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
    <MessageCircle size={19} aria-hidden="true"/>운영진에게 문의하기
   </a>:<p>마이페이지 하단의 ‘운영진 문의’를 이용해 주세요.</p>}
   {failed&&<p role="alert">읽음 상태를 저장하지 못했어요. 다시 시도해 주세요.</p>}
   <div className="inquiry-actions">
    <button type="button" onClick={()=>defer(true)}>나중에 확인하기</button>
    <button type="button" disabled={busy} onClick={acknowledge}>{deposit||registration?'안내를 읽었어요':'확인했어요'}</button>
   </div>
  </dialog>
 </>
}

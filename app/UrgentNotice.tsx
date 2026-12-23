'use client'
import {useEffect,useRef,useState} from 'react'
import {Megaphone,ChevronRight,X} from 'lucide-react'
import type {Config} from './data'
import './urgent-notice.css'

const receipt='samyook.notice.read'
function Popup({message,onClose,preview=false,id=''}:{message:string;id?:string;onClose:()=>void;preview?:boolean}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{
  const modal=ref.current!
  modal.showModal()
  return()=>modal.close()
 },[])
 function finish(remember:boolean){
  if(!preview&&remember)try{localStorage.setItem(receipt,id)}catch{/* Allow dismissing even with storage disabled. */}
  onClose()
 }
 return <dialog className="urgent-modal" ref={ref} aria-labelledby="urgent-heading" aria-describedby="urgent-body" onCancel={e=>{e.preventDefault();finish(false)}}>
  <div className="row"><h2 id="urgent-heading"><Megaphone size={22}/>{preview?'긴급 공지 미리보기':'긴급 공지'}</h2>
   <button type="button" aria-label="공지 닫기" onClick={()=>finish(false)}><X size={20}/></button>
  </div>
  <p id="urgent-body">{message}</p>
  <button type="button" className="btn main" onClick={()=>finish(false)}>{preview?'미리보기 닫기':'확인했습니다'}</button>
  {!preview&&<button className="link" type="button" onClick={()=>finish(true)}>이 공지 다시 보지 않기</button>}
 </dialog>
}

export function UrgentNotice({config}:{config:Config}){
 const {urgent,urgentId}=config
 const [shown,show]=useState(false)
 useEffect(()=>{
  let seen=false
  try{seen=localStorage.getItem(receipt)===urgentId}catch{}
  show(!!urgent&&!!urgentId&&!seen)
 },[urgentId,urgent])
 if(!urgent||!urgentId)return null
 return <>
  <button type="button" className="urgent-banner" onClick={()=>show(true)} aria-haspopup="dialog"><Megaphone size={19}/><b>긴급 공지</b><span>{urgent}</span><ChevronRight size={19}/></button>
  {shown&&<Popup key={urgentId} message={urgent} id={urgentId} onClose={()=>show(false)}/>}
 </>
}

export function UrgentField({value}:{value:string}){
 const [message,setMessage]=useState(value)
 const [preview,view]=useState(false)
 return <div className="urgent-editor">
  <div className="row"><label htmlFor="urgent-text">긴급 공지 팝업 (선택)</label><span className="small">{message.length} / 240</span></div>
  <textarea id="urgent-text" name="urgent" value={message} rows={3} maxLength={240} placeholder="예시 · 택시 동행 모집 시간이 변경됐습니다. 참여할 회차를 확인하세요." onChange={e=>setMessage(e.target.value)}/>
  <p className="small">설정을 저장하면 모든 참여자 화면에 표시됩니다. 공지 내용을 바꾸면 다시 표시되고, 비워서 저장하면 내려갑니다. 개인정보나 비공개 집결 표식은 적지 마세요.</p>
  <div className="row"><button className="link" type="button" disabled={!message.trim()} onClick={()=>view(true)}>미리보기</button>
  <button className="link danger" type="button" disabled={!message} onClick={()=>setMessage('')}>내용 비우기</button></div>
  {preview&&<Popup preview message={message.trim()} onClose={()=>view(false)}/>}
 </div>
}

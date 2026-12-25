'use client'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ChevronDown,ChevronRight,Info,Megaphone,TriangleAlert,X} from 'lucide-react'
import type {Notice} from './public-feed'
import './urgent-notice.css'

const kinds={info:['공지',Info],caution:['주의',TriangleAlert],urgent:['긴급 공지',Megaphone]} as const
const receipt='samyook.notice.read'
/** Rows shown before the list has to be opened, so notices never push the page far down. */
const atOnce=2
const stamp=(at:number)=>new Date(at).toLocaleString('ko-KR',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Seoul'})
const wasRead=(id:string)=>{try{return localStorage.getItem(receipt)===id}catch{return false}}

export function NoticeDialog({notice:n,onClose,preview=false}:{notice:Notice;onClose:()=>void;preview?:boolean}){
 const ref=useRef<HTMLDialogElement>(null)
 const [label,Icon]=kinds[n.level],page=n.link&&/^#[a-z]/.test(n.link.href)?n.link:null
 // Closed before it leaves the page, so the browser can hand the focus back.
 useLayoutEffect(()=>{
  const modal=ref.current!
  modal.showModal()
  return()=>modal.close()
 },[])
 function finish(remember:boolean){
  if(!preview&&remember)try{localStorage.setItem(receipt,n.id)}catch{/* Allow dismissing even with storage disabled. */}
  onClose()
 }
 return <dialog className={'urgent-modal is-'+n.level} ref={ref} aria-labelledby="urgent-heading" aria-describedby="urgent-body" onCancel={e=>{e.preventDefault();finish(false)}}>
  <div className="row"><span className="notice-kind"><Icon size={20} aria-hidden="true"/>{n.title?label:<h2 id="urgent-heading">{label}{preview&&' 미리보기'}</h2>}</span>
   <button type="button" aria-label="공지 닫기" onClick={()=>finish(false)}><X size={20}/></button>
  </div>
  {n.title&&<h2 id="urgent-heading">{n.title}</h2>}
  {n.postedAt&&<p className="notice-time">{stamp(n.postedAt)} 게시{n.editedAt&&n.editedAt>n.postedAt?' · '+stamp(n.editedAt)+' 수정':''}</p>}
  <p id="urgent-body">{n.body}</p>
  {page&&<a className="btn soft" href={page.href} onClick={()=>finish(false)}>{page.label}</a>}
  <button type="button" className="btn main" onClick={()=>finish(false)}>{preview?'미리보기 닫기':n.level==='urgent'?'확인했습니다':'닫기'}</button>
  {!preview&&n.level==='urgent'&&<button className="link" type="button" onClick={()=>finish(true)}>이 공지 다시 보지 않기</button>}
 </dialog>
}

export function NoticeBar({notices}:{notices:Notice[]}){
 const urgent=notices.find(n=>n.level==='urgent')?.id
 const [open,setOpen]=useState(''),[arrived,setArrived]=useState(''),[all,showAll]=useState(false)
 const atLoad=useRef(urgent),before=useRef<Element|null>(null)
 useEffect(()=>{
  setArrived('')
  if(!urgent||wasRead(urgent))return
  // Opening a dialog takes the focus. That is fine on arrival, but not in the middle of filling in a form.
  if(urgent===atLoad.current){setOpen(urgent);return}
  before.current=document.activeElement
  setArrived(urgent)
 },[urgent])
 const close=()=>{
  setOpen('')
  if(open!==arrived)return
  setArrived('')
  const field=before.current
  setTimeout(()=>{if(field instanceof HTMLElement&&field.isConnected&&field!==document.body)field.focus({preventScroll:true})},0)
 }
 if(!notices.length)return null
 // A late urgent notice floats until it is opened, so nothing moves under the reader's finger.
 const late=notices.find(n=>n.id===arrived),rows=notices.filter(n=>n!==late)
 const shown=all?rows:rows.slice(0,atOnce),reading=notices.find(n=>n.id===open)
 return <>
  {late&&<div className="notice-late" role="alert"><button type="button" onClick={()=>setOpen(late.id)} aria-haspopup="dialog"><Row n={late}/></button></div>}
  {rows.length>0&&<section className="notice-bar" aria-label="운영진 공지">
   {shown.map(n=><button key={n.id} type="button" className={'is-'+n.level} onClick={()=>setOpen(n.id)} aria-haspopup="dialog"><Row n={n}/></button>)}
   {rows.length>atOnce&&<button type="button" className="notice-more" aria-expanded={all} onClick={()=>showAll(!all)}>{all?'공지 접기':'공지 '+(rows.length-atOnce)+'개 더 보기'}<ChevronDown size={16} aria-hidden="true"/></button>}
  </section>}
  {reading&&<NoticeDialog key={reading.id} notice={reading} onClose={close}/>}
 </>
}
function Row({n}:{n:Notice}){
 const [label,Icon]=kinds[n.level]
 return <><Icon size={19} aria-hidden="true"/><span className="notice-text"><b>{label}</b> {n.title||n.body}</span><span className="notice-open">자세히</span><ChevronRight size={18} aria-hidden="true"/></>
}

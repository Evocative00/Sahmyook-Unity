import {useEffect,useRef,useState} from 'react'
import {ChevronRight} from 'lucide-react'
import {checkinClosesAt,checkinRange,ktxWindow} from './ktx-checkin'
import {assemblyEnd,assemblyHours,assemblyPhase,assemblyStart,noticeHidden,noticeHideMs,noticeKey} from './assembly-time'
import {AssemblyCard} from './AssemblyCard'

export function AssemblyNotice({offset,photos,stage}:{offset:number;photos:boolean;stage:'event'|'return'}){
 const ref=useRef<HTMLDialogElement>(null)
 const [time,setTime]=useState(()=>Date.now()+offset)
 const phase=assemblyPhase(time,stage)
 const extended=phase==='extended'
 const finished=phase==='finished'
 const edition=finished?'finished':extended?'slogan':'schedule'
 const showPhotos=!finished&&photos&&time<ktxWindow.end

 // Use the same server clock correction as the photo mission. Timers can be
 // suspended in a background tab, so recheck when the page becomes visible.
 useEffect(()=>{
  let timer:number|undefined
  function tick(){
   window.clearTimeout(timer)
   const now=Date.now()+offset
   setTime(now)
   const next=[assemblyStart,assemblyEnd,ktxWindow.end].find(t=>t>now)
   if(next!==undefined)timer=window.setTimeout(tick,next-now)
  }
  tick()
  document.addEventListener('visibilitychange',tick)
  window.addEventListener('pageshow',tick)
  return ()=>{
   window.clearTimeout(timer)
   document.removeEventListener('visibilitychange',tick)
   window.removeEventListener('pageshow',tick)
  }
 },[offset])

 // Recheck on home entry and when the poster replaces the schedule.
 // The photo cutoff and ordinary dashboard refreshes are not new notices.
 useEffect(()=>{
  function hidden(now:number){
   try{return noticeHidden(now,edition,localStorage)}catch{return false}
  }
  const modal=ref.current
  if(!modal||hidden(Date.now()+offset))return
  // Hash navigation can leave focus on the link used to return home.
  const entryLink=document.activeElement?.closest('a')
  let interrupted=false
  const stop=()=>{interrupted=true}
  window.addEventListener('pointerdown',stop,{once:true})
  window.addEventListener('keydown',stop,{once:true})
  const rider=document.querySelector('.home-top .route-rider')
  const motion=rider?.getAnimations?.()??[]
  Promise.allSettled(motion.map(a=>a.finished)).then(()=>{
   const now=Date.now()+offset
   if(interrupted||!modal.isConnected||document.hidden||!assemblyPhase(now,stage)||hidden(now))return
   if(document.querySelector('dialog[open]'))return
   if(document.activeElement!==document.body&&document.activeElement!==entryLink)return
   modal.showModal()
  })
  return ()=>{
   stop()
   window.removeEventListener('pointerdown',stop)
   window.removeEventListener('keydown',stop)
  }
 },[edition,stage])

 if(!phase)return null
 function close(){ref.current?.close()}
 function hide(){
  try{localStorage.setItem(noticeKey(edition),String(Date.now()+offset+noticeHideMs))}catch{}
  close()
 }
 return <>
  <div className="assembly-schedule">
   <span>학생총회 <b>{finished?'종료':extended?'진행 중':assemblyHours}</b></span>
   {showPhotos&&<span>현장 사진 인증 <b>{extended?checkinClosesAt+'까지':checkinRange}</b></span>}
  </div>
  <button className="link assembly-reopen" type="button" aria-haspopup="dialog"
   onClick={()=>{if(assemblyPhase(Date.now()+offset,stage))ref.current?.showModal()}}>
   총회 안내 다시 보기<ChevronRight size={16} aria-hidden="true"/>
  </button>
  <dialog ref={ref} className={finished?'assembly-notice assembly-finished':extended?'assembly-notice assembly-live':'assembly-notice'} aria-labelledby="assembly-title" aria-describedby="assembly-where">
   <AssemblyCard phase={phase} photos={showPhotos} onHide={hide} onClose={close}/>
  </dialog>
 </>
}

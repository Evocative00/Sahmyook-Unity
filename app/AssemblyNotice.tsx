import {useEffect,useRef,useState} from 'react'
import {ChevronRight} from 'lucide-react'
import {ktxEvent} from './ktx'
import {checkinClosesAt,checkinRange,ktxWindow} from './ktx-checkin'
import {assemblyEnd,assemblyHours,assemblyPhase,assemblyStart} from './assembly-time'
import {AssemblyCard} from './AssemblyCard'

const untilKey='samyook.assembly.'+ktxEvent+'.until'
function hidden(now:number){
 try{return Number(localStorage.getItem(untilKey))>now}catch{return false}
}

export function AssemblyNotice({offset,photos}:{offset:number;photos:boolean}){
 const ref=useRef<HTMLDialogElement>(null)
 const [time,setTime]=useState(()=>Date.now()+offset)
 const phase=assemblyPhase(time)
 const extended=phase==='extended'
 const showPhotos=photos&&time<ktxWindow.end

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

 // Each visit mounts a fresh notice. Only the explicit 24-hour opt-out persists.
 useEffect(()=>{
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
   if(interrupted||!modal.isConnected||document.hidden||!assemblyPhase(now)||hidden(now))return
   if(document.querySelector('dialog[open]'))return
   if(document.activeElement!==document.body&&document.activeElement!==entryLink)return
   modal.showModal()
  })
  return ()=>{
   stop()
   window.removeEventListener('pointerdown',stop)
   window.removeEventListener('keydown',stop)
  }
 },[])

 if(!phase)return null
 function close(){ref.current?.close()}
 function hide(){
  try{localStorage.setItem(untilKey,String(Date.now()+offset+86_400_000))}catch{}
  close()
 }
 return <>
  <div className="assembly-schedule">
   <span>학생총회 <b>{extended?'진행 중':assemblyHours}</b></span>
   {showPhotos&&<span>현장 사진 인증 <b>{extended?checkinClosesAt+'까지':checkinRange}</b></span>}
  </div>
  <button className="link assembly-reopen" type="button" aria-haspopup="dialog"
   onClick={()=>{if(assemblyPhase(Date.now()+offset))ref.current?.showModal()}}>
   총회 안내 다시 보기<ChevronRight size={16} aria-hidden="true"/>
  </button>
  <dialog ref={ref} className={extended?'assembly-notice assembly-live':'assembly-notice'} aria-labelledby="assembly-title" aria-describedby="assembly-where">
   <AssemblyCard phase={phase} photos={showPhotos} onHide={hide} onClose={close}/>
  </dialog>
 </>
}

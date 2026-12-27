import {useEffect,useRef,useState} from 'react'
import {ChevronRight} from 'lucide-react'
import {ktxEvent} from './ktx'
import {ktxWindow} from './ktx-checkin'
import {assemblyHours,assemblyPhase,assemblyStart} from './assembly-time'
import {AssemblyCard} from './AssemblyCard'

const key='samyook.assembly.'+ktxEvent
const untilKey=key+'.until'
let seen=false
function hidden(now:number){
 if(seen)return true
 try{if(sessionStorage.getItem(key))return true}catch{}
 try{return Number(localStorage.getItem(untilKey))>now}catch{return false}
}

export function AssemblyNotice({offset}:{offset:number}){
 const ref=useRef<HTMLDialogElement>(null)
 const [phase,setPhase]=useState(()=>assemblyPhase(Date.now()+offset))

 // Use the same server clock correction as the photo mission. Timers can be
 // suspended in a background tab, so recheck when the page becomes visible.
 useEffect(()=>{
  let timer:number|undefined
  function tick(){
   window.clearTimeout(timer)
   const now=Date.now()+offset
   const next=assemblyPhase(now)
   setPhase(next)
   if(next)timer=window.setTimeout(tick,(next==='upcoming'?assemblyStart:ktxWindow.end)-now)
   else ref.current?.close()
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

 // Only on home entry. A later polling response must never take focus.
 useEffect(()=>{
  const modal=ref.current
  if(!modal||hidden(Date.now()+offset))return
  let interrupted=false
  const stop=()=>{interrupted=true}
  window.addEventListener('pointerdown',stop,{once:true})
  window.addEventListener('keydown',stop,{once:true})
  const rider=document.querySelector('.home-top .route-rider')
  const motion=rider?.getAnimations?.()??[]
  Promise.allSettled(motion.map(a=>a.finished)).then(()=>{
   const now=Date.now()+offset
   if(interrupted||!modal.isConnected||document.hidden||!assemblyPhase(now)||hidden(now))return
   if(document.querySelector('dialog[open]')||document.activeElement!==document.body)return
   modal.showModal()
   seen=true
   try{sessionStorage.setItem(key,'1')}catch{}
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
  <button className="link assembly-reopen" type="button" aria-haspopup="dialog"
   onClick={()=>{if(assemblyPhase(Date.now()+offset))ref.current?.showModal()}}>
   총회 안내 다시 보기<ChevronRight size={16} aria-hidden="true"/>
  </button>
  <dialog ref={ref} className="assembly-notice" aria-labelledby="assembly-title" aria-describedby="assembly-where">
   <AssemblyCard started={phase==='started'} hours={assemblyHours} onHide={hide} onClose={close}/>
  </dialog>
 </>
}

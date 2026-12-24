'use client'
import {useContext,useEffect,useState,createContext,type ReactNode} from 'react'
import {Clock3} from 'lucide-react'

export const ServerOffset=createContext(0)
const localTime=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})

export function OfferClock({expiresAt,children}:{expiresAt:number;children:ReactNode}){
 const offset=useContext(ServerOffset)
 const [now,tick]=useState(Date.now)
 const left=Math.max(0,Math.ceil((expiresAt-now-offset)/1000)),ended=left===0
 useEffect(()=>{
  if(ended)return
  const update=()=>tick(Date.now())
  const timer=setInterval(update,1000)
  document.addEventListener('visibilitychange',update)
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',update)}
 },[ended])
 if(!left)return <p role="status" className="offer-clock urgent">동의 시간이 끝났어요. 새로고침해서 연결 상태를 확인해 주세요.</p>
 return <>
  <div className={'offer-clock'+(left<=300?' urgent':'')}>
   <div><Clock3 size={18}/><b>동의 마감까지</b>
    <strong role="timer" aria-label="남은 시간">{Math.floor(left/60)}:{String(left%60).padStart(2,'0')}</strong></div>
   <p>한국 시간 {localTime.format(expiresAt)}까지 동의하지 않으면 이 금액만 다시 후원 대기 상태로 돌아가요.</p>
  </div>
  {children}
 </>
}

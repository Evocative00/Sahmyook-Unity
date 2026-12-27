import {useEffect,useState} from 'react'

const format=new Intl.NumberFormat('ko-KR')

function MemberNumber({total}:{total:number}){
 // Count up once on entry. Later dashboard reads use the current total immediately.
 const [initial]=useState(total)
 const [shown,setShown]=useState(0)
 useEffect(()=>{
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){
   setShown(initial)
   return
  }
  const start=performance.now()
  let frame:number
  function tick(now:number){
   const t=Math.min(1,Math.max(0,(now-start)/1100))
   setShown(Math.round(initial*(1-(1-t)**3)))
   if(t<1)frame=requestAnimationFrame(tick)
  }
  frame=requestAnimationFrame(tick)
  return ()=>cancelAnimationFrame(frame)
 },[initial])
 // The real total reserves space and is the only number read by assistive tech.
 return <strong><span>{format.format(total)}</span><span aria-hidden="true">{format.format(initial===total?shown:total)}</span>명</strong>
}

export function MemberCount({total}:{total?:number}){
 if(!total||!Number.isSafeInteger(total)||total<1)return null
 return <div className="home-members">
  <p>
   <svg width="32" height="24" viewBox="0 0 32 24" fill="none" aria-hidden="true">
    <g fill="#8bbcff">
     <circle cx="6.5" cy="8" r="3.5"/><circle cx="25.5" cy="8" r="3.5"/>
     <rect x="0" y="13" width="13" height="7" rx="3.5"/><rect x="19" y="13" width="13" height="7" rx="3.5"/>
    </g>
    <g fill="currentColor" stroke="white" strokeWidth="1.6">
     <circle cx="16" cy="6.5" r="5.4"/>
     <path d="M6.6 19.8c.5-5 4-7.4 9.4-7.4s8.9 2.4 9.4 7.4c.2 1.8-1.2 3-3 3H9.6c-1.8 0-3.2-1.2-3-3Z"/>
    </g>
   </svg>
   <span>지금까지 <MemberNumber total={total}/>이 삼육동행에 함께했어요</span>
  </p>
  <small>이메일 인증 회원 기준</small>
 </div>
}

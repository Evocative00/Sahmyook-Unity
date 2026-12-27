import {useEffect,useMemo,useReducer} from 'react'
import type {Dashboard,TripSlot} from './data'
import {cutoff} from './taxi-rooms'
export {cutoff,phase} from './taxi-rooms'

const localTime=new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Seoul'})
export const when=(v:number)=>localTime.format(v)
export function routeName(t:Pick<TripSlot,'direction'|'destination'>){
 return t.direction==='inbound'?t.destination+' → 삼육대':'삼육대 → '+t.destination
}

// Update local reminders between dashboard reads. No extra network requests.
export function useTripTime(data:Dashboard,minuteTick=false){
 const {serverNow,taxi:{slots,currents,current}}=data
 const [,tick]=useReducer(n=>n+1,0)
 const offset=useMemo(()=>serverNow-Date.now(),[serverNow])
 const now=serverNow?Date.now()+offset:0
 const trips=currents??(current?[current]:[])
 const countdown=trips.some(t=>(t.pinUntil||0)>now)
 const boundary=slots.reduce((next,t)=>{
  for(const stamp of [t.opensAt,cutoff(t),t.departure])if(stamp&&stamp>now)next=Math.min(next,stamp)
  return next
 },trips.reduce((next,t)=>{
  for(const stamp of [t.departure-900000,t.departure-300000,t.pinUntil])if(stamp&&stamp>now)next=Math.min(next,stamp)
  return next
 },Infinity))
 useEffect(()=>{
  if(!serverNow)return
  const delay=Math.min(boundary-now,trips.length?(countdown?1000:15000):Infinity,minuteTick?60000-now%60000:Infinity)
  const timer=delay>0&&delay<=2147483647?setTimeout(tick,delay):undefined
  document.addEventListener('visibilitychange',tick)
  return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',tick)}
 },[serverNow,trips.length,countdown,boundary,now,minuteTick])
 return now
}

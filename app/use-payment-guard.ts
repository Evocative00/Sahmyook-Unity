import {useCallback,useEffect,useRef,useState} from 'react'
import type {RecordView} from './data'
import {onPaymentStop,stopPayment,type PaymentSignal} from './payment-visibility'

type Ref=Pick<RecordView,'id'|'rev'>
const key=({id,rev}:Ref)=>id+':'+rev

// Keep the stop state outside the cards. Switching tabs, changing pages, or receiving
// a late copy of the same snapshot must not restore stale payment instructions.
export function usePaymentGuard(giving:RecordView[],stale:boolean,refresh:()=>void){
 const signals=useRef(new Map<string,PaymentSignal>())
 const [snapshot,update]=useState(signals.current)
 const remember=useCallback((row:Ref,signal:PaymentSignal)=>{
  const k=key(row),previous=signals.current.get(k)
  if(previous==='stop'||previous===signal)return false
  signals.current=new Map(signals.current).set(k,signal)
  update(signals.current)
  return true
 },[])
 const publish=useCallback((row:Ref,signal:PaymentSignal)=>{
  if(remember(row,signal))stopPayment(row.id,row.rev,signal)
 },[remember])
 useEffect(()=>{
  const disposers=giving.filter(r=>r.state==='authorized').map(row=>
   onPaymentStop(row.id,row.rev,signal=>{
    if(remember(row,signal)&&signal!=='checking')refresh()
   }))
  return ()=>{for(const close of disposers)close?.()}
 },[giving,remember,refresh])
 // A sender could close its tab while a notification is in flight.
 useEffect(()=>{
  const timers=Array.from(snapshot).filter(([,s])=>s==='checking').map(([k])=>setTimeout(()=>{
   const [id,rev]=k.split(':')
   if(signals.current.get(k)==='checking'){remember({id,rev:Number(rev)},'verify');refresh()}
  },20000))
  return ()=>timers.forEach(clearTimeout)
 },[snapshot,remember,refresh])
 return {
  publish,
  current:(row:Ref)=>signals.current.get(key(row)),
  blocked:(row:Ref)=>snapshot.get(key(row))==='stop'?'stop' as const:
   stale?'stale' as const:snapshot.get(key(row))
 }
}

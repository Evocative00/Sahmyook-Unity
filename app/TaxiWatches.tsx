import {createContext,useContext,useEffect,useMemo,useReducer,useState} from 'react'
import {BellRing,ChevronRight,X} from 'lucide-react'
import type {Dashboard} from './data'
import {currentLogin,taxiWatchKey} from './student-session'
import {activeWatches,canWatch,restoreWatches,sameWatch,vacancies,watchDeadline,type TaxiWatch,type Vacancy} from './taxi-watch'
import {cutoff,hhmm} from './taxi-rooms'
import {directionTag} from './taxi-text'
import './taxi-watches.css'

type Selection={items:TaxiWatch[];read:string[]}
function stored(expires:number,day:string):Selection{
 try{return restoreWatches(sessionStorage.getItem(taxiWatchKey),expires,day)}
 catch{return {items:[],read:[]}}
}

// Use the existing signed-in dashboard refresh and browser notification opt-in.
// This tab stores only preferences and read markers, never login tokens or a roster.
export function useTaxiWatches(data:Dashboard,offset:number,consolePage:boolean,onReview:(room:Vacancy)=>void){
 const login=!consolePage&&data.serverNow?currentLogin():null
 const day=data.config.date,expires=login?.expiresAt??0
 const owner=login?login.session+day:''
 const [revision,tick]=useReducer(n=>n+1,0)
 const now=useMemo(()=>Date.now()+offset,[offset,revision,data.serverNow])
 const eligible=!!owner&&expires>now&&canWatch(data)
 const [local,setLocal]=useState<(Selection&{owner:string})>()
 const initial=useMemo(()=>owner?stored(expires,day):{items:[],read:[]},[owner,expires,day])
 const state=local?.owner===owner?local:initial
 const {items,rooms,read,next}=useMemo(()=>{
  const items=eligible?activeWatches(state.items,data.taxi,now):[]
  const rooms=vacancies(items,data.taxi.slots,now,state.read)
  const read=rooms.filter(r=>r.read).map(r=>r.id)
  const next=items.length?Math.min(expires,...items.map(w=>watchDeadline(w,data.taxi.slots)),
    ...data.taxi.slots.map(cutoff).filter(at=>at>now)):Infinity
  return {items,rooms,read,next}
 },[data.taxi,eligible,expires,state,now])
 useEffect(()=>{
  if(!Number.isFinite(next))return
  const timer=setTimeout(tick,Math.min(2147483647,Math.max(1,next-Date.now()-offset+20)))
  return()=>clearTimeout(timer)
 },[next,offset])
 // Remove stale read markers when a room fills. A genuinely reopened seat may notify again.
 useEffect(()=>{
  if(!owner){if(local)setLocal(undefined);return}
  if(items.length!==state.items.length||read.length!==state.read.length)setLocal({owner,items,read})
 },[owner,local,items,read,state])
 const encoded=items.length?JSON.stringify({day,expires,items,read}):''
 useEffect(()=>{
  if(!owner)return
  try{
   if(encoded)sessionStorage.setItem(taxiWatchKey,encoded)
   else sessionStorage.removeItem(taxiWatchKey)
  }catch{/* In-memory alerts still work if tab storage is full. */}
 },[owner,encoded])
 function save(next:TaxiWatch[],seen=read){
  if(eligible&&currentLogin()?.session===login?.session)setLocal({owner,items:next,read:seen})
 }
 function mark(room?:Vacancy){
  save(items,rooms.filter(r=>!room||r.read||r.id===room.id).map(r=>r.id))
 }
 return eligible?{items,rooms,mark,
  add:(watch:TaxiWatch)=>{if(!items.some(w=>sameWatch(w,watch)))save([...items,watch])},
  remove:(watch:TaxiWatch)=>save(items.filter(w=>!sameWatch(w,watch))),
  review:(room:Vacancy)=>{if(rooms.some(r=>r.id===room.id)){mark(room);onReview(room)}}
 }:null
}

export const TaxiWatches=createContext<ReturnType<typeof useTaxiWatches>>(null)

export function VacancyBanner(){
 const watches=useContext(TaxiWatches)
 const room=watches?.rooms.find(r=>!r.read)
 if(!room||!watches)return null
 return <aside className="tx-vacancy" aria-label="택시 동행 빈자리">
  <button type="button" className="tx-vacancy-room" onClick={()=>watches.review(room)}>
   <BellRing size={20} aria-hidden="true"/><span role="status">
    <b>{room.destination} {directionTag[room.direction]} · {hhmm(room.departure)} 출발</b>
    <span>{room.team}조에 빈자리가 있어요 · 방 확인</span>
   </span><ChevronRight size={18} aria-hidden="true"/>
  </button>
  <button type="button" aria-label="빈자리 알림 읽음 처리" onClick={()=>watches.mark(room)}><X size={18}/></button>
 </aside>
}

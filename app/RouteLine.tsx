import {useState,type CSSProperties} from 'react'
import {phases,type Phase} from './data'

const stops=Object.entries(phases) as [Phase,string][]

/** The event as a bus route: Suya rides to the current stop while Suho waits at the last one. */
export function RouteLine({stage}:{stage:Phase}){
 const at=Math.max(0,stops.findIndex(([id])=>id===stage))
 // Don't let the progress line outrun Suya on a slow first visit.
 const [rider,setRider]=useState<'waiting'|'ready'|'error'>('waiting')
 return <div className={'route'+(at===stops.length-1?' is-arrived':'')} style={{'--stop':at} as CSSProperties}
  data-event-ride={at>0&&rider!=='error'?rider:undefined}>
  <img className="route-rider" src="/suya-320.webp" alt="" width="104" height="102"
   onLoad={()=>setRider('ready')} onError={()=>setRider('error')}/>
  <img className="route-friend" src="/suho-320.webp" alt="" width="104" height="102"/>
  <ol aria-label="행사 진행 단계">{stops.map(([id,label],i)=>
   <li key={id} className={i===at-1?'is-past is-previous':i<at?'is-past':undefined} aria-current={i===at?'step':undefined}>{label}</li>)}</ol>
 </div>
}

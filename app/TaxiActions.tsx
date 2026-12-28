import {useLayoutEffect,useRef,useState} from 'react'
import {Check} from 'lucide-react'
import type {MyTrip} from './data'
import type {Run} from './Ride'
import {actionText,leaveText} from './taxi-text'
import {routeName,when} from './taxi-time'

type Props={trip:MyTrip;run:Run}

function LeaveDialog({trip:t,run,close}:Props&{close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null)
 const [state,setState]=useState<'idle'|'busy'|'failed'>('idle')
 const busy=state==='busy'
 useLayoutEffect(()=>{
  const dialog=ref.current!
  dialog.showModal()
  return()=>dialog.close()
 },[])
 // The trip stays on screen until the server confirms and a fresh read removes it.
 async function leave(){
  if(busy)return
  setState('busy')
  if(await run('taxiLeave',{trip:t.id,stamp:t.stamp},'동행에서 나왔어요.','taxi'))close()
  else setState('failed')
 }
 return <dialog className="tx-dialog" ref={ref} aria-labelledby="leave-title" aria-describedby="leave-body"
  onCancel={e=>{e.preventDefault();if(!busy)close()}}>
  <h2 id="leave-title">{leaveText.title}</h2>
  <div id="leave-body">
   <p>{leaveText.body}</p>
   <p className="tx-dialog-trip"><b>{routeName(t)}</b>{when(t.departure)} 출발 · {t.team}조</p>
   <p className="small">{t.leader&&leaveText.leader+' '}{t.size===1?leaveText.last:leaveText.open}</p>
  </div>
  {state==='failed'&&<p className="small danger" role="alert">{leaveText.failed}</p>}
  <div className="pair">
   <button type="button" className="btn soft" autoFocus disabled={busy} onClick={close}>{leaveText.stay}</button>
   <button type="button" className="btn tx-leave" disabled={busy} aria-busy={busy} onClick={leave}>{busy?leaveText.busy:leaveText.confirm}</button>
  </div>
 </dialog>
}

export function LeaveTrip({trip,run}:Props){
 const [open,setOpen]=useState(false)
 return <>
  <button type="button" className="btn tx-leave" aria-label={leaveText.confirm} aria-haspopup="dialog" onClick={()=>setOpen(true)}>
   <span className="tx-wide">동행 </span>나가기</button>
  {open&&<LeaveDialog trip={trip} run={run} close={()=>setOpen(false)}/>}
 </>
}

// `active` follows the server's rule: arrival opens 15 minutes before departure.
// Confirming is optional and never blocks arrival, so both keep their own state.
export function TripActions({trip:t,run,active}:Props&{active:boolean}){
 const ref={trip:t.id,stamp:t.stamp}
 const arrived=!!t.arrived
 const ready=arrived||!!t.roster?.find(p=>p.me)?.ready
 return <div className="tx-act">
  <div className="tx-act-row" role="group" aria-label="내 참여 상태">
   {t.selfService&&(ready
    ?<span className="btn done"><Check aria-hidden="true"/>{actionText.readyDone}</span>
    :<button type="button" className={'btn '+(active?'soft':'main')}
      onClick={()=>run('taxiSignal',{...ref,signal:'ready'},'참여 의사를 알렸어요.')}>{actionText.ready}</button>)}
   {arrived
    ?<span className="btn done"><Check aria-hidden="true"/>{actionText.arriveDone}</span>
    :<button type="button" className={'btn '+(active?'main':'soft')} disabled={!active} aria-describedby={active?undefined:'arrive-soon'}
      onClick={()=>run('taxiArrive',{...ref,arrived:true},'도착을 표시했어요.')}>{actionText.arrive}</button>}
   <LeaveTrip trip={t} run={run}/>
  </div>
  {!active&&!arrived&&<p className="small" id="arrive-soon">{actionText.arriveSoon}</p>}
 </div>
}

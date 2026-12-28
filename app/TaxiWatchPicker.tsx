import {useId,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {Bell,BellRing,Check,X} from 'lucide-react'
import type {TaxiDirection,TripSlot} from './data'
import {sameWatch,type TaxiWatch} from './taxi-watch'
import {StationPicker} from './StationPicker'
import {stationOptions} from './taxi-station-choices'
import {watchTimes} from './taxi-watch-times'
import {hhmm} from './taxi-rooms'
import {directionTag} from './taxi-text'
import './taxi-watch-picker.css'

type Props={
 slots:TripSlot[];leg:TaxiDirection;now:number;initialQuery:string;initialArea:string
 watches:TaxiWatch[];add:(watch:TaxiWatch)=>void;remove:(watch:TaxiWatch)=>void
}

const date=new Intl.DateTimeFormat('ko-KR',{month:'numeric',day:'numeric',timeZone:'Asia/Seoul'})
function range(w:TaxiWatch){
 const end=date.format(w.to)===date.format(w.from)?'':date.format(w.to)+' '
 return date.format(w.from)+' '+hhmm(w.from)+(w.to===w.from?'':'~'+end+hhmm(w.to))
}

export function TaxiWatchPicker(props:Props){
 const [open,setOpen]=useState(false)
 const [saved,setSaved]=useState<TaxiWatch>()
 const {watches}=props
 return <>
  <button type="button" className="btn tx-watch-open" aria-haspopup="dialog" onClick={()=>{setSaved(undefined);setOpen(true)}}>
   {watches.length?<BellRing aria-hidden="true"/>:<Bell aria-hidden="true"/>}
   빈자리 알림{watches.length>0&&<span>{watches.length}건</span>}
  </button>
  {saved&&watches.some(w=>sameWatch(w,saved))&&<div className="tx-watch-saved" role="status">
   <Check size={17} aria-hidden="true"/><div><b>{saved.destination} · {range(saved)} 알림을 등록했어요.</b>
    <p>이 탭을 열어 두세요. 상단 알림함에서 브라우저 알림도 켤 수 있어요.</p>
   </div>
  </div>}
  {open&&<WatchDialog {...props} close={()=>setOpen(false)} add={w=>{props.add(w);setSaved(w);setOpen(false)}}/>}
 </>
}

function WatchDialog({slots,leg,now,initialQuery,initialArea,watches,add,remove,close}:Props&{close:()=>void}){
 const title=useId()
 const dialog=useRef<HTMLDialogElement>(null)
 useLayoutEffect(()=>{
  const el=dialog.current!
  el.showModal()
  return()=>el.close()
 },[])
 const [destination,pick]=useState('')
 const [from,start]=useState(0)
 const [to,end]=useState(0)
 const choices=useMemo(()=>stationOptions(slots,leg,now),[slots,leg,now])
 const times=watchTimes(slots,leg,destination,now)
 const watch={direction:leg,destination,from,to}
 const duplicate=watches.some(w=>sameWatch(w,watch))
 const valid=times.includes(from)&&times.includes(to)&&from<=to
 const multipleDays=times.length>1&&date.format(times[0])!==date.format(times[times.length-1])
 const info=!times.length?'이 역의 모집이 끝났어요. 다른 역을 선택해 주세요.':
  !valid?'마감된 시각이 있어요. 시간을 다시 선택해 주세요.':
  duplicate?'같은 시간대의 알림이 이미 등록되어 있어요.':'한 시각만 원하면 시작과 종료를 같게 선택하세요.'
 function select(name:string){
  const available=watchTimes(slots,leg,name,now)
  pick(name);start(available[0]??0)
  end(available.filter(t=>date.format(t)===date.format(available[0])).at(-1)??0)
 }
 // Preserve the chosen times when the clock advances or a trip closes.
 function field(label:string,value:number,set:(at:number)=>void){
  return <label className="field">{label}
   <select aria-label={label} value={value} onChange={e=>set(Number(e.target.value))}>
    {!times.includes(value)&&<option value={value} disabled>{hhmm(value)} 마감</option>}
    {times.map(t=><option key={t} value={t}>{multipleDays?date.format(t)+' ':''}{hhmm(t)}</option>)}
   </select>
  </label>
 }
 return <dialog ref={dialog} className="tx-dialog recruit tx-watch" aria-labelledby={title} onCancel={e=>{e.preventDefault();close()}}>
  <div className="row"><h2 id={title}>{directionTag[leg]} 빈자리 알림</h2>
   <button type="button" className="recruit-close" aria-label="닫기" onClick={close}><X size={21} aria-hidden="true"/></button></div>
  <div className="tx-watch-body">
   {!!watches.length&&<section aria-label="등록한 알림" className="tx-watch-list">
    {watches.map(w=><div key={w.destination+'-'+w.from+'-'+w.to}>
     <div><b>{w.destination}</b><small>{range(w)} 출발</small></div>
     <button type="button" className="link tx-watch-remove" aria-label={w.destination+' '+range(w)+' 알림 해제'} onClick={()=>remove(w)}>해제</button>
    </div>)}
   </section>}
   {!destination&&<p className="small">원하는 역과 출발 시간대에 빈자리가 생기면 이 탭에서 알려 드려요.</p>}
   <StationPicker choices={choices} value={destination} inbound={leg==='inbound'} onPick={select}
    initialQuery={initialQuery} initialArea={initialArea} busy={false}/>
   {!!destination&&<>
    {!!times.length&&<div>
     <div className="time-label">희망 출발 시간<small>{!multipleDays&&date.format(times[0])+' · '}한국 시간</small></div>
     <div className="time-pair">
      {field('시작 시각',from,t=>{start(t);if(to<t||date.format(t)!==date.format(to))end(t)})}
      {field('종료 시각',to,t=>{end(t);if(from>t||date.format(t)!==date.format(from))start(t)})}
     </div>
    </div>}
    <p role="status" className={'small'+(!valid?' tx-watch-warning':'')}>{info}</p>
    <p className="small tx-watch-info">이 탭을 열어 둔 동안만 알려 드려요. 모집이 마감되거나 이 방향의 동행에 참여할 때, 또는 로그아웃할 때 알림이 해제돼요.</p>
    <button type="button" className="btn main" disabled={!valid||duplicate} onClick={()=>{if(valid&&!duplicate)add(watch)}}>알림 등록하기</button>
   </>}
  </div>
 </dialog>
}

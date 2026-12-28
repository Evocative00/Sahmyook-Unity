import {useLayoutEffect,useMemo,useRef,useState,type FormEvent} from 'react'
import {X} from 'lucide-react'
import type {Dashboard,TaxiDirection} from './data'
import type {Run} from './Ride'
import {RoomConsent,RoomTime,showTicket,type PickRoom} from './TaxiRoomForm'
import {LastTrain} from './TaxiMeeting'
import {areaGroups} from './taxi-areas'
import {looksPrivate} from './taxi-places'
import {bookingLead,hhmm,phase,seoulDate,timeChoices} from './taxi-rooms'
import {stationOptions,stationRoute} from './taxi-station-choices'
import {StationPicker} from './StationPicker'
import {directionText,recruitText} from './taxi-text'
import {TimePicker} from './TimePicker'

// Free-form places have no API yet, so that form exists on a local test host only
// and never sends anything. See docs/frontend-backend-handoff.md.
const other='__other__'
const canTryOther=()=>['localhost','127.0.0.1'].includes(location.hostname)
// 23:55 on the current Korean date.
const dayEnd=(now:number)=>Math.floor((now+9*3600_000)/864e5)*864e5+(15*60-5)*60_000

// A student holds one ride per direction, so a leg already taken is not offered.
export function openLegs(data:Dashboard,now:number):TaxiDirection[]{
 const {slots,currents,current,settlements,settlement}=data.taxi
 const taken=[...(currents??(current?[current]:[])),...(settlements??(settlement?[settlement]:[]))].map(t=>t.direction)
 return (['inbound','outbound'] as const).filter(d=>!taken.includes(d)&&slots.some(s=>s.direction===d&&phase(s,now)==='모집 중'))
}

type Props={initialQuery?:string;initialArea?:string;data:Dashboard;run:Run;now:number;leg:TaxiDirection;close:()=>void;done:(leg:TaxiDirection)=>void;choose:PickRoom}
export function RecruitSheet({data,run,now,leg,close,done,choose,initialQuery='',initialArea=''}:Props){
 const ref=useRef<HTMLDialogElement>(null)
 const legs=openLegs(data,now)
 const [direction,setDirection]=useState(()=>legs.includes(leg)?leg:legs[0]??leg)
 const [place,setPlace]=useState('')
 const [selection,setSelection]=useState({day:'',value:''})
 const [typed,setTyped]=useState({area:'',name:'',detail:''})
 const [state,setState]=useState<'idle'|'busy'|'failed'|'preview'>('idle')
 const busy=state==='busy',inbound=direction==='inbound',custom=place===other
 useLayoutEffect(()=>{
  const dialog=ref.current!
  dialog.showModal()
  return()=>dialog.close()
 },[])

 const choices=useMemo(()=>stationOptions(data.taxi.slots,direction,now),[data.taxi.slots,direction,now])
 const {here,base,network}=stationRoute(data.taxi.slots,direction,place,now)
 // A rollover must not reinterpret a previous selection as tomorrow's ride.
 const day=seoulDate((base??here[0])?.departure??now)
 const changedDay=!!selection.value&&selection.day!==day
 const time=changedDay?'':selection.value
 const setTime=(value:string)=>setSelection({day,value})
 const picker=base&&timeChoices(here,base,now,time)
 const available=picker?here.filter(s=>s.rooms?.length&&s.departure!==picker.departure&&
  picker.presets.some(p=>p.id===s.id.slice(0,12))).slice(0,3):[]
 const fixed=here.find(s=>hhmm(s.departure)===time)
 const target=picker?(picker.source&&{trip:picker.source.id,departure:picker.departure,...(network?{station:place}:{})}):fixed&&{trip:fixed.id}
 const departure=picker?picker.source&&picker.departure:fixed?.departure
 const unsafe=custom&&(looksPrivate(typed.name)||looksPrivate(typed.detail))
 const ready=custom?!!(typed.area&&typed.name.trim()&&typed.detail.trim()&&time)&&!unsafe:!!target&&legs.includes(direction)

 // Only a deliberate route change should set a default. A cutoff must never move a booking.
 function selectRoute(next:TaxiDirection,name:string){
  if(direction===next&&place===name)return
  const route=stationRoute(data.taxi.slots,next,name,now)
  setDirection(next);setPlace(route.initial||name===other?name:'')
  setSelection({day:seoulDate((route.base??route.here[0])?.departure??now),value:route.initial});setState('idle')
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const form=new FormData(e.currentTarget)
  if(busy||!ready||!form.has('consent')||!form.has('sharing'))return
  if(custom)return setState('preview')
  setState('busy')
  if(await run('taxiJoin',{mode:network?'createStation':'create',...target,consent:true,sharing:true},'동행을 모집했어요. 다른 학생이 참여하면 여기서 확인할 수 있어요.')){
   done(direction)
   showTicket()
  }else setState('failed')
 }
 const university=<div className="recruit-fixed"><span>{inbound?'도착지':'출발지'}</span><b>삼육대학교</b></div>
 const station=<StationPicker key={direction} value={place} inbound={inbound} choices={choices} busy={busy}
  initialQuery={initialQuery} initialArea={initialArea} other={canTryOther()?other:undefined} onPick={name=>selectRoute(direction,name)}/>
 return <dialog className="tx-dialog recruit" ref={ref} aria-labelledby="recruit-title" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
  <div className="row"><h2 id="recruit-title">{recruitText.open}</h2>
   <button type="button" className="recruit-close" aria-label="닫기" disabled={busy} onClick={close}><X size={21} aria-hidden="true"/></button></div>
  <form className="stack trip-choice" onSubmit={submit}>
   <div className="trip-directions" role="group" aria-label="모집할 방향">
    {(['inbound','outbound'] as const).map(d=><button key={d} type="button" aria-pressed={direction===d} disabled={busy||!legs.includes(d)} onClick={()=>selectRoute(d,place)}>{directionText[d]}</button>)}
   </div>
   {inbound?<>{station}{university}</>:<>{university}{station}</>}
   {!!place&&<>
   {!custom&&<p className="small">{network&&inbound?'참여 후 역에서 만날 위치를 확인하세요. 심야에는 출입구가 닫혔는지 먼저 확인해 주세요.':recruitText.meeting}</p>}
   {custom&&<fieldset className="recruit-other"><legend>기타 지역</legend>
    <label className="field">지역
     <select required value={typed.area} onChange={e=>setTyped({...typed,area:e.target.value})}>
      <option value="">지역을 선택해 주세요</option>
      {areaGroups.map(g=><optgroup key={g.name} label={g.name}>{g.areas.map(a=><option key={a}>{a}</option>)}</optgroup>)}
     </select></label>
    <label className="field">대표 장소
     <input required maxLength={20} autoComplete="off" placeholder="예: 수원역, 인천터미널" value={typed.name} onChange={e=>setTyped({...typed,name:e.target.value})}/></label>
    <label className="field">상세 집결 위치
     <input required maxLength={70} autoComplete="off" placeholder="예: 역사 1번 출구 앞" value={typed.detail} onChange={e=>setTyped({...typed,detail:e.target.value})}/></label>
    <p className={'small'+(unsafe?' danger':'')} role={unsafe?'alert':undefined}>{recruitText.privacy}</p>
    <TimePicker id="other-time" label="출발 시각" note="한국 시간 · 5분 단위" value={time} from={now+bookingLead} to={dayEnd(now)} onChange={setTime}/>
   </fieldset>}
   {available.length>0&&<div className="station-available">
    <b>이 역의 다른 출발 시간에도 빈자리가 있어요</b>
    <div className="time-presets">{available.map(s=><button key={s.id} type="button" onClick={()=>setTime(hhmm(s.departure))}>
     {hhmm(s.departure)} · {s.rooms![0].size}/4명
    </button>)}</div>
   </div>}
   {changedDay&&here.length>0&&<p role="status">출발 날짜가 바뀌었어요. 시각을 다시 골라 주세요.</p>}
   {picker?<RoomTime key={day} picker={picker} time={time} setTime={setTime} choose={choose}/>
    :!custom&&here.length>0&&<label className="field">출발 시각
     <select value={time} onChange={e=>setTime(e.target.value)}>
      {!fixed&&<option disabled value={time}>{time} (모집 마감)</option>}
      {here.map(s=><option key={s.id}>{hhmm(s.departure)}</option>)}</select></label>}
   {!custom&&place&&!picker&&!ready&&<p role="status">모집이 마감됐어요. 다른 역이나 시간을 선택해 주세요.</p>}
   <div className="recruit-fixed"><span>모집 인원</span><b>{recruitText.seats}</b></div>
   {!inbound&&departure&&<LastTrain departure={departure}/>}
   <RoomConsent/>
   {state==='failed'&&<p className="small danger" role="alert">{recruitText.failed}</p>}
   {state==='preview'&&<p className="note" role="status">테스트 화면이에요. 직접 입력한 장소는 서버에 저장되지 않아요.</p>}
   <div className="pair">
    <button type="button" className="btn soft" disabled={busy} onClick={close}>취소</button>
    <button type="submit" className="btn main" disabled={busy||!ready} aria-busy={busy}>{busy?'모집하는 중…':recruitText.open}</button>
   </div>
   </>}
  </form>
 </dialog>
}

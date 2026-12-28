import {useLayoutEffect,useRef,useState,type FormEvent} from 'react'
import {X} from 'lucide-react'
import type {Dashboard,TaxiDirection} from './data'
import type {Run} from './Ride'
import {RoomConsent,RoomTime,showTicket,type PickRoom} from './TaxiRoomForm'
import {LastTrain} from './TaxiMeeting'
import {areaGroups} from './taxi-areas'
import {looksPrivate} from './taxi-places'
import {bookingLead,hhmm,phase,stationDepartures,timeChoices} from './taxi-rooms'
import {stations} from './taxi-schedule'
import {directionText,recruitText} from './taxi-text'
import {TimePicker} from './TimePicker'

// The server only lets students open rooms on departures an operator published.
// Free-form places have no API yet, so that form exists on a local test host only
// and never sends anything. See docs/frontend-backend-handoff.md.
const other='__other__'
const canTryOther=()=>['localhost','127.0.0.1'].includes(location.hostname)
// 23:55 on the current Korean date.
const dayEnd=(now:number)=>Math.floor((now+9*3600_000)/864e5)*864e5+(15*60-5)*60_000
const order=(name:string)=>{const i=stations.findIndex(([s])=>s===name);return i<0?stations.length:i}

// A student holds one ride per direction, so a leg already taken is not offered.
export function openLegs(data:Dashboard,now:number):TaxiDirection[]{
 const {slots,currents,current,settlements,settlement}=data.taxi
 const taken=[...(currents??(current?[current]:[])),...(settlements??(settlement?[settlement]:[]))].map(t=>t.direction)
 return (['inbound','outbound'] as const).filter(d=>!taken.includes(d)&&slots.some(s=>s.direction===d&&phase(s,now)==='모집 중'))
}

type Props={data:Dashboard;run:Run;now:number;leg:TaxiDirection;close:()=>void;done:(leg:TaxiDirection)=>void;choose:PickRoom}
export function RecruitSheet({data,run,now,leg,close,done,choose}:Props){
 const ref=useRef<HTMLDialogElement>(null)
 const legs=openLegs(data,now)
 const [direction,setDirection]=useState(()=>legs.includes(leg)?leg:legs[0]??leg)
 const [place,setPlace]=useState('')
 const [time,setTime]=useState('')
 const [typed,setTyped]=useState({area:'',name:'',detail:''})
 const [state,setState]=useState<'idle'|'busy'|'failed'|'preview'>('idle')
 const busy=state==='busy',inbound=direction==='inbound',custom=place===other
 useLayoutEffect(()=>{
  const dialog=ref.current!
  dialog.showModal()
  return()=>dialog.close()
 },[])

 const open=data.taxi.slots.filter(s=>s.direction===direction&&phase(s,now)==='모집 중')
 const places=[...new Set(open.map(s=>s.destination))].sort((a,b)=>order(a)-order(b)||a.localeCompare(b,'ko'))
 const {here,base}=stationDepartures(open,direction,place,now)
 const picker=base&&timeChoices(open,base,now,time)
 const fixed=here.find(s=>hhmm(s.departure)===time)
 const target=picker?(picker.source&&{trip:picker.source.id,departure:picker.departure}):fixed&&{trip:fixed.id}
 const departure=picker?picker.source&&picker.departure:fixed?.departure
 const unsafe=custom&&(looksPrivate(typed.name)||looksPrivate(typed.detail))
 const ready=custom?!!(typed.area&&typed.name.trim()&&typed.detail.trim()&&time)&&!unsafe:!!target&&legs.includes(direction)

 // Only a deliberate route change should set a default. A cutoff must never move a booking.
 function selectRoute(next:TaxiDirection,name:string){
  if(direction===next&&place===name)return
  const {initial}=stationDepartures(data.taxi.slots,next,name,now)
  setDirection(next);setPlace(initial||name===other?name:'');setTime(initial);setState('idle')
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const form=new FormData(e.currentTarget)
  if(busy||!ready||!form.has('consent')||!form.has('sharing'))return
  if(custom)return setState('preview')
  setState('busy')
  if(await run('taxiJoin',{mode:'create',...target,consent:true,sharing:true},'동행을 모집했어요. 다른 학생이 참여하면 여기서 확인할 수 있어요.')){
   done(direction)
   showTicket()
  }else setState('failed')
 }
 const university=<div className="recruit-fixed"><span>{inbound?'도착지':'출발지'}</span><b>삼육대학교</b></div>
 const station=<label className="field">{inbound?'출발지':'도착지'}
  <select required value={place} onChange={e=>selectRoute(direction,e.target.value)}>
   <option value="">역을 선택해 주세요</option>
   {place&&!custom&&!here.length&&<option disabled value={place}>{place} (모집 마감)</option>}
   {places.map(name=><option key={name}>{name}</option>)}
   {canTryOther()&&<option value={other}>기타 지역 직접 입력 (테스트)</option>}
  </select>
 </label>
 return <dialog className="tx-dialog recruit" ref={ref} aria-labelledby="recruit-title" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
  <div className="row"><h2 id="recruit-title">{recruitText.open}</h2>
   <button type="button" className="recruit-close" aria-label="닫기" disabled={busy} onClick={close}><X size={21} aria-hidden="true"/></button></div>
  <form className="stack trip-choice" onSubmit={submit}>
   <div className="trip-directions" role="group" aria-label="모집할 방향">
    {(['inbound','outbound'] as const).map(d=><button key={d} type="button" aria-pressed={direction===d} disabled={!legs.includes(d)} onClick={()=>selectRoute(d,place)}>{directionText[d]}</button>)}
   </div>
   {inbound?<>{station}{university}</>:<>{university}{station}</>}
   {!custom&&<p className="small">{recruitText.places} {recruitText.meeting}</p>}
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
   {picker?<RoomTime picker={picker} time={time} setTime={setTime} choose={choose}/>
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
    <button type="submit" className="btn main" disabled={busy||!!place&&(custom?!time:!ready)} aria-busy={busy}>{busy?'모집하는 중…':recruitText.open}</button>
   </div>
  </form>
 </dialog>
}

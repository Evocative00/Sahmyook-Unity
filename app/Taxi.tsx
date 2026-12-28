'use client'
import {useContext,useEffect,useLayoutEffect,useRef,useState,type FormEvent} from 'react'
import {ArrowRight,ChevronLeft,Clock3,House,Plus,Search,School,ShieldCheck,UsersRound} from 'lucide-react'
import {MailLink} from './Mail'
import {Support} from './Support'
import type {Run} from './Ride'
import type {Dashboard,TaxiDirection,TaxiRoom,TripSlot} from './data'
import {areaGroups,areasIn,directionOf} from './taxi-areas'
import {LastTrain,Meeting,Settlement} from './TaxiMeeting'
import {cutoff,phase,routeName,useTripTime,when} from './taxi-time'
import {allDayWindow,availableChoice,flexible,hhmm,rankDepartures,studentTime,suggestedDeparture,timeChoices,type RoomChoice} from './taxi-rooms'
import {actionId,RoomConsent,RoomRow,RoomTime,showTicket,type PickRoom} from './TaxiRoomForm'
import {openLegs,RecruitSheet} from './TaxiRecruit'
import {TaxiWatchPicker} from './TaxiWatchPicker'
import {TaxiWatches} from './TaxiWatches'
import type {Vacancy} from './taxi-watch'
import {ListPicker,type PickGroup} from './ListPicker'
import {inTime,timeBands} from './taxi-places'
import {catalogTime,stationMatches,stationOptions,stationQuery} from './taxi-station-choices'
import {findStation} from './taxi-stations'
import {directionText,emptyText,noAreaText,recruitText} from './taxi-text'
import './taxi-search.css'
import './taxi-meeting.css'
export {TaxiManager} from './TaxiManager'

type Props={data:Dashboard;run:Run}
type ChoiceProps=Props&{leg:TaxiDirection;now:number;choice:RoomChoice|null;go:(leg:TaxiDirection,choice?:RoomChoice)=>void}
type Departure=ReturnType<typeof rankDepartures>[number]
const searchKey=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'').replace(/(\d)(?:시|분|:)/g,'$1')

function DepartureCard({row,verified,first,choose}:{row:Departure;verified:boolean;first:boolean;choose:PickRoom}){
 const {slot:t,status,rooms}=row
 const open=status==='모집 중',inbound=t.direction==='inbound'
 const depart=when(t.departure)
 const createLabel=flexible(t)&&!catalogTime(t)?'시간 정해 방 만들기':'새 방 만들기'
 const relativeTime=(ms:number)=>{
  const date=when(ms)
  return date.slice(0,-5)===depart.slice(0,-5)?date.slice(-5):date
 }
 const target:RoomChoice={trip:t.id,mode:'create'}
 const full=t.fullTeams||0,departed=t.confirmedTeams||0
 const freeTime=open&&allDayWindow(t)&&!rooms.length&&!full&&!departed&&!t.occupancy
 const roomRow=(room:TaxiRoom,i:number)=><RoomRow key={room.team} slot={t} room={room} recommended={first&&i===0} choose={choose}/>
 return <article className={'trip-card'+(open?'':' inactive')}>
  <div className="row">
   <h3>{inbound?t.destination:'삼육대'} <ArrowRight aria-label="에서" size={16}/> {inbound?'삼육대':t.destination}</h3>
   <span className={'tag '+(open?'':status==='모집 예정'?'pending':'off')}>{status}</span>
  </div>
  <div className="trip-departure"><Clock3 size={16} aria-hidden="true"/>{freeTime?'출발 시각 직접 선택':depart+' 출발'}
   {!freeTime&&flexible(t)&&<small>{studentTime(t)||allDayWindow(t)?'학생이 정한 시간':'추천 시간'}</small>}
  </div>
  <span className="small">{t.region&&t.region+' · '}{status==='모집 예정'&&t.opensAt?relativeTime(t.opensAt)+' 모집 시작 · ':''}{freeTime?'각 방은 출발 10분 전 마감':relativeTime(cutoff(t))+' 마감'}</span>
  {open&&verified&&<>
   {rooms.length?<div className="room-list">
    {rooms.slice(0,3).map(roomRow)}
    {rooms.length>3&&<details><summary>다른 방 {rooms.length-3}개 더 보기</summary>
     {rooms.slice(3).map(room=>roomRow(room,3))}
    </details>}
   </div>:<p className="room-first">{full||departed?'빈자리가 있는 방이 없어요.':'첫 동행방을 만들어 보세요.'}</p>}
   <button className="room-create" type="button" id={actionId(target)} onClick={()=>choose(target)}
    aria-label={routeName(t)+' '+when(t.departure)+' '+createLabel}><Plus size={18} aria-hidden="true"/>{createLabel}</button>
  </>}
  {open&&!verified&&<p className="room-first">재학 인증 후 방을 보거나 만들 수 있어요.</p>}
  {(full>0||departed>0)&&<span className="small">{[full?'모집 완료 '+full+'개 방':'',departed?'출발 확정 '+departed+'개 방':''].filter(Boolean).join(' · ')}</span>}
 </article>
}

function RoomReview({choice,slots,now,run,back,choose}:{choice:RoomChoice;slots:TripSlot[];now:number;run:Run;back:()=>void;choose:PickRoom}){
 const review=useRef<HTMLElement>(null)
 const current=availableChoice(slots,choice,now)
 const creating=choice.mode==='create'
 const [base]=useState(()=>current?.slot)
 const [time,setTime]=useState(()=>base?hhmm(suggestedDeparture(base,now)):'')
 const picker=creating&&base&&flexible(base)&&!catalogTime(base)?timeChoices(slots,base,now,time):null
 // The card used to open the form may close before a later time the student picked.
 const target=current??(base&&picker?.source&&picker.departure>base.departure?{slot:picker.source,size:0}:null)
 const departure=picker?picker.source&&picker.departure:target?.slot.departure
 useEffect(()=>{
  review.current?.focus({preventScroll:true})
  review.current?.scrollIntoView({block:'start'})
 },[])
 const submit=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault()
  const f=new FormData(e.currentTarget)
  if(!target||!departure||!f.has('consent')||!f.has('sharing'))return
  const selected=picker?.source?{mode:'create',trip:picker.source.id,departure}:choice
  const message=creating?'새 방을 만들었어요. 다른 학생이 참여하면 여기서 확인할 수 있어요.':choice.team+'조에 참여했어요. 모일 곳을 확인해 주세요.'
  if(await run('taxiJoin',{...selected,consent:true,sharing:true},message))showTicket()
 }
 return <section className="box stack room-review" tabIndex={-1} ref={review}>
  <button type="button" className="room-back" onClick={back}><ChevronLeft size={18} aria-hidden="true"/>동행방 목록</button>
  {!target?<div className="stack" role="status">
   <h2>{creating?'지금은 이 시간에 방을 만들 수 없어요.':'선택한 방에 빈자리가 없거나 모집이 끝났어요.'}</h2>
   <p>목록으로 돌아가 다른 방이나 시간을 직접 골라 주세요.</p>
   <button type="button" className="btn main" onClick={back}>다시 고르기</button>
  </div>:<form className="stack trip-choice" onSubmit={submit}>
   <h2>{creating?'새 동행방을 만들까요?':choice.team+'조에 참여할까요?'}</h2>
   <div className="room-summary">
    <strong>{routeName(target.slot)}</strong>
    {!picker&&<div><Clock3 size={17} aria-hidden="true"/>{when(target.slot.departure)} 출발</div>}
    <div><UsersRound size={17} aria-hidden="true"/>{creating?'나부터 시작해 최대 4명까지':choice.team+'조 · 지금 '+target.size+'명, 나까지 '+(target.size+1)+'명'}</div>
   </div>
   {picker&&<RoomTime picker={picker} time={time} setTime={setTime} choose={choose}/>}
   {target.slot.direction==='outbound'&&<LastTrain departure={departure}/>}
   <p>{creating?'한 명 이상 더 참여해야 함께 출발할 수 있어요. 방을 만든 사람이 대표를 맡을 필요는 없어요.':'모일 곳은 참여 후 확인할 수 있어요. 출발을 확정하기 전에는 방을 나갈 수 있어요.'}</p>
   <p>현장에서 모두 동의한 뒤 대표 한 명이 카카오 T로 직접 호출하고 결제해요. 교통비 지원은 별도 신청이 필요해요.</p>
   <RoomConsent/>
   <button className="btn main" type="submit" disabled={!departure}>{creating?(picker&&departure?hhmm(departure)+' 출발 방 만들기':'방 만들고 기다리기'):choice.team+'조 참여 확정'}</button>
  </form>}
 </section>
}

function NoArea({area,close}:{area:string;close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null)
 useLayoutEffect(()=>{
  const dialog=ref.current!
  dialog.showModal()
  return()=>dialog.close()
 },[])
 return <dialog className="tx-dialog" ref={ref} aria-labelledby="no-area" aria-describedby="no-area-help" onCancel={e=>{e.preventDefault();close()}}>
  <h2 id="no-area">{noAreaText.title}</h2>
  <div id="no-area-help"><p className="tx-dialog-trip"><b>{area}</b></p><p>{noAreaText.help}</p></div>
  <button type="button" className="btn main" autoFocus onClick={close}>{noAreaText.close}</button>
 </dialog>
}

function TripSearch({data,run,leg,now,choice,go}:ChoiceProps){
 const {slots}=data.taxi
 const inbound=leg==='inbound'
 const verified=data.taxi.verified&&data.mail.verified&&data.mail.school===true&&data.enrollment.state==='approved'
 const choose:PickRoom=next=>go(slots.find(s=>s.id===next.trip)?.direction??leg,next)
 const [query,search]=useState(''),[region,setRegion]=useState(''),[time,setTime]=useState('')
 const [openOnly,setOpenOnly]=useState(false),[filter,setFilter]=useState<''|'region'|'time'>(''),[missing,setMissing]=useState(''),[recruiting,recruit]=useState(false)
 const visible=slots.filter(t=>t.departure>now&&t.state==='open'&&t.direction===leg&&
  !(t.id.startsWith('R')&&t.opensAt&&t.opensAt>now))
 const used=visible.map(t=>t.region||'')
 const times=[...new Set(visible.map(t=>t.departure))].sort((a,b)=>a-b)
 const sameDay=times.length<2||when(times[0]).slice(0,-5)===when(times[times.length-1]).slice(0,-5)
 const option=(value:string,label=value)=>({value,label})
 // In a new area, a verified student can start the first room from the empty list.
 const regionGroups:PickGroup[]=[{name:'',options:[option('','전체 지역')]},...areaGroups.map(({name,areas})=>({name,
  options:[option(name,name+' 전체'),...[...new Set([...areas,...areasIn(name,[...used,region])])].filter(a=>a&&a!==name).map(a=>option(a))]}))]
 const pickRegion=(area:string)=>{
  if(!area||used.some(r=>r===area||directionOf(r)===area)||
    canRecruit&&stationOptions(slots,leg,now).some(s=>s.region===area||directionOf(s.region)===area))setRegion(area)
  else setMissing(area)
 }
 const timeGroups:PickGroup[]=[{name:'',options:[option('','모든 출발 시간'),...(Number(time)>0&&!times.includes(Number(time))?[option(time,when(Number(time))+' 마감')]:[])]},
  {name:'시간대',options:timeBands.map(([id,label,from,to])=>option(id,label+' ('+from+'~'+to+'시)'))},
  {name:'출발 시각',options:times.map(t=>option(String(t),sameDay?when(t).slice(-5):when(t)))}]
 const keyword=searchKey(query)
 const stationMatch=(name:string)=>{
  const station=findStation(name)
  return !!station&&stationMatches(station,query)
 }
 const canRecruit=verified&&openLegs(data,now).includes(leg)
 const watches=useContext(TaxiWatches)
 const watching=watches?.items.filter(w=>w.direction===leg)??[]
 const narrowed=!!(query||region||time||openOnly)
 const filtered=visible.filter(t=>(!region||t.region===region||directionOf(t.region||'')===region)&&inTime(t.departure,time)&&
  (!openOnly||phase(t,now)==='모집 중')&&
  (searchKey(t.destination+' '+when(t.departure)+' '+(t.region||'')).includes(keyword)||stationMatch(t.destination)))
 const results=rankDepartures(filtered,now)
 const count=results.reduce((total,row)=>total+row.rooms.length,0)
 const upcoming=results.filter(row=>row.status==='모집 예정').length
 const summary=upcoming&&!results.some(row=>row.status==='모집 중')?'모집 예정 '+upcoming+'회'
  :verified?'참여 가능한 방 '+count+'개':'출발 일정 '+results.length+'개'
 const clear=()=>{search('');setRegion('');setTime('');setOpenOnly(false)}
 const back=()=>{
  if(!choice)return
  go(leg)
  requestAnimationFrame(()=>{
   const focus=document.getElementById(actionId(choice))??document.querySelector<HTMLInputElement>('.trip-search input')
   focus?.focus({preventScroll:true})
   focus?.scrollIntoView({block:'center'})
  })
 }
 if(choice&&verified)return <RoomReview key={actionId(choice)} choice={choice} slots={visible} now={now} run={run} back={back} choose={choose}/>
 return <>
  <section className="box stack trip-list">
   <div className="trip-intro">
    <div><h2>{inbound?'어디서 출발하세요?':'어디까지 가세요?'}</h2>
     <p>{inbound?'같은 역에서 학교까지':'학교에서 같은 역까지'}<br/>재학생 2~4명이 함께 가요.</p></div>
    <img src="/taxi-station.webp" alt="" width={800} height={724}/>
   </div>
   {!inbound&&visible.length>0&&<LastTrain/>}
   {!verified&&<div className="trip-auth">
    <span>동행방은 인증된 재학생만 이용할 수 있어요.</span>
    <a href={data.mail.verified?'#verify':'#login'}>{data.mail.verified?'인증 확인':'로그인'}</a>
   </div>}
   {canRecruit&&<button type="button" className="btn main" aria-haspopup="dialog" onClick={()=>recruit(true)}><Plus aria-hidden="true"/>{recruitText.open}</button>}
   {watches&&verified&&(canRecruit||watching.length>0)&&<TaxiWatchPicker slots={slots} leg={leg} now={now}
    initialQuery={stationQuery(query)} initialArea={region} watches={watching} add={watches.add} remove={watches.remove}/>}
   {recruiting&&<RecruitSheet data={data} run={run} now={now} leg={leg} initialQuery={stationQuery(query)} initialArea={region}
    close={()=>recruit(false)} done={d=>{recruit(false);go(d)}} choose={next=>{recruit(false);choose(next)}}/>}
   {visible.length>0&&<label className="trip-search"><Search size={19} aria-hidden="true"/>
    <input aria-label="역 이름, 지역 또는 시간 검색" type="search" maxLength={60} placeholder="역 이름, 노선, 초성 또는 시간 검색" value={query} onChange={e=>search(e.target.value)}/>
   </label>}
   <div className="trip-areas">
    <ListPicker id="trip-region" label="지역" value={region} groups={regionGroups} open={filter==='region'} setOpen={on=>setFilter(on?'region':'')} onPick={pickRegion}/>
    {visible.length>0&&<ListPicker id="trip-time" label="출발 시간" value={time} groups={timeGroups} open={filter==='time'} setOpen={on=>setFilter(on?'time':'')} onPick={setTime}/>}
   </div>
   {missing&&<NoArea area={missing} close={()=>setMissing('')}/>}
   {visible.length?<>
   <div className="row trip-summary">
    <span role="status">{summary}</span>
    <div className="trip-tools">
     {narrowed&&<button type="button" className="link" onClick={clear}>초기화</button>}
     <label><input type="checkbox" checked={openOnly} onChange={e=>setOpenOnly(e.target.checked)}/>모집 중만 보기</label>
    </div>
   </div>
   {results.length?<>
    {verified&&count>0&&<p className="trip-hint">출발이 빠른 방부터, 같은 시간이면 혼자 기다리는 방을 먼저 추천해요. 한국 시간 기준이에요.</p>}
    {results.map((row,i)=><DepartureCard key={row.slot.id} row={row} verified={verified} first={i===0} choose={choose}/>)}
   </>:<div className="trip-empty" role="status"><b>{emptyText.title}</b>
    {canRecruit&&<p>{emptyText.recruit}</p>}
    <div className="trip-empty-actions"><button type="button" className="btn soft" onClick={clear}>{emptyText.reset}</button>
     {canRecruit&&<button type="button" className="btn main" onClick={()=>recruit(true)}>{recruitText.open}</button>}</div>
   </div>}
   </>:<p className="trip-empty">아직 공개된 {inbound?'학교행':'귀가행'} 회차가 없어요. 모집 일정이 정해지면 여기에서 확인할 수 있어요.</p>}
   {verified&&<span className="success small"><ShieldCheck aria-hidden="true"/> 재학 인증 완료</span>}
  </section>
  {!verified&&<MailLink data={data}/>}
  <section className="box stack steps"><h2>안전하게 만나는 방법</h2>
   <div><b>밝고 사람이 많은 곳에서 만나요</b><p>참여 후 <a href="#me">마이페이지</a>나 여기에서 모일 곳을 확인하세요. 일행과 캐릭터, 조 번호와 조 표식을 맞춰 보세요.</p></div>
   <div><b>함께 탈 사람을 직접 확인해요</b><p>현장에서 대표가 보여 주는 네 자리 탑승 확인번호를 보고 각자 동의하세요. 연락처나 집 주소를 공유할 필요가 없어요. 불편하면 함께 타지 않아도 돼요.</p></div>
   <div><b>출발 전에 비용 부담을 정해요</b><p>삼육동행은 차량을 배차하거나 요금을 받지 않아요. 같은 곳에서 함께 타고 내려요. 대표 한 명만 실제 부담한 금액을 신청할 수 있고 지원은 보장되지 않아요. 학교행과 귀가행은 한 번씩 참여할 수 있어요.</p></div>
   <Support contact={data.config.contact} mode="link"/>
  </section>
 </>
}

export function Taxi({data,run,requested,consumed}:Props&{requested?:Vacancy;consumed?:()=>void}){
 const taxi=data.taxi
 const current=taxi.currents??(taxi.current?[taxi.current]:[])
 const bills=taxi.settlements??(taxi.settlement?[taxi.settlement]:[])
 const now=useTripTime(data,true)
 const active=current.find(t=>!t.confirmed)
 const available=taxi.slots.find(s=>s.state==='open'&&cutoff(s)>now&&!bills.some(b=>b.direction===s.direction))
 // Stay on the selected leg when a live update turns a meeting into a receipt.
 const [leg,setLeg]=useState<TaxiDirection>(()=>requested?.direction??active?.direction??bills[0]?.direction??available?.direction??'inbound')
 const [choice,setChoice]=useState<RoomChoice|null>(null)
 function choose(direction:TaxiDirection,next?:RoomChoice){
  setLeg(direction)
  setChoice(next??null)
 }
 // Opening a vacancy only enters the existing review. Membership still requires both consents.
 useEffect(()=>{
  if(!requested)return
  choose(requested.direction,{mode:'join',trip:requested.trip,team:requested.team})
  consumed?.()
 },[requested])
 const riding=current.find(t=>t.direction===leg)
 const bill=bills.find(b=>b.direction===leg)
 useEffect(()=>{if((riding||bill)&&(!requested||leg===requested.direction))setChoice(null)},[riding,bill,leg,requested])
 return <div className="taxi stack">
  <div className="trip-directions" role="group" aria-label="이동 방향">
   {(['inbound','outbound'] as const).map(d=>{
    const joined=current.some(t=>t.direction===d&&!t.confirmed)
    const confirmed=bills.some(b=>b.direction===d)
    const Icon=d==='inbound'?School:House
    return <button key={d} type="button" aria-pressed={leg===d} onClick={()=>choose(d)}>
     <Icon size={19} aria-hidden="true"/>{directionText[d]}
     {(joined||confirmed)&&<small>{joined?'참여 중':'확정'}</small>}
    </button>
   })}
  </div>
  {bill?<Settlement key={bill.id} data={data} bill={bill} run={run}/>:riding?<Meeting key={riding.stamp} trip={riding} data={data} run={run} now={now}/>:<TripSearch key={leg} data={data} run={run} leg={leg} now={now} choice={choice} go={choose}/>}
 </div>
}
export function MyTaxi(props:Props){
 const {current,settlement}=props.data.taxi
 return current||settlement||props.data.taxi.currents?.length||props.data.taxi.settlements?.length?<Taxi {...props}/>:null
}

'use client'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {ArrowRight,ChevronLeft,Clock3,House,Plus,Search,School,ShieldCheck,UsersRound,UserRound} from 'lucide-react'
import {MailLink} from './Mail'
import {Support} from './Support'
import {Agree,type Run} from './Ride'
import type {Dashboard,TaxiDirection,TaxiRoom,TripSlot} from './data'
import {areasIn,directionOf,directions,otherDirection} from './taxi-areas'
import {LastTrain,Meeting,Settlement} from './TaxiMeeting'
import {cutoff,routeName,useTripTime,when} from './taxi-time'
import {availableChoice,bookingLead,flexible,hhmm,rankDepartures,studentTime,timeChoices,type RoomChoice} from './taxi-rooms'
import './taxi-search.css'
import './taxi-meeting.css'
export {TaxiManager} from './TaxiManager'

type Props={data:Dashboard;run:Run}
type ChoiceProps=Props&{leg:TaxiDirection;now:number}
type Departure=ReturnType<typeof rankDepartures>[number]
type PickRoom=(choice:RoomChoice)=>void
const searchKey=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'').replace(/(\d)(?:시|분|:)/g,'$1')
const actionId=(choice:RoomChoice)=>choice.trip+'-'+(choice.mode==='create'?'new':choice.team)

function RoomRow({slot,room,recommended,choose}:{slot:TripSlot;room:TaxiRoom;recommended:boolean;choose:PickRoom}){
 const {team,size}=room
 const target:RoomChoice={trip:slot.id,mode:'join',team}
 return <div className={'room-row'+(recommended?' suggested':'')}>
  <div>
   <div className="room-name"><b>{team}조</b>{recommended&&<span>추천</span>}</div>
   <div className="room-count">
    <span className="seats" aria-hidden="true">{[1,2,3,4].map(i=><span className={i<=size?'taken':''} key={i}><UserRound/></span>)}</span>
    <span>{size}/4명</span>
   </div>
  </div>
  <button type="button" className={'btn '+(recommended?'main':'soft')} id={actionId(target)}
   aria-label={routeName(slot)+' '+when(slot.departure)+' '+team+'조 참여하기'} onClick={()=>choose(target)}>참여하기</button>
 </div>
}

function DepartureCard({row,verified,first,choose}:{row:Departure;verified:boolean;first:boolean;choose:PickRoom}){
 const {slot:t,status,rooms}=row
 const open=status==='모집 중',inbound=t.direction==='inbound'
 const depart=when(t.departure)
 const createLabel=flexible(t)?'시간 정해 방 만들기':'새 방 만들기'
 const relativeTime=(ms:number)=>{
  const date=when(ms)
  return date.slice(0,-5)===depart.slice(0,-5)?date.slice(-5):date
 }
 const target:RoomChoice={trip:t.id,mode:'create'}
 const full=t.fullTeams||0,departed=t.confirmedTeams||0
 const roomRow=(room:TaxiRoom,i:number)=><RoomRow key={room.team} slot={t} room={room} recommended={first&&i===0} choose={choose}/>
 return <article className={'trip-card'+(open?'':' inactive')}>
  <div className="row">
   <h3>{inbound?t.destination:'삼육대'} <ArrowRight aria-label="에서" size={16}/> {inbound?'삼육대':t.destination}</h3>
   <span className={'tag '+(open?'':status==='모집 예정'?'pending':'off')}>{status}</span>
  </div>
  <div className="trip-departure"><Clock3 size={16} aria-hidden="true"/>{depart} 출발
   {flexible(t)&&<small>{studentTime(t)?'학생이 정한 시간':'추천 시간'}</small>}
  </div>
  <span className="small">{t.region&&t.region+' · '}{status==='모집 예정'&&t.opensAt?relativeTime(t.opensAt)+' 모집 시작 · ':''}{relativeTime(cutoff(t))+' 마감'}</span>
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
 const [time,setTime]=useState(()=>base?hhmm(base.departure):'')
 const picker=creating&&base&&flexible(base)?timeChoices(slots,base,now,time):null
 // The card used to open the form may close before a later time the student picked.
 const target=current??(base&&picker?.source&&picker.departure>base.departure?{slot:picker.source,size:0}:null)
 const departure=picker?picker.source&&picker.departure:target?.slot.departure
 const existing=picker?.existing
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
  if(await run('taxiJoin',{...selected,consent:true,sharing:true},message)){
   requestAnimationFrame(()=>{
    const panel=document.querySelector<HTMLElement>('.taxi-meeting')
    panel?.focus({preventScroll:true})
    panel?.scrollIntoView({block:'start'})
   })
  }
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
   {picker&&<section className="room-time">
    <label htmlFor="room-time">출발 시각 <small>한국 시간 · 1분 단위</small></label>
    <input id="room-time" type="time" required step={60} value={time}
     min={hhmm(picker.earliest)} max={picker.latest?hhmm(picker.latest):undefined}
     aria-invalid={!departure} aria-describedby="room-time-hint" onChange={e=>setTime(e.target.value)}/>
    <div className="time-presets">
     {picker.presets.map(t=><button key={t.id} type="button" aria-pressed={departure===t.departure}
      onClick={()=>setTime(hhmm(t.departure))}>{hhmm(t.departure)} 추천</button>)}
    </div>
    <div id="room-time-hint" className="small" aria-live="polite">
     {picker.latest&&<>선택 가능 {hhmm(picker.earliest)}~{hhmm(picker.latest)} · 출발 10분 전 마감</>}
     {departure?<b>{hhmm(departure)} 출발 · {hhmm(departure-bookingLead)} 모집 마감</b>
      :<b className="danger">선택할 수 있는 시각을 입력해 주세요.</b>}
    </div>
    {existing&&!!existing.rooms?.length&&<>
     <p>같은 시간에 빈자리가 있어요. 이 방에 참여하거나 아래에서 새 방을 만드세요.</p>
     <RoomRow slot={existing} room={existing.rooms[0]} recommended={false} choose={choose}/>
    </>}
   </section>}
   {target.slot.direction==='outbound'&&<LastTrain departure={departure}/>}
   <p>{creating?'한 명 이상 더 참여해야 함께 출발할 수 있어요. 방을 만든 사람이 대표를 맡을 필요는 없어요.':'모일 곳은 참여 후 확인할 수 있어요. 출발을 확정하기 전에는 방을 나갈 수 있어요.'}</p>
   <p>현장에서 모두 동의한 뒤 대표 한 명이 카카오 T로 직접 호출하고 결제해요. 교통비 지원은 별도 신청이 필요해요.</p>
   <details><summary>어떤 정보를 왜 수집하나요?</summary>
    <p>삼육동행 운영진은 학교 메일, 재학 인증 기록과 계정을 구분하는 변환값으로 재학생 여부와 방향별 중복 참여를 확인해요.</p>
    <p>방 개설과 참여, 출발 확인, 중복 지원 방지를 위해 회차, 조 번호, 임시 별명, 참여·도착 상태, 빠른 메시지, 대표 여부, 탑승 확인번호와 동의 여부, 정산 번호를 처리해요. 회차별 모집 현황은 공개해요.</p>
    <p>신고하면 운영진이 회차, 조 번호, 사유와 신고 시각을 받아 확인해요. 동행·정산·신고 기록은 이의 처리가 끝난 뒤 행사 마감 정리 때 삭제해요.</p>
   </details>
   <Agree>동행을 위한 개인정보 수집·이용에 동의합니다. (필수)</Agree>
   <details><summary>다른 학생에게 무엇이 보이나요?</summary>
    <p>모집 중인 방의 조 번호와 인원은 인증된 재학생에게 보여 줘요. 혼자 기다리는 동안에는 다른 조 학생이 옮겨올 수 있도록 같은 회차에 조 번호와 대기 사실을 알려요.</p>
    <p>만남과 탑승 확인을 위해 같은 조 학생에게만 임시 별명, 참여·도착 상태, 빠른 메시지, 대표 여부와 탑승 동의 여부를 보여 줘요. 조에서 나가거나 출발이 확정되거나 회차가 끝나면 더 이상 보이지 않아요.</p>
    <p>출발을 확정하면 정산을 위해 같은 조 동승자에게 회차, 조 번호, 인원과 정산 번호를 행사 마감 정리 때까지 보여 줘요. 학교 메일과 학번은 일행에게 보이지 않아요.</p>
   </details>
   <label className="agree"><input type="checkbox" name="sharing" required/><span>위 정보를 안내된 범위에서 다른 학생에게 제공하는 데 동의합니다. (필수)</span></label>
   <p className="small">각 동의를 거부할 수 있어요. 두 항목에 모두 동의해야 방을 만들거나 참여할 수 있어요.</p>
   <button className="btn main" type="submit" disabled={!departure}>{creating?(picker&&departure?hhmm(departure)+' 출발 방 만들기':'방 만들고 기다리기'):choice.team+'조 참여 확정'}</button>
  </form>}
 </section>
}

function TripSearch({data,run,leg,now}:ChoiceProps){
 const {slots}=data.taxi
 const inbound=leg==='inbound'
 const verified=data.taxi.verified&&data.mail.verified&&data.mail.school===true&&data.enrollment.state==='approved'
 const [choice,choose]=useState<RoomChoice|null>(null)
 const [query,search]=useState(''),[region,setRegion]=useState(''),[time,setTime]=useState('')
 const visible=slots.filter(t=>t.departure>now&&t.state==='open'&&t.direction===leg)
 const used=visible.map(t=>t.region||'')
 const names=[...directions.map(d=>d.name),otherDirection].filter(name=>used.some(r=>directionOf(r)===name))
 const times=[...new Set(visible.map(t=>t.departure))].sort((a,b)=>a-b)
 const sameDay=times.length<2||when(times[0]).slice(0,-5)===when(times[times.length-1]).slice(0,-5)
 const keyword=searchKey(query)
 const filtered=visible.filter(t=>(!region||t.region===region||directionOf(t.region||'')===region)&&(!time||t.departure===Number(time))&&
  searchKey(t.destination+' '+when(t.departure)+' '+(t.region||'')).includes(keyword))
 const results=rankDepartures(filtered,now)
 const count=results.reduce((total,row)=>total+row.rooms.length,0)
 const upcoming=results.filter(row=>row.status==='모집 예정').length
 const summary=upcoming&&!results.some(row=>row.status==='모집 중')?'모집 예정 '+upcoming+'회'
  :verified?'참여 가능한 방 '+count+'개':'출발 일정 '+results.length+'개'
 const clear=()=>{search('');setRegion('');setTime('')}
 const back=()=>{
  if(!choice)return
  choose(null)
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
   {visible.length?<><label className="trip-search"><Search size={19} aria-hidden="true"/>
    <input aria-label="역 이름, 지역 또는 시간 검색" type="search" maxLength={60} placeholder="역 이름, 지역 또는 시간 검색" value={query} onChange={e=>search(e.target.value)}/>
   </label>
   <div className="trip-areas">
    <select aria-label="지역" value={region} onChange={e=>setRegion(e.target.value)}>
     <option value="">전체 지역</option>
     {names.map(name=><optgroup key={name} label={name}>
      <option value={name}>{name} 전체</option>
      {areasIn(name,used).filter(a=>used.includes(a)&&a!==name).map(a=><option key={a}>{a}</option>)}
     </optgroup>)}
     {region&&!used.includes(region)&&!names.includes(region)&&<option value={region}>{region}</option>}
    </select>
    <select aria-label="출발 시각" value={time} onChange={e=>setTime(e.target.value)}>
     <option value="">모든 출발 시간</option>
     {times.map(t=><option key={t} value={t}>{sameDay?when(t).slice(-5):when(t)} 출발</option>)}
     {time&&!times.includes(Number(time))&&<option value={time}>{when(Number(time))} 마감</option>}
    </select>
   </div>
   <div className="row trip-summary">
    <span role="status">{summary}</span>
    {query||region||time?<button type="button" className="link" onClick={clear}>전체 보기</button>:<span className="small">한국 시간 기준</span>}
   </div>
   {results.length?<>
    {verified&&count>0&&<p className="trip-hint">출발이 빠른 방부터, 같은 시간이면 혼자 기다리는 방을 먼저 추천해요.</p>}
    {results.map((row,i)=><DepartureCard key={row.slot.id} row={row} verified={verified} first={i===0} choose={choose}/>)}
   </>:<p className="trip-empty">조건에 맞는 일정이 없어요. 검색어나 시간을 바꿔 보세요.</p>}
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

export function Taxi({data,run}:Props){
 const taxi=data.taxi
 const current=taxi.currents??(taxi.current?[taxi.current]:[])
 const bills=taxi.settlements??(taxi.settlement?[taxi.settlement]:[])
 const now=useTripTime(data,true)
 const active=current.find(t=>!t.confirmed)
 const available=taxi.slots.find(s=>s.state==='open'&&cutoff(s)>now&&!bills.some(b=>b.direction===s.direction))
 // Stay on the selected leg when a live update turns a meeting into a receipt.
 const [leg,choose]=useState<TaxiDirection>(()=>active?.direction??bills[0]?.direction??available?.direction??'inbound')
 const riding=current.find(t=>t.direction===leg)
 const bill=bills.find(b=>b.direction===leg)
 return <div className="taxi stack">
  <div className="trip-directions" role="group" aria-label="이동 방향">
   {(['inbound','outbound'] as const).map(d=>{
    const joined=current.some(t=>t.direction===d&&!t.confirmed)
    const confirmed=bills.some(b=>b.direction===d)
    const Icon=d==='inbound'?School:House
    return <button key={d} type="button" aria-pressed={leg===d} onClick={()=>choose(d)}>
     <Icon size={19} aria-hidden="true"/>{d==='inbound'?'학교에 가요':'집에 가요'}
     {(joined||confirmed)&&<small>{joined?'참여 중':'확정'}</small>}
    </button>
   })}
  </div>
  {bill?<Settlement key={bill.id} data={data} bill={bill} run={run}/>:riding?<Meeting key={riding.stamp} trip={riding} data={data} run={run} now={now}/>:<TripSearch key={leg} data={data} run={run} leg={leg} now={now}/>}
 </div>
}
export function MyTaxi(props:Props){
 const {current,settlement}=props.data.taxi
 return current||settlement||props.data.taxi.currents?.length||props.data.taxi.settlements?.length?<Taxi {...props}/>:null
}

'use client'
import {useEffect,useState, type FormEvent} from 'react'
import {ArrowRight,Check,Clock3,House,Search,School,ShieldCheck,UsersRound,UserRound} from 'lucide-react'
import {MailLink} from './Mail'
import {Support} from './Support'
import {Agree,type Run} from './Ride'
import {type Dashboard,type TaxiDirection,type TripSlot} from './data'
import {areasIn,directionOf,directions,otherDirection} from './taxi-areas'
import {Meeting,Settlement} from './TaxiMeeting'
import {cutoff,phase,useTripTime,when} from './taxi-time'
import './taxi-search.css'
import './taxi-meeting.css'
export {TaxiManager} from './TaxiManager'

type Props={data:Dashboard;run:Run}
type ChoiceProps=Props&{leg:TaxiDirection;now:number}
const searchKey=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'').replace(/(\d)(?:시|분|:)/g,'$1')

function DepartureOption({slot:t,now,checked,select}:{slot:TripSlot;now:number;checked:boolean;select:()=>void}){
 const status=phase(t,now),open=status==='모집 중'
 const seats=t.occupancy||0,full=t.fullTeams||0,departed=t.confirmedTeams||0
 const inbound=t.direction==='inbound'
 return <label className="trip-option">
  <input type="radio" name="trip" value={t.id} disabled={!open} checked={checked} onChange={select} required/>
  <span className="trip-card">
   <span className="row">
    <span className="trip-place">{open&&<span className="trip-check" aria-hidden="true">{checked&&<Check size={14}/>}</span>}
     <b>{inbound?t.destination:'삼육대'} <ArrowRight aria-label="에서" size={16}/> {inbound?'삼육대':t.destination}</b>
    </span>
    <span className={'tag '+(open?'':status==='모집 예정'?'pending':'off')}>{status}</span>
   </span>
   <span className="trip-departure"><Clock3 size={16} aria-hidden="true"/>{when(t.departure)} 출발{t.region?' · '+t.region:''}</span>
   {open&&<span className="trip-seats">
    <span className="seats" aria-hidden="true">{[1,2,3,4].map(i=><span className={i<=seats?'taken':''} key={i}><UserRound size={15}/></span>)}</span>
    <span><b>{seats?'기다리는 일행':full||departed?'다음 조':'첫 조'} {seats}/4명</b> · {4-seats}자리</span>
   </span>}
   {(full>0||departed>0)&&<span className="small">{[full?'4명 모집 완료 '+full+'개 조':'',departed?'출발 확정 '+departed+'개 조':''].filter(Boolean).join(' · ')}</span>}
   <span className="small">{status==='모집 예정'&&t.opensAt?when(t.opensAt)+' 모집 시작 · ':''}{when(cutoff(t))} 마감</span>
  </span>
 </label>
}

// Prioritize open trips with other students; never move an active choice on refresh.
function priority(slot:TripSlot,now:number){
 const status=phase(slot,now)
 return status==='모집 중'?(slot.occupancy?0:1):status==='모집 예정'?2:3
}
function TripSearch({data,run,leg,now}:ChoiceProps){
 const {slots}=data.taxi
 const inbound=leg==='inbound'
 const verified=data.taxi.verified&&data.mail.verified&&data.mail.school===true&&data.enrollment.state==='approved'
 const [selected,select]=useState('')
 const [query,search]=useState(''),[direction,setDirection]=useState(''),[area,setArea]=useState('')
 const head=(name:string)=>{setDirection(name);setArea('');select('')}
 const visible=slots.filter(t=>t.departure>now&&t.state==='open'&&t.direction===leg)
 const used=visible.map(t=>t.region||'')
 const names=[...directions.map(d=>d.name),...(direction===otherDirection||used.some(r=>directionOf(r)===otherDirection)?[otherDirection]:[])]
 const areas=areasIn(direction,used).sort((a,b)=>Number(used.includes(b))-Number(used.includes(a)))
 const keyword=searchKey(query)
 const matches=visible.filter(t=>(!direction||directionOf(t.region||'')===direction)&&searchKey(t.destination+' '+when(t.departure)+' '+(t.region||'')).includes(keyword))
 const results=matches.filter(t=>!area||t.region===area)
 const available=results.filter(t=>phase(t,now)==='모집 중')
 const choice=available.find(x=>x.id===selected)
 const [order,setOrder]=useState<string[]>([])
 if(!choice)results.sort((a,b)=>priority(a,now)-priority(b,now)||a.departure-b.departure)
 else results.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id))
 useEffect(()=>{if(!choice&&selected)select('')},[choice,selected])
 const submit=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault()
  const f=new FormData(e.currentTarget)
  if(!verified||!choice||choice.id!==f.get('trip')||!f.has('consent')||!f.has('sharing'))return
  if(await run('taxiJoin',{trip:choice.id,consent:true,sharing:true},'동행에 참여했어요. 모일 곳과 조 번호를 확인해 주세요.')){
   requestAnimationFrame(()=>document.querySelector<HTMLElement>('.taxi-meeting')?.focus())
  }
 }
 return <>
  <section className="box stack trip-list">
   <div className="trip-intro">
    <div><h2>{inbound?'어디서 출발하세요?':'어디까지 가세요?'}</h2>
     <p>{inbound?'같은 역에서 학교까지':'학교에서 같은 역까지'}<br/>재학생 2~4명이 함께 가요.</p></div>
    <img src="/taxi-station.webp" alt="" width={800} height={724}/>
   </div>
   {!verified&&<div className="trip-auth">
    <span>참여하려면 재학 인증이 필요해요.</span>
    <a href={data.mail.verified?'#verify':'#login'}>{data.mail.verified?'인증 확인':'로그인'}</a>
   </div>}
   {visible.length?<><label className="trip-search"><Search size={19} aria-hidden="true"/>
    <input aria-label="역 이름, 지역 또는 시간 검색" type="search" maxLength={60} placeholder="역 이름, 지역 또는 시간 검색" value={query} onChange={e=>{search(e.target.value);select('')}}/>
   </label>
   <div className="trip-areas">
    <select aria-label="시·도" value={direction} onChange={e=>head(e.target.value)}>
     <option value="">전체 지역</option>{names.map(name=><option key={name}>{name}</option>)}
    </select>
    <select aria-label="세부 지역" disabled={!direction} value={area} onChange={e=>{setArea(e.target.value);select('')}}>
     <option value="">세부 지역</option>{areas.map(a=><option key={a} value={a} disabled={!used.includes(a)}>{a}</option>)}
    </select>
   </div>
   <div className="row trip-summary">
    <span className="small" role="status">모집 중 {available.length}개 · 한국 시간</span>
    {(query||direction)?<button type="button" className="link" onClick={()=>{search('');head('')}}>전체 보기</button>:available.length>0&&<span className="small">일행이 있는 회차 우선</span>}
   </div>
   {results.length?<form onSubmit={submit}>
    <fieldset className="trip-options" aria-label="역과 출발 시각 선택">
     {results.map(t=><div key={t.id}>
      <DepartureOption slot={t} now={now} checked={choice?.id===t.id} select={()=>{setOrder(results.map(r=>r.id));select(t.id)}}/>
      {choice?.id===t.id&&<div className="stack trip-choice">
       <p>빈자리가 있는 조에 먼저 배정돼요. 현장에서 만나 모두 동의하면 대표 한 명이 카카오 T로 직접 호출하고 결제해요. 교통비 지원은 보장되지 않아요.</p>
       <details><summary>어떤 정보를 왜 수집하나요?</summary>
        <p>삼육동행 운영진은 학교 메일, 재학 인증 기록과 계정을 구분하는 변환값으로 재학생 여부와 방향별 중복 참여를 확인해요.</p>
        <p>조 배정과 출발 확인, 중복 지원 방지를 위해 회차, 조 번호, 임시 별명, 참여·도착 상태, 빠른 메시지, 대표 여부, 탑승 확인번호와 동의 여부, 정산 번호를 처리해요. 모집 현황은 회차별 빈자리와 조 수로 공개해요.</p>
        <p>신고하면 운영진이 회차, 조 번호, 사유와 신고 시각을 받아 확인해요. 동행·정산·신고 기록은 이의 처리가 끝난 뒤 행사 마감 정리 때 삭제해요.</p>
       </details>
       {verified&&<Agree>동행을 위한 개인정보 수집·이용에 동의합니다. (필수)</Agree>}
       <details><summary>다른 학생에게 무엇이 보이나요?</summary>
        <p>서로 만나 탑승 의사를 확인할 수 있도록 같은 조 학생에게 임시 별명, 참여·도착 상태, 빠른 메시지, 대표 여부와 탑승 동의 여부를 보여 줘요. 조에서 나가거나 출발이 확정되거나 회차가 끝나면 이 정보는 더 이상 보이지 않아요.</p>
        <p>혼자 기다리는 동안에는 다른 학생이 조를 옮겨 합류할 수 있도록 같은 회차의 다른 조에 조 번호와 대기 사실이 보일 수 있어요.</p>
        <p>출발을 확정하면 택시비 정산을 위해 같은 조 동승자에게 회차, 조 번호, 인원과 정산 번호를 행사 마감 정리 때까지 보여 줘요. 학교 메일과 학번은 일행에게 보이지 않아요.</p>
       </details>
       {verified?<><label className="agree"><input type="checkbox" name="sharing" required/><span>동행 참여 학생에게 위 정보를 제공하는 데 동의합니다. (필수)</span></label>
        <p className="small">각 동의를 거부할 수 있어요. 두 항목에 모두 동의해야 택시 동행을 신청할 수 있어요.</p>
        <button className="btn main" type="submit"><UsersRound aria-hidden="true"/>동행 신청하기</button></>:<a className="btn soft" href="#verify">동행 신청 전 재학 인증하기</a>}
      </div>}
     </div>)}
    </fieldset>
   </form>:<p className="trip-empty">조건에 맞는 회차가 없어요. 지역이나 검색어를 바꿔 보세요.</p>}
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
 const now=useTripTime(data)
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

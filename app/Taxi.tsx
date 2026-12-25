'use client'
import {useEffect,useState, type FormEvent} from 'react'
import {CarTaxiFront,MapPin,UsersRound,Check,ShieldCheck,UserRound,Clock3,Search} from 'lucide-react'
import {MailLink} from './Mail'
import {Support} from './Support'
import {Field,Note,Agree,type Run} from './Ride'
import {ActButton} from './Busy'
import {showCode,type Dashboard,type TeamInfo,type TripSlot} from './data'
import {StatusBadge,StatusText} from './RecordParts'
import {recordStatus,taxiStatus} from './record-status'
import {FareSplit} from './FareSplit'
import {taxiCost,taxiRoles} from './policy'
import {splitExample} from './public-feed'
import {areasIn,directionOf,directions,otherDirection} from './taxi-areas'
import './taxi-search.css'

type Props={data:Dashboard;run:Run}
const localTime=new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Seoul'})
const when=(v:number)=>localTime.format(v)
const cutoff=(t:TripSlot)=>t.closesAt||t.departure
function phase(t:TripSlot,now:number){
 if(cutoff(t)<=now)return '모집 마감'
 if(t.state==='paused')return '모집 중지'
 return t.opensAt&&now<t.opensAt?'모집 예정':'모집 중'
}
const searchKey=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'')

// Update the open/closed state between periodic server refreshes.
function useTripTime(data:Dashboard){
 const {serverNow,taxi:{slots}}=data
 const [at,setAt]=useState(serverNow)
 const now=Math.max(at,serverNow)
 const boundary=slots.reduce((next,t)=>{
  for(const stamp of [t.opensAt,cutoff(t),t.departure])if(stamp&&stamp>now)next=Math.min(next,stamp)
  return next
 },Infinity)
 useEffect(()=>{
  const delay=boundary-now
  if(!Number.isFinite(delay)||delay>2147483647)return
  const timer=setTimeout(()=>setAt(boundary),delay)
  return()=>clearTimeout(timer)
 },[boundary,now])
 return now
}

function AreaCard({name,slots,now,pressed,pick}:{name:string;slots:TripSlot[];now:number;pressed:boolean;pick:()=>void}){
 const count=(state:string)=>slots.filter(t=>phase(t,now)===state).length
 const open=count('모집 중'),soon=count('모집 예정')
 return <button type="button" className={open?'has-open':''} aria-pressed={pressed} onClick={pick}>
  <b>{name}</b><span>{open?'모집 중 '+open+'개':soon?'모집 예정 '+soon+'개':slots.length?'모집 마감':'모집 없음'}</span>
 </button>
}
function DepartureOption({slot:t,now,checked,select}:{slot:TripSlot;now:number;checked:boolean;select:()=>void}){
 const status=phase(t,now),open=status==='모집 중'
 const seats=t.occupancy||0,full=t.fullTeams||0,departed=t.confirmedTeams||0
 return <label className="trip-option">
  <input type="radio" name="trip" value={t.id} disabled={!open} checked={checked} onChange={select} required/>
  <span className="trip-card">
   <span className="row">
    <span className="trip-place">{open&&<span className="trip-check" aria-hidden="true">{checked&&<Check size={14}/>}</span>}<b>{t.destination}</b></span>
    <span className={'tag '+(open?'':status==='모집 예정'?'pending':'off')}>{status}</span>
   </span>
   <span className="trip-departure"><Clock3 size={16}/>{when(t.departure)} 출발{t.region?' · '+t.region:''}</span>
   {open?<span className="trip-seats">
    <span className="seats" aria-hidden="true">{[1,2,3,4].map(i=><span className={i<=seats?'taken':''} key={i}><UserRound size={15}/></span>)}</span>
    <span><b>{seats?'배정 예정 조':full||departed?'다음 조':'첫 조'} {seats}/4명</b> · {4-seats}자리</span>
   </span>:null}
   {open&&(full>0||departed>0)&&!seats&&<span className="small">앞 조는 모집을 마쳤어요. 신청하면 새 조에서 일행을 기다려요.</span>}
   {(full>0||departed>0)&&<span className="small">{[full?'4명 모집 완료 '+full+'개 조':'',departed?'출발 확정 '+departed+'개 조':''].filter(Boolean).join(' · ')}</span>}
   <span className="small">{status==='모집 예정'&&t.opensAt?when(t.opensAt)+' 모집 시작 · ':''}{when(cutoff(t))} 마감</span>
  </span>
 </label>
}
function Depart({group,stamp,run}:{group:TeamInfo;stamp?:string;run:Run}){
 const {trip,team,size,present,settlementId}=group
 if(!settlementId||size<2||present!==size)return null
 return <ActButton action="taxiConfirm" className="btn main" onClick={()=>{
  if(confirm(team+'조 '+size+'명 모두 탑승에 동의했고 대표 결제자를 확인했나요? 출발을 확정하면 조원과 대표자를 변경할 수 없습니다.'))
   run('taxiConfirm',{trip,team,size,stamp,settlementId,consent:true},'출발을 확정했어요. 도착 후 대표 결제자가 택시비를 신청해 주세요.')
 }}>{stamp?'우리 조 출발 확정':team+'조 출발 확정'}</ActButton>
}
function Settlement({data}:{data:Dashboard}){
 const bill=data.taxi.settlement
 if(!bill)return null
 const filed=data.mine.find(r=>r.settlement===bill.id&&!['rejected','cancelled'].includes(r.state))
 return <section className="box stack ticket" id="my-taxi" tabIndex={-1}>
  <div className="row"><h2>내 택시 동행</h2><StatusBadge status={data.taxi.current?{label:'출발 확정',tone:'done'}:{label:'회차 종료',tone:'end'}}/></div>
  <div className="boarding">
   <div className="row"><h2><CarTaxiFront/>{bill.destination}</h2><b>{bill.team}조</b></div>
   <dl className="ride-facts"><div><dt><Clock3 aria-hidden="true"/>출발 시각</dt><dd>{when(bill.departure)}</dd></div>
    <div><dt><UsersRound aria-hidden="true"/>함께 탄 인원</dt><dd>본인 포함 {bill.size}명 · {bill.leader?'대표 결제자':'동승자'}</dd></div></dl>
   <div className="row team"><span>조별 정산 번호</span><strong>{showCode(bill.id)}</strong></div>
  </div>
  {bill.leader&&!data.taxi.verified&&!filed?<Note>공동 택시비를 신청하려면 조원 모두 <a href="#verify" className="link">재학 인증</a>을 마쳐야 해요. 이전에 참여한 계정으로 인증할 수 없다면 운영진에게 문의해 주세요.</Note>:bill.leader?<>{filed?<div className="row"><span>조별 택시비 신청</span><StatusBadge status={recordStatus(filed,{student:true})}/></div>:<>
   <p>도착 후 택시비 영수증을 올리고 실제로 부담한 금액을 신청해 주세요. 회차가 종료돼도 교통비 신청 기간까지 신청할 수 있어요.</p>
   <Note>개인 교통비와 대표 택시비를 합쳐 1인 최대 신청 한도가 적용됩니다. 후원 상황에 따라 신청 금액의 전부 또는 일부를 지원받지 못할 수 있습니다.</Note>
   {data.config.accepting?<a className="btn main" href="#apply">대표 택시비 신청하기</a>:<p className="small">현재는 교통비 신청 기간이 아니에요. 신청 일정을 확인해 주세요.</p>}
  </>}</>:<p>같은 택시비는 대표 결제자 한 명만 신청해요. 공동 정산에는 조원 모두의 재학 인증이 필요해요. 직접 결제한 다른 구간은 재학 인증 후 따로 신청할 수 있어요.</p>}
  <p className="small">한 행사에서 한 조만 확정할 수 있어요. 잘못된 배정이나 안전 문제는 운영진에게 알려 주세요.</p>
  <Support contact={data.config.contact} mode="link"/>
 </section>
}
export function MyTaxi({data,run}:Props){
 const t=data.taxi.current
 if(data.taxi.settlement)return <Settlement data={data}/>
 if(!t)return null
 if(t.confirmed)return <Note>출발이 확정됐어요. 새로고침해 조별 정산 번호를 확인해 주세요.</Note>
 const ref={trip:t.id,stamp:t.stamp}
 const leave=<ActButton action="taxiLeave" className="link danger" onClick={()=>{if(confirm((t.leader?'대표 역할을 해제하고 ':'')+'동행에서 나갈까요? 기존 자리가 다른 학생에게 배정될 수 있습니다.'))run('taxiLeave',ref,'택시 동행에서 나왔어요.','taxi')}}>동행 나가기</ActButton>
 const release=<ActButton action="taxiLead" className="link" onClick={()=>{if(confirm('대표 역할을 내려놓을까요? 다른 조원이 다시 대표를 맡을 수 있어요.'))run('taxiLead',{...ref,leader:false,settlementId:t.settlementId},'대표 역할을 내려놓았어요.')}}>대표 역할 내려놓기</ActButton>
 // Before departure, participants from the previous verification flow can still free their seats.
 if(!data.mail.verified||!data.mail.school||data.enrollment.state!=='approved')return <section className="box stack">
  <h2>{t.destination} · {t.team}조</h2>
  <Note>출발하려면 조원 모두 학교 이메일과 수윙스 재학 인증을 마쳐야 해요. 참여하지 않으면 동행에서 나가 주세요.</Note>
  <MailLink data={data}/>
  {t.leader&&release}
  {leave}
 </section>
 const closed=phase(t,data.serverNow)!=='모집 중'
 const status=taxiStatus(t,closed)
 return <section className="box stack ticket" id="my-taxi" tabIndex={-1}>
  <div className="row"><h2>내 택시 동행</h2><StatusBadge status={status}/></div>
  <div className="boarding">
   <div className="row"><h2><CarTaxiFront/>{t.destination}</h2><b>{t.team}조</b></div>
   <dl className="ride-facts"><div><dt><Clock3 aria-hidden="true"/>출발 예정</dt><dd>{when(t.departure)}</dd></div>
    <div><dt><MapPin aria-hidden="true"/>집결 장소</dt><dd>{t.meeting}</dd></div></dl>
   <div className="row team"><span>확인 코드 · 조 번호</span><strong>{t.sign} · {t.team}조</strong></div>
  </div>
  <StatusText status={status}/>
  <a className="rs-help" href="#guide/meeting">집결 장소와 확인 코드 안내 보기</a>
  <div className="row"><div><h3>일행 {t.size}명 / 4명</h3><p className="small">집결지 도착 {t.present}명 · 본인 포함</p></div>
   <div className="seats" aria-hidden="true">{[1,2,3,4].map(i=><span className={i<=t.present?'here':i<=t.size?'taken':''} key={i}>{i<=t.present?<Check/>:<UserRound/>}</span>)}</div></div>
  {t.waitingTeam&&!closed&&<div className="cheer"><b>이 회차에 혼자 기다리는 학생이 있어요.</b><p>원하면 {t.waitingTeam}조로 옮겨 함께 갈 수 있어요. {t.size>1?'이동하기 전에 지금 일행에게도 알려 주세요.':''}</p>
   <ActButton action="taxiMove" className="link" onClick={()=>{if(confirm((t.leader?'대표 역할을 내려놓고 ':'')+t.team+'조를 나와 같은 회차의 '+t.waitingTeam+'조로 이동할까요?'))run('taxiMove',{...ref,team:t.waitingTeam,consent:true},'바뀐 조 번호를 확인해 주세요.')}}>{t.waitingTeam}조로 옮기기</ActButton></div>}
  <Note>운영진에게 확인 코드와 조 번호만 보여 주세요. 개인정보는 공유하지 마세요. 모두 동의할 때만 함께 타고, 불편하면 탑승하지 말고 운영진에게 알려 주세요.<Support contact={data.config.contact} mode="link"/></Note>
  <ActButton action="taxiArrive" className={'btn '+(t.arrived?'soft':'main')} onClick={()=>run('taxiArrive',{...ref,arrived:!t.arrived},t.arrived?'도착 표시를 취소했어요.':'집결지 도착을 표시했어요.')}>{t.arrived?'도착 표시 취소':'집결지에 도착했어요'}</ActButton>
  {(t.size>=2||t.leader)&&<div className="stack team-line">
   <div className="row"><h3>택시비 대표 결제자</h3><span className={'tag '+(t.hasLeader?'':'pending')}>{t.leader?'나':t.hasLeader?'선정 완료':'선정 전'}</span></div>
   <p>{t.hasLeader?'조원 모두 도착을 표시한 뒤 대표자나 운영진이 출발을 확정해 주세요. 확정 후에는 대표 교체와 조 이동이 불가능해요.':'함께 의논해서 택시비를 결제하고 영수증을 올릴 한 명을 정해 주세요. 대표자 본인이 아래 버튼을 눌러 주세요.'}</p>
   {!t.hasLeader&&<ActButton action="taxiLead" className="btn soft" onClick={()=>{if(confirm('우리 조의 대표로 택시비를 결제하고 도착 후 직접 신청할까요? 개인 교통비와 합산해 1인 최대 신청 한도가 적용됩니다.'))run('taxiLead',{...ref,leader:true},'대표 결제자로 등록했어요.')}}>제가 대표로 결제할게요</ActButton>}
   {t.leader&&<>
    <Depart group={{...t,trip:t.id}} stamp={t.stamp} run={run}/>
    {release}
   </>}
  </div>}
  {leave}
 </section>
}

export function Taxi({data,run}:Props){
 const {slots,current}=data.taxi
 const split=splitExample()
 const verified=data.mail.verified&&data.mail.school===true&&data.enrollment.state==='approved'
 const [selected,select]=useState('')
 const [query,search]=useState(''),[direction,setDirection]=useState(''),[area,setArea]=useState('')
 const now=useTripTime(data)
 const visible=slots.filter(t=>t.departure>now&&t.state==='open')
 const used=visible.map(t=>t.region||'')
 const names=[...directions.map(d=>d.name),...(direction===otherDirection||used.some(r=>directionOf(r)===otherDirection)?[otherDirection]:[])]
 const keyword=searchKey(query)
 const matches=visible.filter(t=>(!direction||directionOf(t.region||'')===direction)&&searchKey(t.destination).includes(keyword))
 const results=matches.filter(t=>!area||t.region===area)
 // Areas with trips come first; the rest keep the listed order.
 const areas=areasIn(direction,used).map(name=>({name,slots:matches.filter(t=>t.region===name)})).sort((a,b)=>+!a.slots.length-+!b.slots.length)
 const available=results.filter(t=>phase(t,now)==='모집 중')
 const choice=available.find(x=>x.id===selected)
 useEffect(()=>{if(!choice&&selected)select('')},[choice,selected])
 const head=(name:string)=>{setDirection(name);setArea('')}
 const clear=()=>{search('');head('');select('')}
 const submit=(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault()
  const f=new FormData(e.currentTarget)
  if(verified&&choice&&choice.id===f.get('trip'))run('taxiJoin',{trip:choice.id,consent:f.has('consent')},'택시 동행을 신청했어요. 마이페이지에서 일행과 집결 장소를 확인해 주세요.','me')
 }
 const choosing=!current&&!data.taxi.settlement&&visible.length>0
 return <div className="stack taxi">
  {current||data.taxi.settlement?<MyTaxi data={data} run={run}/>:<>
   <div className="night"><div><h2>같은 역까지<br/>함께 가요</h2><p>2~4명이 한 조가 돼요</p></div><img src="/taxi-station.webp" alt="" width="800" height="724"/></div>
   {!verified&&<MailLink data={data}/>}
   {!data.mail.verified&&data.mail.open&&data.mail.apiKey&&<a className="btn soft" href="#login">이미 가입했어요 · 로그인</a>}
   {visible.length?<section className="box stack">
    <div><h2>어디까지 가세요?</h2><p className="small">도착지와 출발 시각이 같은 학생끼리 한 조가 돼요.</p></div>
    <label className="trip-search"><Search size={19} aria-hidden="true"/>
     <input aria-label="도착지 검색" type="search" inputMode="search" maxLength={60} placeholder="역 이름 또는 도착지 검색" value={query} onChange={e=>search(e.target.value)}/>
    </label>
    <h3 id="trip-direction">방향으로 고르기</h3>
    <div className="trip-directions" role="group" aria-labelledby="trip-direction">
     {['',...names].map(name=><button type="button" key={name} aria-pressed={name===direction} onClick={()=>head(name)}>{name||'전체'}</button>)}
    </div>
    {direction&&<>
     {!matches.some(t=>phase(t,now)==='모집 중')&&<p className="trip-empty">지금 모집 중인 {direction} 회차가 없어요.</p>}
     <div className="trip-areas" role="group" aria-label={direction+' 세부 지역'}>
      {areas.map(({name,slots})=><AreaCard key={name} name={name} slots={slots} now={now} pressed={name===area} pick={()=>setArea(name===area?'':name)}/>)}
     </div>
    </>}
    <div className="row trip-summary">
     <span className="small" role="status">{area||direction?(area||direction)+' · ':''}회차 {results.length}개 · 모집 중 {available.length}개 · 한국 시간</span>
     {(query||direction)&&<button type="button" className="link" onClick={clear}>전체 보기</button>}
    </div>
    {results.length?<form className="stack" onSubmit={submit}>
     <fieldset className="trip-options" aria-label="도착지와 출발 시각 선택">
      {results.map(t=><DepartureOption key={t.id} slot={t} now={now} checked={t.id===choice?.id} select={()=>select(t.id)}/>)}
     </fieldset>
     {available.length>0?<div className="stack">
    {choice?<div className="trip-choice"><strong>{choice.destination} 선택</strong><span>{when(choice.departure)} 출발</span></div>:<p className="small">모집 중인 회차 하나를 선택해 주세요. 신청하면 빈자리가 있는 조부터 자동으로 배정돼요.</p>}
    {verified&&<p className="success"><ShieldCheck/>재학 인증 완료</p>}
    <Note><strong>{taxiCost}</strong><br/>차량 호출과 교통비 신청은 택시 동행 신청과 별개예요. 택시비는 대표 결제자만 실제로 부담한 만큼 신청해 주세요. 집결지에서 같은 조인지 확인한 후 함께 탈지 결정해 주세요.</Note>
    <details><summary>동행을 위한 정보 처리 안내</summary><p>자율 운영진이 학교 메일과 재학 인증 기록, 계정 식별값의 변환값으로 중복 참여를 확인합니다. 회차별 배정 예정 인원과 모집 완료·출발 확정 조 수를 공개합니다. 같은 조에는 인원, 도착 인원, 대표 선정 여부와 출발 확정 후 정산 번호를 표시합니다. 혼자 대기할 때 같은 회차의 다른 조에 조 번호와 대기 사실이 보일 수 있어요. 회차가 끝나도 중복 지원 방지를 위해 확정한 조와 대표자 기록은 이의 처리가 끝날 때까지 보관한 뒤 운영자가 삭제합니다. 동의를 거부하면 동행을 신청할 수 없습니다.</p></details>
    {verified?<>
     <Agree key={choice?.id||'select'}>동행 안내와 정보 처리에 동의합니다.</Agree>
     <ActButton action="taxiJoin" className="btn main" disabled={!choice}><UsersRound aria-hidden="true"/>택시 동행 신청하기</ActButton>
    </>:<a className="btn soft" href="#verify">재학 인증하기</a>}
     </div>:<p>지금은 선택할 수 있는 회차가 없어요. 모집 시간을 확인해 주세요.</p>}
    </form>:<p className="trip-empty">조건에 맞는 회차가 없어요. 다른 지역을 고르거나 전체 보기를 눌러 보세요.</p>}
   </section>:<div className="box stack">{data.config.stage==='closed'?<div><h2>학생총회 택시 동행이 종료됐어요</h2><p>참여한 동행과 조별 택시비 신청은 <a href="#me">내역</a>에서 확인해 주세요.</p></div>:<div><h2>현재 모집 중인 택시 동행이 없어요</h2><p>운영진이 모집을 시작하면 이곳에서 도착지와 출발 시각을 고를 수 있어요.</p></div>}{verified&&<p className="success"><ShieldCheck/>재학 인증 완료</p>}</div>}
  </>}
  <section className="box stack steps"><h2>안전하게 만나는 방법</h2>
   <div><b>재학 인증을 마쳐 주세요</b><p>학교 이메일을 인증하고 수윙스 학적정보조회에서 학적상태가 ‘재학’으로 확인된 학생만 동행에 참여할 수 있어요.</p></div>
   <div><b>함께 탈 사람을 만나요</b><p><a href="#me">마이페이지</a>의 ‘택시 동행’에서 모일 장소를 확인해 주세요. 도착하면 운영진에게 5자리 확인 코드와 조 번호를 보여 주세요. 연락처나 집 주소는 알려 주지 않아도 돼요.</p></div>
   <div><b>모두 동의하면 출발을 확정해요</b><p>대표 결제자를 정하고 각자 도착을 표시해 주세요. 탑승 직전 대표자나 운영진이 출발을 확정하면 같은 곳에서 타고 함께 내려요. 불편하면 언제든 탑승을 거절할 수 있어요.</p></div>
   <div><b>택시비는 한 조에 한 번만 신청해요</b><p>대표 결제자가 도착 후 실제로 부담한 택시비를 신청해 주세요. 개인 교통비와 1인 최대 신청 한도를 함께 써요.{!choosing&&<> <strong>{taxiCost}</strong></>}</p></div>
   {split&&<FareSplit {...split}/>}
   <section className="taxi-roles" aria-label="역할별 할 일">{taxiRoles.map(([name,duties])=><div key={name}><h3>{name}</h3><ul>{duties.map(text=><li key={text}>{text}</li>)}</ul></div>)}</section>
   <Support contact={data.config.contact} mode="link"/>
  </section>
 </div>
}
export function TaxiManager({data,run}:Props){
 const {slots,groups}=data.taxi
 const c=data.config
 const now=useTripTime(data)
 const [region,setRegion]=useState(''),custom=region==='custom'
 async function create(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const form=e.currentTarget,f=new FormData(form)
  if(await run('taxiCreate',{...Object.fromEntries(f),checked:f.has('consent')},'회차를 만들었습니다. 내용을 확인한 뒤 모집을 열어 주세요.')){form.reset();setRegion('')}
 }
 return <div className="stack">
  <form className="box stack" onSubmit={create}><h2>귀가 동행 회차 만들기</h2>
   <Note>행사 날짜와 공개 문의처를 먼저 저장하세요. 회차를 만든 뒤 아래에서 ‘모집 열기’를 눌러야 학생에게 표시됩니다. 모든 시각은 한국 시간입니다.</Note>
   <Field label="지역 (선택)"><select name={custom?undefined:'region'} value={region} onChange={e=>setRegion(e.target.value)}>
    <option value="">지정하지 않음</option>
    {directions.map(d=><optgroup label={d.name} key={d.name}>{d.areas.map(name=><option key={name}>{name}</option>)}</optgroup>)}
    <option value="custom">직접 입력</option>
   </select><span className="muted">지역을 고르면 학생이 방향별 지역 카드에서 이 회차를 찾을 수 있어요.</span></Field>
   {custom&&<Field label="지역 이름"><input name="region" maxLength={20} required placeholder="예시 강원 춘천"/><span className="muted">서울, 경기, 인천으로 시작하면 해당 방향에, 나머지는 기타에 표시돼요.</span></Field>}
   <div className="pair"><Field label="공통 하차 지점 (공개)"><input name="destination" maxLength={40} placeholder="예시 화랑대역 1번 출구" required/></Field><Field label="출발 일시 (한국 시간)"><input name="departure" type="datetime-local" required defaultValue={c.date?c.date+'T21:00':''}/></Field></div>
   <Field label="집결 장소 (참여자에게만 공개)"><input name="meeting" maxLength={70} placeholder="운영진이 있는 교내 안내소 등" required/></Field>
   <div className="pair">
    <Field label="모집 시작 (선택)"><input type="datetime-local" name="opensAt"/></Field>
    <Field label="모집 마감 (선택)"><input type="datetime-local" name="closesAt"/></Field>
   </div>
   <p className="small">비워 둔 경우 ‘모집 열기’를 누른 시점부터 출발 전까지 신청할 수 있습니다. 마감은 시작보다 늦고 출발 시각과 같거나 빨라야 합니다.</p>
   <Agree>현장 조 번호 대조와 안전 안내를 준비하고, 동행 운영에 적용되는 기준을 확인했습니다. 운영진은 차량을 배차하거나 요금을 수납하지 않습니다.</Agree>
   <button className="btn main" disabled={!c.date||!c.contact}>회차 만들기</button>
  </form>
  <h2>운영 중인 회차 {slots.length}개</h2>
  {slots.map(t=>{
   const list=groups.filter(g=>g.trip===t.id)
   const expired=cutoff(t)<=now,open=t.state==='open',status=phase(t,now)
   const change=(state:string)=>run('taxiState',{trip:t.id,previous:t.state,state},state==='ended'?'회차를 종료했습니다.':'모집 상태를 변경했습니다.')
   return <article className="box stack" key={t.id}>
    <div className="row"><h2>{t.destination}</h2><span className={'tag '+(!open||expired?'off':status==='모집 예정'?'pending':'')}>{t.departure<=now?'출발 시각 지남':status}</span></div>
    <div><p>{t.region?t.region+' · ':''}{when(t.departure)} 출발 · {t.meeting} 집결</p>
     <p className="small">모집 시작 {t.opensAt?when(t.opensAt):'수동'} · 마감 {when(cutoff(t))}</p>
    </div>
    {list.length?list.map(g=><div className="row team-line" key={g.team}>
     <div><b>{t.sign} · {g.team}조</b><p className="small">{g.size===1?'1명 대기':'일행 '+g.size+'명'} · 도착 {g.present}명</p></div>
     {g.confirmed?<span className="tag">출발 확정 · {showCode(g.settlementId!)}</span>:<>
      <span className={'tag '+(g.hasLeader?'':'pending')}>{g.hasLeader?'대표 선정 완료':'대표 미정'}</span>
      <Depart group={g} run={run}/>
     </>}
    </div>):<p>참여한 학생이 없습니다.</p>}
    <div className="pair">{!expired&&<button className={'btn '+(open?'soft':'main')} onClick={()=>change(open?'paused':'open')}>{open?'모집 닫기':'모집 열기'}</button>}<button className="btn soft danger" onClick={()=>{if(confirm('회차를 종료할까요? 출발 미확정 '+list.filter(g=>!g.confirmed).length+'개 조는 해제되어 조별 정산을 신청할 수 없습니다. 출발 확정 기록은 유지됩니다.'))change('ended')}}>회차 종료</button></div>
   </article>
  })}
 </div>
}

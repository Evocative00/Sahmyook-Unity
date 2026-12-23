'use client'
import {useState, type FormEvent} from 'react'
import {CarTaxiFront,MapPin,UsersRound,Check,ShieldCheck,UserRound,Clock3} from 'lucide-react'
import {MailLink} from './Mail'
import {Field,Note,Agree,type Run} from './Ride'
import {showCode,type Dashboard,type TeamInfo} from './data'

type Props={data:Dashboard;run:Run}
const when=(v:number)=>new Date(v).toLocaleString('ko-KR',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Seoul'})
function Depart({group,stamp,run}:{group:TeamInfo;stamp?:string;run:Run}){
 const {trip,team,size,present,settlementId}=group
 if(!settlementId||size<2||present!==size)return null
 return <button className="btn main" onClick={()=>{
  if(confirm(team+'조 '+size+'명 모두 탑승에 동의했고 대표 결제자를 확인했나요? 출발을 확정하면 조원과 대표자를 변경할 수 없습니다.'))
   run('taxiConfirm',{trip,team,size,stamp,settlementId,consent:true},'출발을 확정했습니다. 도착 후 대표자가 택시비를 신청하세요.')
 }}>{stamp?'우리 조 출발 확정':team+'조 출발 확정'}</button>
}
function Settlement({data}:{data:Dashboard}){
 const bill=data.taxi.settlement
 if(!bill)return null
 const filed=data.mine.some(r=>r.settlement===bill.id&&!['rejected','cancelled'].includes(r.state))
 return <section className="box stack ticket">
  <div className="row"><h2>내 택시 동행</h2><span className="tag">{data.taxi.current?'출발 확정':'회차 종료'}</span></div>
  <div className="boarding">
   <div className="row"><h2><CarTaxiFront/>{bill.destination}</h2><b>{bill.team}조</b></div>
   <p><Clock3 size={18}/>{when(bill.departure)} 출발</p>
   <p><UsersRound size={18}/>본인 포함 {bill.size}명 · {bill.leader?'대표 결제자':'동승자'}</p>
   <div className="row team"><span>조별 정산 번호</span><strong>{showCode(bill.id)}</strong></div>
  </div>
  {bill.leader?<>{filed?<p className="success"><Check/>우리 조의 택시비 신청을 접수했어요.</p>:<>
   <p>도착 후 택시비 영수증을 올리고 실제 부담한 금액을 신청하세요. 회차가 종료돼도 교통비 접수 기간까지 신청할 수 있어요.</p>
   <Note>개인 교통비와 대표 택시비를 합쳐 1인 지원 한도가 적용됩니다. 지원은 보장되지 않아요.</Note>
   {data.config.accepting?<a className="btn main" href="#apply">대표 택시비 신청하기</a>:<p className="small">현재 교통비 신청이 닫혀 있습니다. 접수 일정을 확인하세요.</p>}
  </>}</>:<p>같은 택시비는 대표 결제자 한 명만 신청해요. 직접 결제한 다른 구간의 개인 교통비는 따로 신청할 수 있어요.</p>}
  <p className="small">한 행사에서 한 조만 확정할 수 있습니다. 잘못된 배정이나 안전 문제는 운영진에게 알려 주세요.<br/>문의　{data.config.contact}</p>
 </section>
}
export function MyTaxi({data,run}:Props){
 const t=data.taxi.current
 if(data.taxi.settlement)return <Settlement data={data}/>
 if(!t)return null
 if(t.confirmed)return <Note>출발이 확정됐습니다. 새로고침해 조별 정산 번호를 확인하세요.</Note>
 const ref={trip:t.id,stamp:t.stamp}
 const closed=t.departure<=Date.now()||t.state==='paused'
 return <section className="box stack ticket">
  <div className="row"><h2>내 택시 동행</h2><span className={'tag '+(t.size<2?'pending':'')}>{t.size>=2?'동행 연결됨':closed?'일행 없음':'동행 기다리는 중'}</span></div>
  <div className="boarding">
   <div className="row"><h2><CarTaxiFront/>{t.destination}</h2><b>{t.team}조</b></div>
   <p><Clock3 size={18}/>{when(t.departure)} 출발</p>
   <p><MapPin size={18}/>{t.meeting} 집결</p>
   <div className="row team"><span>현장 확인 표식</span><strong>{t.sign} · {t.team}조</strong></div>
  </div>
  <div className="row"><div><h3>일행 {t.size}명 / 4명</h3><p className="small">집결지 도착 {t.present}명 · 본인 포함</p></div>
   <div className="seats" aria-hidden="true">{[1,2,3,4].map(i=><span className={i<=t.present?'here':i<=t.size?'taken':''} key={i}>{i<=t.present?<Check/>:<UserRound/>}</span>)}</div></div>
  <p>{t.size>=2?'안내소에서 같은 표식과 조 번호를 확인하세요. 모두 동의할 때만 함께 타세요.':closed?'모집이 끝나 일행이 없어요. 안내소에서 다른 귀가 방법을 확인하세요.':'한 명이 더 참여하면 연결돼요. 출발 전까지 이 화면에서 인원을 확인해 주세요.'}</p>
  {t.waitingTeam&&!closed&&<div className="cheer"><b>이 회차에 혼자 기다리는 학생이 있어요.</b><p>원하면 {t.waitingTeam}조로 옮겨 함께 갈 수 있어요. {t.size>1?'이동하기 전에 지금 일행에게도 알려 주세요.':''}</p>
   <button className="link" onClick={()=>{if(confirm((t.leader?'대표 역할을 내려놓고 ':'')+t.team+'조를 나와 같은 회차의 '+t.waitingTeam+'조로 이동할까요?'))run('taxiMove',{...ref,team:t.waitingTeam,consent:true},'새로운 조의 표식을 확인해 주세요.')}}>{t.waitingTeam}조로 옮기기</button></div>}
  <Note>운영진에게 이 표식만 보여 주세요. 개인 조회키나 현장 코드는 공유하지 마세요. 불편하면 탑승하지 말고 운영진에게 알려 주세요.<br/>문의　{data.config.contact}</Note>
  <button className={'btn '+(t.arrived?'soft':'main')} onClick={()=>run('taxiArrive',{...ref,arrived:!t.arrived},t.arrived?'도착 표시를 취소했습니다.':'집결지 도착을 표시했습니다.')}>{t.arrived?'도착 표시 취소':'집결지에 도착했어요'}</button>
  {(t.size>=2||t.leader)&&<div className="stack team-line">
   <div className="row"><h3>택시비 대표 결제자</h3><span className={'tag '+(t.hasLeader?'':'pending')}>{t.leader?'나':t.hasLeader?'선정 완료':'선정 전'}</span></div>
   <p>{t.hasLeader?'조원 모두 도착을 표시한 뒤 대표자나 운영자가 출발을 확정해 주세요. 확정 후에는 대표 교체와 조 이동이 불가능해요.':'함께 의논해서 택시비를 결제하고 영수증을 올릴 한 명을 정하세요. 대표자 본인이 아래 버튼을 눌러 주세요.'}</p>
   {!t.hasLeader&&<button className="btn soft" onClick={()=>{if(confirm('우리 조의 대표로 택시비를 결제하고 도착 후 직접 신청할까요? 개인 교통비와 합산해 한도가 적용됩니다.'))run('taxiLead',{...ref,leader:true},'대표 결제자로 등록했습니다.')}}>제가 대표로 결제할게요</button>}
   {t.leader&&<>
    <Depart group={{...t,trip:t.id}} stamp={t.stamp} run={run}/>
    <button className="link" onClick={()=>{if(confirm('대표 역할을 내려놓을까요? 다른 조원이 다시 대표를 맡을 수 있어요.'))run('taxiLead',{...ref,leader:false,settlementId:t.settlementId},'대표 역할을 해제했습니다.')}}>대표 역할 내려놓기</button>
   </>}
  </div>}
  <button className="link danger" onClick={()=>{if(confirm((t.leader?'대표 역할을 해제하고 ':'')+'동행에서 나갈까요? 기존 자리가 다른 학생에게 배정될 수 있습니다.'))run('taxiLeave',ref,'동행에서 나왔습니다.','taxi')}}>동행 나가기</button>
 </section>
}

export function Taxi({data,run}:Props){
 const {slots,verified,current}=data.taxi
 const [selected,select]=useState('')
 const choice=slots.find(x=>x.id===selected)
 const submit=(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault()
  const f=new FormData(e.currentTarget)
  if(choice)run('taxiJoin',{trip:choice.id,code:f.get('code'),consent:f.has('consent')},'마이페이지에서 일행과 집결 장소를 확인하세요.','me')
 }
 return <div className="stack taxi">
  {current||data.taxi.settlement?<MyTaxi data={data} run={run}/>:<>
   <div className="night"><div><span>현장 확인 · 2~4명</span><h2>같은 역까지<br/>함께 가요</h2></div><img src="/ride-night.svg" alt=""/></div>
   {!verified&&(data.mail.open||data.mail.verified)&&<MailLink data={data}/>}
   {!data.mail.verified&&!data.mail.open&&data.mail.apiKey&&<a className="btn soft" href="#login">학생 로그인으로 내 택시 동행 확인하기</a>}
   {slots.length?<form className="box stack" onSubmit={submit}>
    <div><h2>어디까지 가세요?</h2><p>도착지와 출발 시각이 같은 학생끼리 한 조가 돼요. 한 번에 한 회차만 신청할 수 있어요.</p></div>
    <Field label="도착지와 출발 시각 (한국 시간)"><select name="trip" required value={choice?.id||''} onChange={e=>select(e.target.value)}>
     <option value="">회차를 선택하세요</option>{slots.map(s=><option key={s.id} value={s.id}>{s.destination} · {when(s.departure)}</option>)}
    </select></Field>
    {verified?<p className="success"><ShieldCheck/>{data.enrollment.state==='approved'?'학교 메일과 학적 확인을 마쳤어요.':'현장 코드 확인을 마쳤어요.'}</p>:<Field label="현장 코드"><input name="code" required maxLength={20} autoComplete="off" placeholder="예시 1234-ABCD-5678"/><span className="muted">{!data.mail.verified&&data.mail.apiKey&&<>학적 승인을 받았다면 <a href="#login">학생 로그인</a>으로 신청하세요. </>}비회원도 행사장에서 본인 학생증을 보여 주고 받은 12자리 코드로 신청할 수 있어요.</span></Field>}
    <Note>집결지에서 같은 조인지 확인한 후 함께 탈지 결정하세요. 차량 호출·배차와 교통비 신청은 별개입니다. 택시비는 대표 결제자만 실제 부담한 만큼 신청하세요.</Note>
    <details><summary>동행을 위한 정보 처리 안내</summary><p>자율 운영진이 학교 메일과 학적 확인 기록 또는 현장 코드, 계정 식별값 또는 비회원 개인 조회키의 변환값으로 중복 참여를 확인합니다. 같은 조에는 인원, 도착 인원, 대표 선정 여부와 출발 확정 후 정산 번호를 표시합니다. 혼자 대기할 때 같은 회차의 다른 조에 조 번호와 대기 사실이 보일 수 있어요. 회차가 끝나도 중복 지원 방지를 위해 확정한 조와 대표자 기록은 이의 처리가 끝날 때까지 보관한 뒤 운영자가 삭제합니다. 동의를 거부하면 동행을 신청할 수 없습니다.</p></details>
    <Agree>{data.mail.verified?'동행 안내와 정보 처리에 동의합니다.':'동행 안내와 정보 처리에 동의하며 이 브라우저에 개인 조회키를 저장합니다.'}</Agree>
    <button className="btn main" disabled={!choice}><UsersRound/>동행 신청하기</button>
   </form>:<div className="box stack"><div><h2>지금은 모집 중인 회차가 없어요</h2><p>운영자가 회차를 열면 이곳에서 도착지와 출발 시각을 고를 수 있어요.</p></div>{verified&&<p className="success"><ShieldCheck/>{data.enrollment.state==='approved'?'학적 확인 완료':'현장 코드 확인 완료'}</p>}</div>}
  </>}
  <section className="box stack steps"><h2>안전하게 만나는 방법</h2>
   <div><b>학생 확인을 마쳐 주세요</b><p>사전에 학교 메일과 학적 확인을 마치면 현장 코드 없이 신청할 수 있어요. 그 외에는 안내소에서 학생증을 보여 주고 코드를 받으세요.</p></div>
   <div><b>조 번호와 표식을 대조해요</b><p><a href="#me">마이페이지</a>에 표시된 집결지에서 운영진과 일행을 확인하세요. 연락처와 집 주소를 나누지 않아도 돼요.</p></div>
   <div><b>모두 동의하면 출발을 확정해요</b><p>대표 결제자를 정하고 각자 도착을 표시하세요. 탑승 직전 대표자나 운영자가 출발을 확정하면 같은 곳에서 타고 함께 내려요. 불편하면 언제든 탑승을 거절할 수 있어요.</p></div>
   <div><b>택시비는 한 조에 한 번만 신청해요</b><p>대표자가 도착 후 결제한 택시비를 신청하세요. 개인 교통비와 지원 한도를 공유합니다. 지원은 보장되지 않으니 출발 전에 부담할 비용을 정하세요.</p></div>
   <Note>운영 문의　{data.config.contact||'행사 전 공지 예정'}<br/>위급한 상황에는 112에 신고하세요.</Note>
  </section>
 </div>
}
export function TaxiManager({data,run}:Props){
 const {slots,groups}=data.taxi
 const c=data.config
 async function create(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const form=e.currentTarget,f=new FormData(form)
  if(await run('taxiCreate',{...Object.fromEntries(f),checked:f.has('consent')},'회차를 만들었습니다. 내용을 확인한 뒤 모집을 열어 주세요.'))form.reset()
 }
 return <div className="stack">
  <form className="box stack" onSubmit={create}><h2>귀가 동행 회차 만들기</h2>
   <Note>행사 날짜와 공개 문의처를 먼저 저장하세요. 학교 메일과 학적 확인 또는 현장 코드로 참여합니다. 한 조에 2~4명을 배정하고 출발 시각에 새 참여를 마감합니다. 대표자를 정하고 모든 조원이 도착을 표시하면 대표자나 운영자가 출발을 확정할 수 있습니다.</Note>
   <div className="pair"><Field label="공통 하차 지점 (공개)"><input name="destination" maxLength={40} placeholder="예시 화랑대역 1번 출구" required/></Field><Field label="출발 일시 (한국 시간)"><input name="departure" type="datetime-local" required defaultValue={c.date?c.date+'T21:00':''}/></Field></div>
   <Field label="집결 장소 (참여자에게만 공개)"><input name="meeting" maxLength={70} placeholder="운영진이 있는 교내 안내소 등" required/></Field>
   <Agree>현장 학생증 확인과 안전 안내를 준비하고, 동행 운영에 적용되는 기준을 확인했습니다. 운영진은 차량을 배차하거나 요금을 수납하지 않습니다.</Agree>
   <button className="btn main" disabled={!c.date||!c.contact}>회차 만들기</button>
  </form>
  <h2>운영 중인 회차 {slots.length}개</h2>
  {slots.map(t=>{
   const list=groups.filter(g=>g.trip===t.id)
   const expired=t.departure<=Date.now(),open=t.state==='open'
   const change=(state:string)=>run('taxiState',{trip:t.id,previous:t.state,state},state==='ended'?'회차를 종료했습니다.':'모집 상태를 변경했습니다.')
   return <article className="box stack" key={t.id}>
    <div className="row"><h2>{t.destination}</h2><span className={'tag '+(!open||expired?'off':'')}>{expired?'출발 시각 지남':open?'모집 중':'모집 닫힘'}</span></div>
    <p>{when(t.departure)} 출발 · {t.meeting} 집결</p>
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

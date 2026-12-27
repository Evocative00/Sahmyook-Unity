import {useState,type FormEvent} from 'react'
import {CarTaxiFront,Check,Clock3,MapPin,ShieldAlert,TrainFront,UsersRound} from 'lucide-react'
import {MailLink} from './Mail'
import {Support} from './Support'
import {Note,type Run} from './Ride'
import {showCode,type Dashboard,type MyTrip,type TaxiSettlement,type TaxiSignal} from './data'
import {TaxiBadge,Portrait} from './TaxiBadge'
import {taxiStatus} from './taxi-status'
import {phase,routeName,when} from './taxi-time'
import {ktxWindow} from './ktx-checkin'

type Props={trip:MyTrip;data:Dashboard;run:Run;now:number}
const signals:Record<TaxiSignal,string>={ready:'꼭 갈게요',walking:'가는 중이에요',here:'도착했어요',late:'조금 늦어요',looking:'못 찾겠어요',calling:'호출 맡을게요',cancel:'참여가 어려워요'}
const reasons={unsafe:'안전 문제',missing:'일행 미도착',other:'그 밖의 문제'}
const refFor=(t:MyTrip)=>({trip:t.id,stamp:t.stamp})

export function LastTrain({departure}:{departure?:number}){
 const early=departure!==undefined&&departure>=ktxWindow.start&&departure<ktxWindow.end
 return <aside className="trip-last-train">
  <strong><TrainFront size={18} aria-hidden="true"/>귀가 전 막차를 확인해 주세요</strong>
  <p>{early?'선택한 시각은 총회가 끝나기 전이에요.':'총회가 끝난 뒤 출발하면 일부 노선은 막차를 놓칠 수 있어요.'} 택시 대기 시간과 역까지 가는 시간을 감안해 목적지까지의 마지막 환승 시각을 확인하세요.</p>
 </aside>
}

function Help({trip:t,data,run}:Pick<Props,'data'|'run'>&{trip?:MyTrip}){
 return <details className="tx-help">
  <summary><ShieldAlert size={18} aria-hidden="true"/>신고·도움</summary>
  <div>
   <p>불편하면 탑승하지 말고 사람이 많은 곳으로 이동하세요. 위급하면 <a className="link danger" href="tel:112">112에 전화</a>하세요.</p>
   {t?.selfService&&<>
    <p>삼육동행에 회차와 조 번호, 사유를 남겨요. 실시간 구조 요청이나 동행 취소는 되지 않아요.</p>
    <div className="tx-options">{Object.entries(reasons).map(([reason,label])=><button key={reason} type="button" onClick={()=>{
     if(confirm(t.team+'조의 '+label+' 신고를 남길까요?'))run('taxiAlert',{...refFor(t),reason},'신고를 접수했어요. 위급하면 112에 전화하세요.')
    }}>{label}</button>)}</div>
   </>}
   <Support contact={data.config.contact} mode="link"/>
  </div>
 </details>
}

function Roster({trip:t,run,active,now}:Pick<Props,'trip'|'run'|'now'>&{active:boolean}){
 const me=t.roster?.find(p=>p.me)
 const options:TaxiSignal[]=active?(t.arrived?['here','looking']:['walking','late','looking']):[]
 if(t.leader&&active)options.push('calling')
 options.push('cancel')
 return <div className="tx-group">
  <div className="row"><h3>우리 조 {t.size}명</h3><span className="small">도착 {t.present}/{t.size}명</span></div>
  <ul className="tx-roster">
   {t.roster?.map(p=><li key={p.alias}>
    <Portrait alias={p.alias}/>
    <div><b>{p.alias}{p.me?' (나)':''}</b>{p.leader&&<span>대표</span>}
     <p>{p.signal?signals[p.signal]:p.arrived?'도착했어요':p.ready?'참여 확인':'참여 중'}</p>
    </div>
    {p.approved&&(t.pinUntil||0)>now?<span className="tag">탑승 동의</span>:p.arrived&&<span className="tag">도착</span>}
   </li>)}
  </ul>
  {t.selfService&&<>
   <h3>일행에게 알리기</h3>
   <p className="small">누르면 내 별명 아래에 표시돼요. 참여가 어렵다면 ‘동행 나가기’로 자리를 비워 주세요.</p>
   <div className="tx-options">{options.map(signal=><button type="button" key={signal} aria-pressed={me?.signal===signal} disabled={me?.signal===signal} onClick={()=>{
    if(signal==='cancel'&&!confirm('일행에게 참여가 어렵다고 알릴까요? 자리를 비우려면 동행에서 나가 주세요.'))return
    run('taxiSignal',{...refFor(t),signal},'일행에게 알렸어요.')
   }}>{signals[signal]}</button>)}</div>
  </>}
 </div>
}

function Boarding({trip:t,run,now}:Pick<Props,'trip'|'run'|'now'>){
 const [value,setValue]=useState('')
 const ref={...refFor(t),round:t.round}
 const left=Math.max(0,Math.ceil(((t.pinUntil||0)-now)/1000))
 const pin=t.leader?t.pin||'':value
 const me=t.roster?.find(p=>p.me)
 const approved=left?t.roster?.filter(p=>p.approved).length||0:0
 const agreed=left>0&&approved===t.size
 const issue=()=>{
  if(t.pin&&left&&!confirm('확인번호를 바꾸면 모두 다시 동의해야 해요. 새로 만들까요?'))return
  run('taxiPin',ref,'같은 조임을 확인한 일행에게만 직접 보여 주세요.')
 }
 const submit=(e:FormEvent)=>{
  e.preventDefault()
  if(!left||!/^\d{4}$/.test(pin))return
  run('taxiAgree',{...ref,consent:true,pin},'탑승에 동의했어요. 출발 확정 전에는 철회할 수 있어요.')
 }
 return <div className="tx-board">
  {t.selfService&&<>
   <div className="row"><h3>함께 탈 사람 확인</h3><span className="tag">탑승 동의 {approved}/{t.size}명</span></div>
   {!left?<><p>{!!t.pinUntil&&'번호가 만료돼 모두 다시 동의해야 해요. '}{t.leader?'모인 일행과 조 번호를 대조한 뒤 4자리 확인번호를 만들어 주세요.':'대표가 4자리 확인번호를 만들어 보여 줄 때까지 기다려 주세요.'}</p>
    {t.leader&&<button type="button" className="btn main" onClick={issue}>확인번호 만들기</button>}
   </>:<>
    <div className="tx-pin">
     <span>{agreed?'출발 확정까지':t.leader?'일행에게만 보여 주세요':'대표 화면의 4자리 번호'} · {Math.floor(left/60)}:{String(left%60).padStart(2,'0')} 남음</span>
     {t.leader&&!agreed&&<strong>{pin}</strong>}
    </div>
    {!me?.approved&&<form className="tx-board" onSubmit={submit}>
     {!t.leader&&<label>탑승 확인번호
      <input value={value} onChange={e=>setValue(e.target.value.replace(/\D/g,'').slice(0,4))} required inputMode="numeric" autoComplete="off" pattern="[0-9]{4}" maxLength={4} placeholder="숫자 4자리"/>
     </label>}
     <p>우리 조 {t.size}명 모두와 직접 만나 대표와 비용 부담을 정했을 때만 동의하세요.</p>
     <button className="btn main" type="submit" disabled={!left||pin.length!==4}>함께 타는 데 동의해요</button>
    </form>}
    {!agreed&&t.leader&&<button className="link" type="button" onClick={issue}>확인번호 다시 만들기</button>}
   </>}
   {left>0&&me?.approved&&<div className="row">
    <p className="success"><Check size={17}/>내 동의 완료</p>
    <button type="button" className="link" onClick={()=>run('taxiAgree',{...ref,consent:false},'탑승 동의를 철회했어요.')}>동의 철회</button>
   </div>}
   {!agreed&&<p className="small">조원이나 대표, 번호가 바뀌면 모두 다시 동의해야 해요. 5회 입력에 실패하면 대표가 새 번호를 만들어 주세요.</p>}
  </>}
  {(!t.selfService||agreed)&&(t.leader?<><p>모두 동의하면 출발을 확정하세요. 확정 후 조원과 대표를 바꿀 수 없어요.</p>
   <button type="button" className="btn main" onClick={()=>{
    if(confirm(t.team+'조 '+t.size+'명 모두 동의했고 대표와 비용 부담을 확인했나요? 확정하면 조원과 대표를 바꿀 수 없어요.'))
     run('taxiConfirm',{...ref,team:t.team,size:t.size,settlementId:t.settlementId,consent:true},'출발을 확정했어요. 대표가 카카오 T로 직접 호출하세요.')
   }}>우리 조 출발 확정</button></>:<p>대표가 출발을 확정하면 조별 정산 번호가 나와요.</p>)}
 </div>
}

export function Meeting({trip:t,data,run,now}:Props){
 if(t.confirmed)return <Note>출발이 확정됐어요. 새로고침해 조별 정산 번호를 확인하세요.</Note>
 const ref=refFor(t)
 const closed=phase(t,now)!=='모집 중'
 const status=taxiStatus(t,closed)
 const mins=Math.ceil((t.departure-now)/60000)
 const active=!t.selfService||mins<=15
 const timeLeft=mins>=60?Math.floor(mins/60)+'시간'+(mins%60?' '+mins%60+'분':''):mins+'분'
 const ready=t.roster?.find(p=>p.me)?.ready
 const all=t.size>=2&&t.present===t.size
 const canMove=!!t.waitingTeam&&(!closed||t.selfService&&t.state==='open'&&now>=t.departure&&now<t.departure+900000)
 const verified=data.mail.verified&&data.mail.school&&data.enrollment.state==='approved'
 const release=<button type="button" className="link" onClick={()=>{
  if(confirm('대표 역할을 내려놓을까요? 다른 조원이 다시 대표를 맡을 수 있어요.'))run('taxiLead',{...ref,leader:false,settlementId:t.settlementId},'대표 역할을 해제했어요.')
 }}>대표 역할 내려놓기</button>
 const leave=<button type="button" className="link danger" onClick={()=>{
  if(confirm((t.leader?'대표 역할을 해제하고 ':'')+'동행에서 나갈까요? '+(t.size===1?'마지막 한 명이 나가면 방이 사라져요.':'모집 중이면 다른 학생이 빈자리에 참여할 수 있어요.')))run('taxiLeave',ref,'동행에서 나왔어요.','taxi')
 }}>동행 나가기</button>
 if(!verified)return <section className="box stack"><h2>{routeName(t)} · {t.team}조</h2>
  <Note>출발하려면 조원 모두 학교 메일과 수윙스 재학 인증을 마쳐야 해요. 참여하지 않으면 동행에서 나가 주세요.</Note>
  <MailLink data={data}/>{t.leader&&release}{leave}<Help trip={t} data={data} run={run}/>
 </section>
 return <section className="box stack ticket taxi-meeting" tabIndex={-1}>
  <div className="row"><h2>내 택시 동행</h2><span className="tag" role="status">{mins>0?'출발 '+timeLeft+' 전':mins===0?'출발 시간':'출발 '+(-mins)+'분 경과'}</span></div>
  <TaxiBadge trip={t}/>
  {t.size===1&&t.state==='paused'?<div className="tx-next" role="status">
   <b>이 시간에는 새 일행을 받지 않아요.</b>
   <p>다른 방을 찾으려면 동행에서 나와 주세요.</p>
  </div>:!all||!t.hasLeader?<div className="tx-next" role="status">
   <b>{!active?'출발 15분 전에 이 화면을 다시 열어 주세요.':!t.arrived&&mins<=5&&mins>0?'곧 출발해요. 모일 곳에서 일행을 찾아 주세요.':status.title}</b>
   <p>{!active?(ready?'참여를 확인했어요. ':'')+'출발 5분 전까지 모여 주세요.':status.help}</p>
  </div>:null}
  {t.selfService&&!ready&&!t.arrived&&<button type="button" className={'btn '+(!active?'main':'soft')} onClick={()=>run('taxiSignal',{...ref,signal:'ready'},'참여 의사를 알렸어요.')}>참여 확인 · 꼭 갈게요</button>}
  {active&&!t.arrived&&<button type="button" className="btn main" onClick={()=>run('taxiArrive',{...ref,arrived:true},'도착을 표시했어요.')}><MapPin aria-hidden="true"/>집결지에 도착했어요</button>}
  {active&&all&&!t.hasLeader&&<>
   <p>대표 한 명이 카카오 T로 직접 호출하고 결제해요. 다 같이 비용 부담을 미리 정하세요. 대표만 ‘택시 이용 상세’ 캡처로 실제 부담액을 신청할 수 있고 지원은 보장되지 않아요.</p>
   <button className="btn main" type="button" onClick={()=>{
    if(confirm('대표로 직접 결제하고 도착 후 택시비를 신청할까요? 개인 교통비와 지원 한도를 공유해요.'))run('taxiLead',{...ref,leader:true},'우리 조의 대표 결제자가 됐어요.')
   }}>제가 대표로 결제할게요</button>
  </>}
  {active&&all&&t.hasLeader&&<Boarding key={t.round} trip={t} run={run} now={now}/>}
  <Roster trip={t} run={run} active={active} now={now}/>
  {!!t.arrived&&t.present<t.size&&t.selfService&&<div className="tx-late">
   <b>아직 도착하지 않은 일행이 있나요?</b>
   <p>출발 시각부터 5분, ‘조금 늦어요’를 보낸 일행은 10분까지 기다려 주세요. 실제로 옆에 있는 분은 먼저 도착 표시를 해 주세요.</p>
   {!!t.removable&&!!t.removalKey&&<button type="button" className="btn soft" onClick={()=>{
    if(confirm('대기 시간이 지난 미도착 '+t.removable+'명이 정말 오지 않았나요? 이 조에서 제외하면 다시 동의해야 해요.'))
     run('taxiRelease',{...ref,round:t.round,removalKey:t.removalKey,consent:true},'지금 모인 일행을 다시 확인해 주세요.')
   }}>미도착 {t.removable}명 자리 비우기</button>}
  </div>}
  {canMove&&<div className="tx-late"><p>{t.waitingTeam}조에 혼자 기다리는 학생이 있어요. {t.size>1?'옮기기 전에 일행에게 알려 주세요.':''}</p>
   <button type="button" className="link" onClick={()=>{
    if(confirm((t.leader?'대표 역할을 내려놓고 ':'')+t.team+'조를 나와 '+t.waitingTeam+'조로 옮길까요?'))run('taxiMove',{...ref,team:t.waitingTeam,consent:true},'바뀐 조 번호를 확인해 주세요.')
   }}>{t.waitingTeam}조로 옮기기</button></div>}
  {t.direction==='outbound'&&<LastTrain departure={t.departure}/>}
  <p className="small">모일 곳에서 일행을 확인한 뒤 택시를 탈 수 있는 안전한 곳으로 함께 이동하세요. 확인번호만으로 상대의 신원을 보장할 수 없어요. 연락처나 집 주소를 공유하지 말고, 불편하면 탑승하지 마세요.</p>
  <div className="row tx-actions">
   {!!t.arrived&&<button type="button" className="link" onClick={()=>run('taxiArrive',{...ref,arrived:false},'도착 표시를 취소했어요.')}>도착 표시 취소</button>}
   {t.leader&&release}{leave}
  </div>
  <Help data={data} run={run} trip={t}/>
 </section>
}

export function Settlement({data,bill,run}:{data:Dashboard;bill:TaxiSettlement;run:Run}){
 const filed=data.mine.some(r=>r.settlement===bill.id&&!['rejected','cancelled'].includes(r.state))
 const trip=(data.taxi.currents??(data.taxi.current?[data.taxi.current]:[])).find(t=>t.direction===bill.direction)
 return <section className="box stack ticket">
  <div className="row"><h2>내 택시 동행</h2><span className="tag">{trip?'출발 확정':'회차 종료'}</span></div>
  <div className="boarding">
   <div className="row"><h2><CarTaxiFront/>{routeName(bill)}</h2><b>{bill.team}조</b></div>
   <p><Clock3 size={18}/>{when(bill.departure)} 출발</p>
   <p><UsersRound size={18}/>본인 포함 {bill.size}명 · {bill.leader?'대표 결제자':'동승자'}</p>
   <div className="row team"><span>조별 정산 번호</span><strong>{showCode(bill.id)}</strong></div>
  </div>
  {bill.leader&&!data.taxi.verified&&!filed?<Note>공동 택시비를 신청하려면 조원 모두 <a href="#verify" className="link">재학 인증</a>을 마쳐야 해요. 이전에 참여한 계정으로 인증할 수 없다면 운영진에게 문의하세요.</Note>:bill.leader?<>{filed?<p className="success"><Check/>우리 조의 택시비 신청을 접수했어요.</p>:<>
   <p>대표가 카카오 T로 직접 호출하고 결제해요. 도착 후 ‘택시 이용 상세’ 캡처 한 장으로 실제 부담한 금액만 신청하세요. 회차가 종료돼도 교통비 접수 기간까지 신청할 수 있어요.</p>
   <Note>개인 교통비와 대표 택시비를 합쳐 1인 지원 한도가 적용됩니다. 지원은 보장되지 않아요.</Note>
   {data.config.accepting?<a className="btn main" href="#apply">조별 택시비 신청하기</a>:<p className="small">현재 교통비 신청이 닫혀 있습니다. 접수 일정을 확인하세요.</p>}
  </>}</>:<p>대표 한 명이 카카오 T로 직접 호출하고 결제해요. 공동 택시비는 대표만 신청하고 조원 모두의 재학 인증이 필요해요. 직접 결제한 다른 구간은 따로 신청할 수 있어요.</p>}
  <Help trip={trip} data={data} run={run}/>
 </section>
}

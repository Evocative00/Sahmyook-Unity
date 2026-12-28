'use client'
import {useState,type FormEvent} from 'react'
import {CalendarPlus,ChevronDown,MapPin,Plus,ShieldAlert,Trash2} from 'lucide-react'
import {showCode,type Dashboard,type TripSlot} from './data'
import {Field,Note,type Run} from './Ride'
import {areaGroups} from './taxi-areas'
import {directionText} from './taxi-text'
import {changeDirection,departures,ms,nextDraft,recommended,starts,stations,tenBefore,type Draft} from './taxi-schedule'
import {when,routeName,phase,useTripTime} from './taxi-time'
import {studentTime,flexible} from './taxi-rooms'
import {networkAnchor} from './taxi-stations'
import './taxi-manager.css'

type Props={data:Dashboard;run:Run}
function route(t:Pick<Draft,'direction'|'destination'>){
 return routeName({...t,destination:t.destination.trim()||'역 선택'})
}
function matches(t:Draft,u:TripSlot|Draft){
 const key=(v:string)=>v.normalize('NFKC').replace(/\s+/g,'').toLowerCase()
 const at=typeof u.departure==='number'?u.departure:ms(u.departure)
 return t.direction===u.direction&&key(t.destination)===key(u.destination)&&ms(t.departure)===at
}
function issue(t:Draft,slots:TripSlot[],others:Draft[],now:number){
 const start=t.opensAt?ms(t.opensAt):0,end=ms(t.closesAt||t.departure),depart=ms(t.departure)
 if(!t.destination.trim())return '역 이름을 입력하세요.'
 if(!Number.isFinite(start+end+depart)||start>=end||end>depart)return '모집 시작은 마감 전, 마감은 출발 시각까지로 정하세요.'
 if(end<=now)return '모집 마감이 지났어요. 시간을 변경하거나 목록에서 빼세요.'
 if(slots.some(u=>matches(t,u))||others.some(u=>matches(t,u)))return '같은 방향·역·시각의 회차가 이미 있어요.'
 if(!t.meeting.trim())return '집결 장소를 입력하세요.'
 return ''
}
function Timing({t,now}:{t:Draft;now:number}){
 const start=ms(t.opensAt),end=ms(t.closesAt||t.departure)
 return <p className="small">모집 {start>now?when(start):'공개 즉시'} ~ {Number.isFinite(end)?when(end):'마감 미정'}</p>
}
function SlotEditor({t,update}:{t:Draft;update:(change:Partial<Draft>)=>void}){
 return <div className="stack tm-editor">
  <div className="tabs dual" role="group" aria-label="이동 방향">
   {(['inbound','outbound'] as const).map(d=><button key={d} type="button" aria-pressed={d===t.direction}
    onClick={()=>{if(d!==t.direction)update(changeDirection(t,d))}}>{directionText[d]}</button>)}
  </div>
  <div className="pair">
   <Field label={t.direction==='inbound'?'출발역 (공개)':'도착역 (공개)'}>
    <input required maxLength={40} value={t.destination} list="tm-stations" placeholder="예시 태릉입구역"
     onChange={e=>{
      const destination=e.target.value
      const previous=stations.find(s=>s[0]===t.destination)?.[1]
      const region=stations.find(s=>s[0]===destination)?.[1]??(t.region===previous?'':t.region)
      update({destination,region,...(t.direction==='inbound'?{meeting:''}:{})})
     }}/>
   </Field>
   <Field label="역이 있는 지역 (선택)">
    <input maxLength={20} placeholder="선택하거나 직접 입력" value={t.region} list="tm-regions" onChange={e=>update({region:e.target.value})}/>
   </Field>
  </div>
  <Field label="출발 일시 (한국 시간)">
   <input required type="datetime-local" value={t.departure} onChange={e=>{
    const departure=e.target.value
    update({departure,...(t.closesAt===tenBefore(t.departure)?{closesAt:tenBefore(departure)}:{})})
   }}/>
  </Field>
  <div className="pair">
   <Field label="모집 시작 (선택)"><input type="datetime-local" value={t.opensAt} onChange={e=>update({opensAt:e.target.value})}/></Field>
   <Field label="모집 마감 (선택)"><input type="datetime-local" value={t.closesAt} onChange={e=>update({closesAt:e.target.value})}/></Field>
  </div>
  <p className="small">시간을 비우면 모집을 연 순간부터 출발 직전까지 참여할 수 있어요.</p>
 </div>
}

function CreateTrips({data,run}:Props){
 const {date,contact}=data.config
 const {slots}=data.taxi,now=data.serverNow
 const [rows,setRows]=useState<Draft[]>(()=>[nextDraft(date,now)])
 const [edit,setEdit]=useState(0)
 const [review,setReview]=useState(false)
 const [message,setMessage]=useState('')
 const [checked,setChecked]=useState(false)
 const errors=rows.map((r,i)=>issue(r,slots,rows.slice(0,i),now))
 const invalid=errors.findIndex(Boolean)
 const campusCount=rows.filter(r=>r.direction==='outbound').length
 const preset=recommended(date)
 function revise(){
  setChecked(false);setReview(false);setMessage('')
 }
 function update(i:number,change:Partial<Draft>){
  revise()
  setRows(prev=>prev.map((r,k)=>i===k?{...r,...change}:r))
 }
 function loadPreset(){
  const next=preset.filter(t=>ms(t.closesAt)>now&&!slots.some(s=>matches(t,s)))
  if(!next.length){setMessage('추천 회차가 모두 등록됐거나 모집 마감이 지났어요. 다른 시간으로 직접 추가하세요.');return}
  if((rows.length>1||rows.some(r=>r.destination||r.meeting))&&!confirm('작성 중인 회차를 추천 시간표로 바꿀까요? 저장된 회차는 유지됩니다.'))return
  revise();setRows(next);setEdit(-1)
  setMessage('추천 회차 '+next.length+'개를 불러왔어요.'+(next.length<preset.length?' 이미 등록했거나 마감이 지난 회차는 제외했어요.':''))
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(!date||!contact||!rows.length)return
  if(invalid!==-1){
   setMessage((invalid+1)+'번 회차 · '+errors[invalid]);setEdit(invalid);setChecked(false);setReview(false)
   document.getElementById('tm-row-'+invalid)?.scrollIntoView({block:'center'})
   return
  }
  if(!review){
   revise();setReview(true);setEdit(-1)
   document.getElementById('tm-new')?.scrollIntoView({block:'start'})
   return
  }
  if(!checked)return
  const trips=rows.map(t=>({...t,meeting:t.meeting.trim(),destination:t.destination.trim(),region:t.region.trim()}))
  if(await run('taxiBatch',{trips,checked:true},'회차 '+trips.length+'개를 비공개로 만들었어요. 회차별로 모집을 열어 주세요.')){
   revise();setRows([nextDraft(date,now)]);setEdit(0)
   requestAnimationFrame(()=>document.getElementById('tm-list')?.scrollIntoView({block:'start'}))
  }
 }
 return <form id="tm-new" className="box stack tm-form" onSubmit={submit}>
  <div className="row"><h2>{review?'등록 전 확인':'택시 동행 회차 만들기'}</h2><span className="tag off">비공개 등록</span></div>
  {!date||!contact?<Note>행사 설정에서 날짜와 공개 문의처를 먼저 저장하세요.</Note>:null}
  {!review&&<>
   <button className="tm-preset" type="button" onClick={loadPreset} disabled={!date}>
    <CalendarPlus aria-hidden="true"/><span><b>추천 {preset.length}회 불러오기</b><small>학교행 {starts.inbound} 모집 · {departures.inbound.join(' / ')} 출발<br/>귀가행 {starts.outbound} 모집 · {departures.outbound.join(' / ')} 출발</small></span>
   </button>
   <p className="small">모집 중인 회차에서 재학생이 직접 방을 만들거나 골라 참여해요. 시간은 한국 기준이에요. 집결지는 밝은 공공장소로 정하세요. 참여자에게만 보여요. 심야에는 막차와 환승 시간을 확인하세요.</p>
  </>}
  <datalist id="tm-stations">{stations.map(([s])=><option value={s} key={s}/>)}</datalist>
  <datalist id="tm-regions">{areaGroups.flatMap(d=>d.areas.map(a=><option value={a} label={d.name+' · '+a} key={a}/>))}</datalist>
  {message&&<p role="status" className="small">{message}</p>}
  <div className="row tm-summary"><strong>학교행 {rows.length-campusCount}회 · 귀가행 {campusCount}회</strong><span className="muted">{rows.length} / 20</span></div>
  <div className="tm-drafts">
   {rows.map((t,i)=>{
    const active=edit===i,school=t.direction==='inbound'
    const depart=ms(t.departure)
    return <section key={i} id={'tm-row-'+i} className="tm-row">
     <div className="row">
      <div><b>{i+1}. {route(t)}</b><p>{Number.isFinite(depart)?when(depart)+' 출발':'출발 시각 미정'}{t.region?' · '+t.region:''}</p></div>
      {!review&&<div className="tm-actions">
       <button type="button" className="link" aria-expanded={active} aria-label={i+1+'번 회차 '+(active?'접기':'수정')} onClick={()=>setEdit(active?-1:i)}>{active?'접기':'수정'}<ChevronDown aria-hidden="true" size={16}/></button>
       {rows.length>1&&<button type="button" className="link danger" aria-label={i+1+'번 회차 제외'} onClick={()=>{revise();setRows(rows.filter((_,k)=>k!==i));setEdit(-1)}}><Trash2 size={18} aria-hidden="true"/></button>}
      </div>}
     </div>
     {!active&&<Timing t={t} now={now}/>}
     {review?<p className="tm-place"><MapPin size={16} aria-hidden="true"/>{t.meeting}</p>:<>
      {active&&<SlotEditor t={t} update={change=>update(i,change)}/>}
      <Field label={(school?(t.destination||'역'):'학교')+' 집결 장소'}>
       <input required maxLength={70} placeholder={school?'출구 번호와 주변 표지 등':'건물 이름과 출입구 등'} value={t.meeting} onChange={e=>update(i,{meeting:e.target.value})}/>
      </Field>
      {!school&&t.meeting.trim()&&campusCount>1&&rows.some(r=>r.direction==='outbound'&&!r.meeting.trim())&&
       <button type="button" className="link" onClick={()=>setRows(rows.map(r=>r.direction==='outbound'&&!r.meeting.trim()?{...r,meeting:t.meeting}:r))}>비어 있는 귀가행 집결지에 함께 적용</button>}
     </>}
     {errors[i]&&(review||t.meeting||t.destination&&errors[i]!=='집결 장소를 입력하세요.')&&<p className="small tm-error">{errors[i]}</p>}
    </section>
   })}
  </div>
  {review?<><Note>저장 후에도 학생에게 보이지 않아요. 아래 목록에서 회차별로 ‘모집 열기’를 눌러야 예약한 시간에 접수가 시작돼요.</Note>
   <label className="agree"><input type="checkbox" required checked={checked} onChange={e=>setChecked(e.target.checked)}/>일정과 집결지, 안전 안내 및 운영 기준을 확인했습니다. 차량 호출과 결제는 학생이 직접 합니다.</label>
   <div className="pair"><button className="btn soft" type="button" onClick={revise}>수정하기</button>
    <button className="btn main" disabled={!checked||invalid!==-1||!date||!contact}>{rows.length}개 비공개로 만들기</button></div></>:<>
   {rows.length<20&&<button type="button" className="btn soft" onClick={()=>{revise();setRows([...rows,nextDraft(date,now)]);setEdit(rows.length)}}><Plus aria-hidden="true"/>한 회차 추가</button>}
   <button className="btn main" disabled={!date||!contact}>{rows.length}개 회차 미리보기</button>
  </>}
 </form>
}
function ManageTrip({data,run,t}:{t:TripSlot}&Props){
 const {date,contact}=data.config
 const now=data.serverNow,list=data.taxi.groups.filter(g=>g.trip===t.id)
 const cutoff=t.closesAt||t.departure,expired=cutoff<=now,open=t.state==='open',future=t.opensAt&&t.opensAt>now
 const custom=studentTime(t)
 const network=!custom&&flexible(t)&&t.destination===networkAnchor
 const parent=custom?data.taxi.slots.find(s=>s.id===t.id.slice(0,12)):undefined
 const suspended=custom&&parent?.state!=='open'
 const status=t.departure<=now?'출발 시각 지남':suspended?'기준 회차 닫힘':custom&&open&&!list.length?'참여자 없음 · 미노출':phase(t,now)
 function change(state:'open'|'paused'|'ended'){
  if(state==='ended'&&!confirm('이 회차를 종료할까요? 출발 미확정 '+list.filter(g=>!g.confirmed).length+'개 조가 해제돼요. 출발 확정 기록은 유지됩니다.'))return
  const scope=network?'\n별도 회차가 없는 수도권 전철역의 같은 방향 모집도 함께 열립니다.':''
  if(state==='open'&&!confirm(route(t)+' · '+when(t.departure)+' 출발\n집결 장소 '+t.meeting+scope+'\n\n동행 운영에 적용되는 법령과 안전 기준, 집결지 및 문의 대응 준비를 확인하셨나요? 공개 즉시 학생에게 보이고 '+(future?when(t.opensAt!)+'부터':'바로')+' 참여할 수 있어요.'))return
  run('taxiState',{trip:t.id,previous:t.state,state,checked:state==='open'},state==='ended'?'회차를 종료했어요.':'모집 상태를 변경했어요.')
 }
 return <article className="box stack">
  <div className="row"><h3>{route(t)}</h3><span className={'tag '+(!open||expired?'off':future?'pending':'')}>{status}</span></div>
  <div><b>{when(t.departure)} 출발{custom?' · 학생 지정':''}</b><p>{t.region?t.region+' · ':''}{t.meeting} 집결</p>
   {custom&&<p className="small">{parent?'기준 회차 '+parent.destination+' '+when(parent.departure):'기준 회차 종료'} · 참여 중인 방은 별도로 종료하세요.</p>}
   {!custom&&t.id.startsWith('R')&&<p className="small"><b>상시 모집</b> · 매일 23시 45분부터 다음 날 출발을 받아요. 다음 회차가 이미 등록돼 있으면 해당 회차도 확인하세요.</p>}
   {network&&<p className="small"><b>수도권 전철역 모집 기준</b> · 같은 방향에서 별도 회차가 없는 역도 이 회차의 모집 시간과 상태를 따릅니다.</p>}
   {!custom&&flexible(t)&&<p className="small">이 회차를 닫으면 연결된 학생 지정 시간에도 새 참여가 중단돼요. 기존 모임은 유지돼요. 회차 종료 시 참여자가 없는 학생 지정 시간도 함께 종료해요.</p>}
   <p className="small">모집 {t.opensAt?when(t.opensAt):'공개 즉시'} ~ {when(cutoff)}</p></div>
  {list.length?list.map(g=><div className="row team-line" key={g.team}>
   <div><b>{!t.selfService&&t.sign?t.sign+' · ':''}{g.team}조</b><p className="small">{g.size===1?'1명 대기':'일행 '+g.size+'명'} · 도착 {g.present}명</p></div>
   {g.confirmed?<span className="tag">출발 확정 · {showCode(g.settlementId!)}</span>:<>
    <span className={'tag '+(g.hasLeader?'':'pending')}>{g.hasLeader?'대표 선정 완료':'대표 미정'}</span>
    {t.selfService===false&&g.settlementId&&g.size>=2&&g.present===g.size&&<button className="btn main" type="button" onClick={()=>{
     if(confirm(g.team+'조 '+g.size+'명 모두의 탑승 동의와 대표 결제자를 확인하셨나요? 출발 확정 후에는 일행을 바꿀 수 없어요.'))
      run('taxiConfirm',{trip:t.id,team:g.team,size:g.size,settlementId:g.settlementId,consent:true},'출발을 확정했습니다.')
    }}>{g.team}조 출발 확정</button>}
   </>}
  </div>):<p className="small">참여한 학생이 없어요.</p>}
  <div className="pair">{!expired&&<button type="button" disabled={!open&&(!date||!contact||suspended)} className={'btn '+(open?'soft':'main')} onClick={()=>change(open?'paused':'open')}>{open?'모집 닫기':'모집 열기'}</button>}
   <button type="button" className="btn soft danger" onClick={()=>change('ended')}>회차 종료</button></div>
 </article>
}

const reasons={unsafe:'안전 문제',missing:'일행을 찾지 못함',other:'기타 도움 요청'}
export function TaxiManager({data,run}:Props){
 const {slots,alerts=[]}=data.taxi
 const now=useTripTime(data)
 const live={...data,serverNow:now}
 const active=slots.filter(t=>!studentTime(t)&&t.state==='open'&&(t.closesAt??t.departure)>now)
 function pause(){
  if(confirm('학교행과 귀가행의 현재 모집과 예약된 모집을 모두 닫을까요? 자동 연장도 중단됩니다. 기존 방과 참여자는 유지돼요.'))
   run('taxiPauseRecruitment',{checked:true},'새 모집과 자동 연장을 중단했어요. 기존 동행은 유지됩니다.')
 }
 return <div className="stack tm-manager">
  {alerts.length>0&&<section className="box stack tm-alerts">
   <h2><ShieldAlert aria-hidden="true"/>확인할 신고 {alerts.length}건</h2>
   <p>위험이 임박한 경우 112에 신고하세요. ‘확인 처리’를 누르면 목록에서 사라지며 학생에게 별도 답변을 보내지 않습니다.</p>
   {alerts.map(a=><div className="row team-line" key={a.id}>
    <div><strong>{route(a)} · {a.team}조</strong><p>{reasons[a.reason]} · {when(a.at)} 접수</p><p className="small">{when(a.departure)} 출발 회차</p></div>
    <button type="button" className="btn soft" onClick={()=>run('taxiAlertRead',{id:a.id},'신고를 확인 처리했어요.')}>확인 처리</button>
   </div>)}
  </section>}
  {active.length>0&&<section className="box stack">
   <h2>택시 동행 모집 중단</h2>
   <p className="small">학교행과 귀가행의 새 방 만들기와 참여를 모두 멈춰요. 예약된 모집과 자동 연장도 중단하고, 이미 모인 일행은 그대로 유지해요.</p>
   <button type="button" className="btn soft" onClick={pause}>모집 전체 닫기</button>
  </section>}
  {slots.length>0&&<button type="button" className="link" onClick={()=>document.getElementById('tm-list')?.scrollIntoView({block:'start'})}>등록한 회차 {slots.length}개 바로 보기 ↓</button>}
  <CreateTrips key={data.config.date} data={live} run={run}/>
  <h2 id="tm-list">등록한 회차 {slots.length}개</h2>
  {slots.map(t=><ManageTrip key={t.id} data={live} run={run} t={t}/>)}
 </div>
}

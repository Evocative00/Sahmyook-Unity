'use client'

import {useLayoutEffect,useRef,useState,type FormEvent} from 'react'
import {ArrowLeft,ArrowRight,TrainFront,Check,ChevronRight,Info,Plus,ShieldCheck,X} from 'lucide-react'
import type {OpenProps} from './Application'
import {ApplicationLeave} from './ApplicationLeave'
import {ClaimConsent,FareInput,railWarning,sendClaim} from './ClaimFields'
import {BusScan} from './BusScan'
import {GuidedReceipt} from './GuidedReceipt'
import {KtxCheckin,KtxEntry} from './KtxCheckin'
import {Scan,useReceiptScan} from './Scan'
import {fareBasis,fareHistory,formatFare,parseFare} from './application-flow'
import {changeDirection,directionNames,draftAmounts,guidedTotals,legNames,type Leg} from './guided-flow'
import {won} from './data'
import {ktxEvent} from './ktx'
import {ktxPhotoMode} from './ktx-checkin'
import type {Direction} from './kakao-rules'
import {receiptLimit,type ReceiptPic} from './receipt-files'
import './guided-application.css'

type Props=OpenProps&{lock:(v:boolean)=>void;mark:(v:boolean)=>void;onOrdinary:()=>void}
type Mode=Leg['mode']
const directions:Direction[]=['inbound','outbound']

function Home({p,ktxEnabled,start,openMission}:{p:Props;ktxEnabled:boolean;start:(mode:Mode)=>void;openMission:()=>void}){
 const {data:d,access,refresh,onOrdinary}=p
 const c=d.config
 const paused=c.date===ktxEvent&&!ktxEnabled
 const day=c.date?new Date(c.date+'T00:00:00+09:00').toLocaleDateString('ko-KR',{month:'long',day:'numeric',weekday:'short',timeZone:'Asia/Seoul'}):'추후 공지'
 return <>
  <div className="ga-row"><h1>교통비 신청</h1><span className="ga-ok"><ShieldCheck size={16} aria-hidden="true"/>재학 인증 완료</span></div>
  <p className="ga-intro">{c.name} · {day}</p>
  <div className="ga-overview">
   <div className="ga-cap">남은 신청 한도<strong>{won(access.left)}</strong></div>
   {ktxEnabled&&<KtxEntry data={d} onOpen={openMission}/>}
  </div>
  <section className="ga-pick">
   <h2>어떤 교통수단을 이용했나요?</h2>
   {ktxEnabled&&<button type="button" className="ga-choice" onClick={()=>start('ktx')}>
    <span className="ga-art"><img src="/apply-train.svg" alt=""/></span>
    <span><b>KTX</b><small>코레일 운임 영수증</small></span><ChevronRight size={20} aria-hidden="true"/>
   </button>}
   {paused&&<p className="ga-hint">총회 현장 인증이 중지되어 지금은 택시비만 신청할 수 있어요.</p>}
   <button type="button" className="ga-choice ga-car" onClick={()=>start('kakao')}>
    <span className="ga-art"><img src="/apply-taxi.svg" alt=""/></span>
    <span><b>카카오 T 택시</b><small>{ktxEnabled?'이용 상세 캡처 · 현장 인증 면제':'‘택시 이용 상세’ 화면 캡처'}</small></span><ChevronRight size={20} aria-hidden="true"/>
   </button>
   {!paused&&<button type="button" className="ga-choice" onClick={()=>start('transit')}>
    <span className="ga-art ga-metro"><img src="/apply-metro.svg" alt=""/></span>
    <span><b>시내버스·지하철</b><small>교통카드 이용 내역 캡처</small></span><ChevronRight size={20} aria-hidden="true"/>
   </button>}
   {ktxEnabled&&<button type="button" className="ga-choice" onClick={()=>start('coach')}>
    <span className="ga-art ga-coach"><img src="/apply-coach.svg" alt=""/></span>
    <span><b>시외·고속버스</b><small>승차권 영수증</small></span><ChevronRight size={20} aria-hidden="true"/>
   </button>}
   {!paused&&<button type="button" className="ga-bus" onClick={onOrdinary}><TrainFront size={19} aria-hidden="true"/><span>기타 철도 등</span><ChevronRight size={18} aria-hidden="true"/></button>}
  </section>
  <p className="ga-info"><Info size={17} aria-hidden="true"/>같은 방향의 영수증은 한 번에 함께 올려 주세요.</p>
  <div className="ga-foot"><a href="#guide">교통비 신청 기준 보기</a>{refresh}</div>
 </>
}

function legDetail(item:Leg,review:boolean){
 const t=item.photo?.ktx
 if(t)return t.date.slice(5).replace('-','월 ')+'일 '+t.time+' · '+t.station+'역 '+(t.direction==='inbound'?'도착':'출발')
 if(item.mode==='coach')return (item.departure?.date.slice(5).replace('-','월 ')||'')+'일 '+item.departure?.time+' 출발'+(review?' · 운영진 확인':'')
 if(item.mode==='transit')return item.returnFare!==undefined?'오는 길 '+won(parseFare(item.fare)||0)+' · 귀갓길 '+won(parseFare(item.returnFare)||0):review?'교통카드 내역 검토 요청':'교통카드 내역 판독 완료'
 if(item.mode==='kakao')return review?'운영진 검토 요청':'카카오 T 이용 내역 판독 완료'
 return '영수증 첨부 완료'
}

export function GuidedApplication(p:Props){
 const {data:d,access:{canInbound,canOutbound,left,used},draft,save,mark,lock,guard,run}=p
 const c=d.config,ktxEnabled=c.date===ktxEvent&&c.ktxMode===ktxPhotoMode
 const paused=c.date===ktxEvent&&!ktxEnabled
 const basis=fareBasis(c),saved=draft?.basis===basis?draft:undefined
 const [legs,setLegs]=useState<Leg[]>([])
 const [index,setIndex]=useState(0)
 const [review,setReview]=useState(false)
 const [mission,setMission]=useState(false)
 const [processing,setBusy]=useState(false)
 const [attempt,setAttempt]=useState(false)
 const [agreed,setAgreed]=useState(false)
 const previousLeg=useRef<Leg|null>(null)
 const [restored,setRestored]=useState(false)
 const [history]=useState(()=>[fareHistory(),fareHistory(),fareHistory(),fareHistory()])
 const dialog=useRef<HTMLDialogElement>(null)
 const editor=useRef<HTMLDivElement>(null)
 const item=legs[index]
 const both=item?.mode==='transit'&&item.returnFare!==undefined
 const roundTrip=item?.mode==='transit'&&canInbound&&canOutbound
 const long=item?.mode==='ktx'||item?.mode==='coach'
 const nonTaxi=item&&item.mode!=='kakao'
 const current=guidedTotals(legs,left)
 const {photos,inbound,outbound,amount,total}=current
 const report=useReceiptScan(photos,inbound,outbound,c.date,ktxEnabled)
 const railNotice=railWarning(d,ktxEnabled,report)
 const problem=current.problem||report.problem
 const hasReceipt=!!photos.length||processing
 const hasAmount=legs.some(l=>!!l.fare||!!l.returnFare)
 const canAdd=legs.length<receiptLimit(false)
 const allowed=(dir:Direction)=>dir==='inbound'?canInbound:canOutbound
 const firstDirection=canInbound&&canOutbound?null:canInbound?'inbound':'outbound'
 const page=mission?'mission':review?'review':item?'edit'+index:'home'

 useLayoutEffect(()=>{
  window.scrollTo({top:0,behavior:'instant'})
  setAttempt(false);setAgreed(false)
  editor.current?.querySelector<HTMLElement>('h1')?.focus({preventScroll:true})
 },[page])
 useLayoutEffect(()=>{setAgreed(false)},[c.rev,used])

 function update(next:Leg[],discard=false){
  setLegs(next);mark(next.some(l=>!!l.photo))
  save({...saved,basis,guided:draftAmounts(next,discard?[]:saved?.guided)})
 }
 function edit(next:Leg){
  update(legs.map((leg,i)=>index===i?next:leg))
 }
 function start(mode:Mode){
  dialog.current?.close();previousLeg.current=null
  if(!canAdd||paused&&mode!=='kakao'||(mode==='ktx'||mode==='coach')&&!ktxEnabled)return
  const prev=saved?.guided?.[legs.length]
  const restore=prev&&prev.mode===mode&&prev.direction&&allowed(prev.direction)&&(prev.returnFare===undefined||canOutbound)&&(prev.fare||prev.returnFare)?prev:undefined
  const direction=legs.some(l=>l.mode===mode)&&(mode==='ktx'||mode==='coach')?(legs[0].direction==='inbound'?'outbound':'inbound'):firstDirection
  const initial=restore&&(!direction||restore.direction===direction)?restore:undefined
  setRestored(!!initial)
  setLegs([...legs,initial||{mode,direction,fare:''}])
  setIndex(legs.length);setReview(false)
 }
 function remove(){
  const next=legs.filter((_,i)=>i!==index)
  previousLeg.current=null
  update(next,true);setIndex(0);setRestored(false);setReview(!!next.length)
 }
 function back(){
  if(review){previousLeg.current=item;setReview(false);return}
  if(previousLeg.current){
   if(item!==previousLeg.current&&!window.confirm('이번 수정 내용을 취소하고 신청 내역으로 돌아갈까요?'))return
   edit(previousLeg.current);previousLeg.current=null;setReview(true);return
  }
  if((item.photo||item.fare||item.returnFare)&&!window.confirm(legs.length>1?'작성 중인 이 영수증과 금액을 빼고 돌아갈까요?':'교통수단을 다시 선택하면 작성 중인 영수증과 금액이 사라져요. 돌아갈까요?'))return
  remove()
 }
 function updatePhotos(next:ReceiptPic[]){
  if(next.length<photos.length){
   if(legs.length>1){remove();return}
   edit({...item,photo:undefined,departure:undefined,fare:'',returnFare:both?'':undefined});setRestored(false);return
  }
  const photo=next[index]
  const replaced=!!item.photo&&photo.src!==item.photo.src
  edit({...item,photo,...(replaced?{departure:undefined,fare:'',returnFare:both?'':undefined}:{})})
  if(replaced)setRestored(false)
 }
 function changeFare(fare:string){edit({...item,fare});setRestored(false)}
 function validate(){
  if(processing||report.busy)return false
  setAttempt(true)
  if(!problem&&amount>0)return true
  const el=editor.current?.querySelector<HTMLElement>('.gr-fields :invalid,.bus-depart :invalid')||
   editor.current?.querySelector<HTMLElement>('.ga-amount input[aria-invalid="true"],.ga-amount input:placeholder-shown')||
   editor.current?.querySelector<HTMLElement>('.ga-amount input')
  el?.focus({preventScroll:true});el?.scrollIntoView({block:'center'})
  return false
 }
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(!review||!validate())return
  if(!agreed||!new FormData(e.currentTarget).has('consent'))return
  sendClaim({d,run,inbound,outbound,report,photos:photos.map(pic=>pic.src),used,railNotice,claimMail:p.claimMail,form:e.currentTarget})
 }
 const openMission=()=>{if(!processing)setMission(true)}
 const addButton=canAdd&&<button className="ga-add" type="button" aria-haspopup="dialog" disabled={processing||report.busy}
  onClick={()=>{if(validate())dialog.current?.showModal()}}><Plus size={17} aria-hidden="true"/>영수증 한 장 더 추가</button>
 const heading=(title:string)=><div className="ga-step">
  <button type="button" aria-label="뒤로" disabled={processing} onClick={back}><ArrowLeft size={23} aria-hidden="true"/></button>
  <h1 tabIndex={-1}>{title}</h1><span>{review?2:1} / 2</span>
 </div>
 const notice=(attempt||review)&&problem&&!report.wrongMode&&<p role="alert" className="error ga-error">{problem}</p>

 return <>
  {(hasAmount||hasReceipt)&&<ApplicationLeave guard={guard} hasReceipt={hasReceipt} hasAmount={hasAmount}/>}
  {mission?<KtxCheckin data={d} run={run} onBack={()=>setMission(false)}/>:<div className="box guided-apply" ref={editor}>
   {!item?<Home p={p} ktxEnabled={ktxEnabled} start={start} openMission={openMission}/>:review?
    <form className="ga-review" onSubmit={submit} noValidate>
     {heading('신청 내역 확인')}
     <h2>이 금액으로 신청할까요?</h2>
     {legs.map((leg,i)=><div className="ga-summary" key={i}>
      <div className="ga-row"><b>{legNames[leg.mode]} · {leg.returnFare!==undefined?'왕복':directionNames[leg.direction!]}</b><b>{won((parseFare(leg.fare)||0)+(parseFare(leg.returnFare||'')||0))}</b></div>
      <div className="ga-row"><p>{legDetail(leg,!!report.issues[i]?.length)}</p>
       <button type="button" onClick={()=>{previousLeg.current=leg;setIndex(i);setReview(false);setRestored(false)}}>수정</button>
      </div>
     </div>)}
     {addButton}
     <div className="ga-cap"><span>신청 금액{total>left&&<small>합계 {won(total)} 중 한도 적용</small>}</span><strong>{won(amount)}</strong></div>
     <p className="ga-hint">{amount===left?'한도를 모두 사용해 다른 방향은 추가로 신청할 수 없어요.':'신청 후 남는 한도는 '+won(left-amount)+'이에요.'}</p>
     <p className="ga-hint">방향별로 한 번만 신청할 수 있어요.{canAdd&&' 같은 방향의 영수증은 지금 함께 올려 주세요.'}</p>
     {report.needsCheckin&&ktxEnabled&&<>
      <KtxEntry data={d} inline onOpen={openMission}/>
      {!d.ktxCheckinAt&&!railNotice&&<p className="ga-hint">{report.taxi?
       '다른 교통수단과 함께 신청하면 현장 사진이 승인될 때까지 택시비도 함께 보류돼요.':
       d.ktxMission?.state==='pending'?'현장 사진과 영수증이 승인되면 후원 대기로 넘어가요.':
       '먼저 신청해도 돼요. 후원 연결을 받으려면 총회 현장에서 사진 인증을 마쳐 주세요.'}</p>}
     </>}
     {railNotice&&<p role="alert" className="error">{railNotice} 이 상태로 신청하면 후원 연결이 보류돼요.</p>}
     {report.manual&&<p className="ga-warn">제출 후 운영진이 이용 내역을 직접 확인해요.</p>}
     {(report.busy||report.wrongMode)&&<Scan report={report}/>}
     {notice}
     <div key={c.rev+'-'+used} onChange={e=>{if(e.target instanceof HTMLInputElement&&e.target.name==='consent')setAgreed(e.target.checked)}}>
      <ClaimConsent taxi={report.taxi} bus={report.hasBus}/>
     </div>
     {p.claimMail.field}
     <button type="submit" className="btn main ga-submit" disabled={!agreed||processing||report.busy||!!problem}>
      {report.busy?'영수증 확인 중…':won(amount)+(report.manual?' 검토 요청하기':' 신청하기')}
     </button>
    </form>:
    <>
     {heading(item.mode==='ktx'?'KTX 교통비 신청':item.mode==='kakao'?'카카오 T 택시비 신청':legNames[item.mode]+' 신청')}
     <div className="ga-label">이동 방향{legs.length>1&&<small>영수증 {index+1} / 2</small>}</div>
     <div role="group" aria-label="이동 방향" className={roundTrip?"ga-switch ga-three":"ga-switch"}>
      {directions.map(dir=><button key={dir} type="button" aria-pressed={!both&&dir===item.direction}
       disabled={processing||!allowed(dir)||long&&legs.some((l,i)=>i!==index&&l.mode===item.mode&&l.direction===dir)}
       onClick={()=>{if(both||item.direction!==dir){edit(changeDirection(item,dir));setAttempt(false)}}}>
       {!both&&item.direction===dir&&<Check size={17} aria-hidden="true"/>}{directionNames[dir]}
      </button>)}
      {roundTrip&&<button type="button" aria-pressed={both} disabled={processing}
       onClick={()=>{if(!both){edit({...item,direction:'inbound',fare:item.direction==='outbound'?'':item.fare,returnFare:item.direction==='outbound'?item.fare:''});setAttempt(false)}}}>
       {both&&<Check size={17} aria-hidden="true"/>}왕복 한 장
      </button>}
     </div>
     {firstDirection&&<p className="ga-hint">{canInbound?'귀갓길':'오는 길'}은 이미 신청했어요.</p>}
     {both&&<p className="ga-hint">한 장에 양쪽 내역이 있을 때만 선택하세요. 사진이 다르면 한 장씩 추가해 주세요.</p>}
     {nonTaxi&&paused&&!item.photo&&<p className="error">총회 현장 인증이 중지되어 지금은 택시비만 신청할 수 있어요.</p>}
     <GuidedReceipt mode={item.mode} direction={item.direction} photos={photos} index={index} onChange={updatePhotos}
      busy={processing} onBusy={v=>{setBusy(v);lock(v)}} eventDate={c.date} ktxEnabled={ktxEnabled} report={report}
      amount={parseFare(item.fare)||0} apply={n=>changeFare(formatFare(String(n)))}/>
     {item.photo&&item.direction&&<>
      {report.buses[index]&&(report.busy||report.wrongMode?<Scan report={report}/>:
       <BusScan review={report.buses[index]} rows={report.readings[index]?.rows} eventDate={c.date} item={item} edit={leg=>{edit(leg);setRestored(false)}}/>)}
      {both?<div className="ga-round">
       {directions.map(dir=><label className="ga-price" key={dir}>
        <span className="ga-label">{directionNames[dir]} 금액</span>
        <span className="ga-amount"><FareInput name={dir} label={directionNames[dir]+' 금액'} changes={history[dir==='inbound'?index:index+2]}
         before={dir==='inbound'?item.fare:item.returnFare||''} update={value=>{if(dir==='inbound')changeFare(value);else{edit({...item,returnFare:value});setRestored(false)}}}/>원</span>
       </label>)}
      </div>:<label className="ga-price">
       <span className="ga-label">내가 낸 금액<small>{directionNames[item.direction]} · {legNames[item.mode]}</small></span>
       <span className="ga-amount"><FareInput key={index} name={item.direction} label="내가 낸 금액" changes={history[index]}
        before={item.fare} update={changeFare}/>원</span>
      </label>}
      {restored&&<p className="ga-hint">이 탭에서 작성하던 금액이에요. 영수증과 맞는지 확인해 주세요.</p>}
     </>}
     {notice}
     {nonTaxi&&ktxEnabled&&<KtxEntry data={d} inline onOpen={openMission}/>}
     {item.photo&&<>
      <button type="button" className="btn main ga-submit" disabled={processing||report.busy||report.wrongMode}
       onClick={()=>{if(validate())setReview(true)}}>
       {report.busy?'영수증 확인 중…':<>신청 내역 확인<ArrowRight size={19} aria-hidden="true"/></>}
      </button>
      {addButton}
     </>}
     {!canAdd&&<button type="button" className="ga-add" disabled={processing} onClick={remove}>이 영수증 빼기</button>}
    </>}
   <dialog className="ga-dialog" ref={dialog} aria-labelledby="ga-more-title">
    <div className="ga-row"><h2 id="ga-more-title">두 번째 영수증 선택</h2>
     <button type="button" aria-label="닫기" onClick={()=>dialog.current?.close()}><X size={22} aria-hidden="true"/></button></div>
    <p>같은 방향의 다른 교통수단이나 반대 방향의 영수증을 추가할 수 있어요.</p>
    {ktxEnabled&&(item?.mode!=='ktx'||canInbound&&canOutbound)&&<button type="button" className="btn soft" onClick={()=>start('ktx')}>KTX</button>}
    <button type="button" className="btn soft" onClick={()=>start('kakao')}>카카오 T 택시</button>
    {!paused&&<button type="button" className="btn soft" onClick={()=>start('transit')}>시내버스·지하철</button>}
    {ktxEnabled&&(item?.mode!=='coach'||canInbound&&canOutbound)&&<button type="button" className="btn soft" onClick={()=>start('coach')}>시외·고속버스</button>}
    {!paused&&<button type="button" className="btn soft" onClick={()=>start('other')}>기타 철도 등</button>}
   </dialog>
  </div>}
 </>
}

'use client'

import {useEffect,useId,useRef,useState,type ChangeEvent} from 'react'
import {Camera,Check,ChevronDown,FileCheck2,ImagePlus,Info,Trash2,X} from 'lucide-react'
import type {Direction} from './kakao-rules'
import type {GuidedFare} from './application-flow'
import {ktxDates,ktxStationNames,ktxStations} from './ktx'
import {photo} from './Ride'
import {ReceiptGuide,TaxiSample} from './ReceiptGuide'
import {BusExample,BusGuide} from './BusGuide'
import {maskSteps} from './receipt-guide'
import {maxPhotoMB,readReceipts,receiptLimit,receiptTypeNames,receiptTypes,type KtxDraft,type ReceiptPic} from './receipt-files'
import {Scan,TaxiResult,type useReceiptScan} from './Scan'
import './guided-receipt.css'

type Props={
 mode:GuidedFare['mode']
 direction:Direction|null
 photos:ReceiptPic[]
 index:number
 onChange:(next:ReceiptPic[])=>void
 busy:boolean
 onBusy:(value:boolean)=>void
 eventDate:string
 ktxEnabled:boolean
 lateParking?:boolean
 report:ReturnType<typeof useReceiptScan>
 amount:number
 apply:(value:number)=>void
}

function TicketFields({ticket,busy,update}:{ticket:KtxDraft;busy:boolean;update:(next:KtxDraft)=>void}){
 const side=ticket.direction==='inbound'?'도착':'출발'
 return <fieldset className="gr-fields" disabled={busy} aria-label={'KTX '+side+' 정보'}>
  <label>{side}역<span>
   <select required value={ticket.station} onChange={e=>update({...ticket,station:e.target.value as KtxDraft['station']})}>
    <option value="">선택</option>
    {ktxStations.map(name=><option key={name} value={name}>{name}역</option>)}
   </select><ChevronDown size={16} aria-hidden="true"/>
  </span></label>
  <label>{side}일<span>
   <select required value={ticket.date} onChange={e=>update({...ticket,date:e.target.value})}>
    <option value="">선택</option>
    {ktxDates(ticket.direction).map(day=><option key={day} value={day}>{day.slice(5,7)}월 {day.slice(8)}일</option>)}
   </select><ChevronDown size={16} aria-hidden="true"/>
  </span></label>
  <label>{side} 시간<span>
   <input type="time" required value={ticket.time} onChange={e=>update({...ticket,time:e.target.value})}/>
  </span></label>
 </fieldset>
}

function TicketExample({eventDate,direction}:Pick<Props,'eventDate'|'direction'>){
 const outbound=direction==='outbound'
 return <figure className="rx-card">
  <figcaption><span className="rx-tag">제출 예시</span><b>KTX 운임 영수증</b></figcaption>
  <div className="rx-keep"><dl>
   <div><dt>출발역 → 도착역</dt><dd>{outbound?'서울역 → 대전역':'대전역 → 서울역'}</dd></div>
   <div><dt>서울역 {outbound?'출발':'도착'}</dt><dd>{eventDate} {outbound?'19:10':'13:35'}</dd></div>
   <div><dt>실제 결제 금액</dt><dd>21,400원</dd></div>
  </dl></div>
  <div className="rx-hide"><dl>
   <div><dt>이름, 예약·좌석·카드번호</dt><dd><b className="rx-mask">가림</b></dd></div>
   <div><dt>QR 코드, 바코드</dt><dd><b className="rx-mask">가림</b></dd></div>
  </dl></div>
  <p className="rx-stamp">안내용 예시이며 실제 증빙으로 사용할 수 없어요.</p>
 </figure>
}

function ParkingExample({eventDate}:Pick<Props,'eventDate'>){
 return <figure className="rx-card">
  <figcaption><span className="rx-tag">제출 예시</span><b>카드 결제 상세</b></figcaption>
  <div className="rx-keep"><dl>
   <div><dt>가맹점</dt><dd>삼육대학교 주차장</dd></div>
   <div><dt>결제 일시</dt><dd>{eventDate} 18:40</dd></div>
   <div><dt>할인 후 결제액</dt><dd>3,000원</dd></div>
  </dl></div>
  <div className="rx-hide"><dl>
   <div><dt>이름, 카드번호, 차량번호</dt><dd><b className="rx-mask">가림</b></dd></div>
  </dl></div>
  <p className="rx-stamp">금액과 가맹점명은 예시예요. 실제 결제 내역을 올려 주세요.</p>
 </figure>
}

export function GuidedReceipt({mode,direction,photos,index,onChange,busy,onBusy,eventDate,ktxEnabled,lateParking,report,amount,apply}:Props){
 const [errors,setErrors]=useState<string[]>([])
 const preview=useRef<HTMLDialogElement>(null),example=useRef<HTMLDialogElement>(null)
 const revision=useRef(0),area=useRef<HTMLDivElement>(null)
 const hint=useId(),pic=photos[index],label='영수증 '+(index+1)
 const ktx=mode==='ktx',taxi=mode==='kakao',inbound=direction==='inbound'
 const coach=mode==='coach',transit=mode==='transit',bus=coach||transit
 const parking=mode==='parking'
 const title=ktx?'KTX 운임 영수증':taxi?'택시 이용 상세':transit?'교통카드 이용 내역':coach?'시외·고속버스 영수증':parking?'주차비 결제 내역':'영수증 사진'
 const days=ktxDates(direction??'inbound')
 const policy=ktx?(direction?days[0].slice(5,7)+'월 '+days[0].slice(8)+'~'+days[1].slice(8)+'일 '+ktxStationNames+' 중 한 곳'+
   (inbound?'에 도착하는':'에서 출발하는')+' KTX만 신청할 수 있어요. 결제한 표는 출발 전에도 신청할 수 있어요.':'이동 방향을 고르면 신청 가능한 날짜와 역을 알려드려요.')
  :taxi?'카카오 T 앱의 ‘택시 이용 상세’ 화면만 받아요.'
  :transit?'행사에 오간 구간만 환승 내역과 함께 캡처해 주세요.'
  :coach?'출발 전에도 결제한 승차권의 영수증을 올릴 수 있어요. 결제 내역이 없는 예약 화면이나 취소·환불한 표는 사용할 수 없어요.'
  :parking&&lateParking?'12월 28일 또는 총회 폐회 후 29일 새벽에 결제한 교내 주차 영수증이나 카드 결제 상세 화면 한 장을 올려 주세요. 정기권은 제외해 주세요.'
  :parking?'총회 당일 교내 일일 주차비를 낸 분이 주차 영수증 또는 카드 결제 상세 화면 한 장을 올려 주세요. 정기권은 제외해 주세요.'
  :'KTX·버스·지하철·택시·교내 주차비는 각각 해당 항목을 선택해 주세요.'
 const keep=ktx?'이용 일시, 출발·도착역, 실결제액':taxi?(direction?inbound?'도착지의 ':'출발지의 ':'')+'학교명, 이용 일시, 결제 금액'
  :parking?'삼육대 주차장임을 알 수 있는 가맹점명이나 장소, 결제 일시, 할인 후 실제 결제액'
  :transit?'이용일, 교통수단, 요금, 시각 또는 승하차 장소':coach?'출발 일시, 출발·도착 터미널, 실결제액':'날짜, 시간, 교통수단, 결제액'
 const hide=ktx?'이름, 예약·좌석·카드번호, QR·바코드':taxi?'집 주소, 기사명, 차량·카드번호'
  :parking?'이름, 카드번호, 차량번호, 다른 결제 내역'
  :transit?'이름, 카드번호, 상세 주소, 다른 거래':coach?'이름, 예매번호, 좌석, 카드번호, QR·바코드':'이름, 상세 주소, 카드번호'
 const flags=report.scan.flatMap(r=>r.flags)
 const simpleReview=ktx&&flags.length>0&&flags.every(f=>f==='unclear'||f==='unreadable')
 const accept=receiptTypes.join(',')

 // Discard a late conversion after a direction change or leaving this step.
 useEffect(()=>{
  setErrors([])
  return ()=>{revision.current++}
 },[mode,direction,index])

 async function select(e:ChangeEvent<HTMLInputElement>){
  const file=e.currentTarget.files?.[0]
  e.currentTarget.value=''
  if(!file||busy||!direction||(!pic&&photos.length>=receiptLimit(false)))return
  const current=++revision.current
  setErrors([])
  onBusy(true)
  try{
   const selection=ktx?{ktx:direction}:taxi?direction:undefined
   const {next,problems}=await readReceipts(photos,[file],pic?index:-1,photo,selection)
   if(current!==revision.current)return
   setErrors(problems)
   if(next!==photos){
    if(bus)next[pic?index:next.length-1].busFile=file
    onChange(next)
   }
  }catch{
   if(current===revision.current)setErrors(['사진을 열 수 없어요. 다시 선택해 주세요.'])
  }finally{
   onBusy(false)
  }
 }
 function remove(){
  setErrors([])
  onChange(photos.filter((_,i)=>i!==index))
  area.current?.focus({preventScroll:true})
 }
 return <div className="guided-receipt" ref={area} tabIndex={-1} role="group" aria-label={title}>
  <div className="gr-heading">
   <h3>{title}</h3>
   {mode!=='other'&&<button type="button" aria-haspopup="dialog" onClick={()=>example.current?.showModal()}>제출 예시</button>}
  </div>
  {pic?<div className="gr-attached">
   <button type="button" aria-label={label+' 크게 보기'} aria-haspopup="dialog" onClick={()=>preview.current?.showModal()}>
    <span className="gr-icon"><FileCheck2 size={23} aria-hidden="true"/></span>
    <span className="gr-file"><span>{pic.name}</span><span><Check size={14} aria-hidden="true"/>첨부 완료 · 크게 보기</span></span>
   </button>
   <label className="gr-choose">변경<input type="file" disabled={busy} accept={accept} aria-label={label+' 변경'} onChange={select}/></label>
   <button type="button" disabled={busy} aria-label={label+' 삭제'} onClick={remove}><Trash2 size={18} aria-hidden="true"/></button>
   <dialog className="receipt-dialog" ref={preview} aria-label={label+' 미리보기'}>
    <div className="row"><strong>{label}</strong><button type="button" onClick={()=>preview.current?.close()}><X size={18} aria-hidden="true"/>닫기</button></div>
    <p>{parking?'삼육대 주차장, 결제 일시와 금액이 보이고 카드번호와 차량번호 등 개인정보가 가려졌는지 확인해 주세요.':'개인정보가 가려졌는지, 날짜와 결제 금액이 보이는지 확인해 주세요.'}</p>
    <img src={pic.src} alt={label+' 사진'}/>
   </dialog>
  </div>:<>
   <p className="gr-policy">{policy}</p>
   <label className="gr-choose gr-picker"><ImagePlus size={27} aria-hidden="true"/>
    {ktx?'KTX 운임 영수증 선택':taxi?'카카오 T 캡처 선택':transit?'교통카드 이용 내역 선택':coach?'승차권 영수증 선택':parking?'주차비 결제 내역 선택':'사진 선택'}
    <input type="file" accept={accept} disabled={busy||!direction} onChange={select} aria-describedby={hint}/>
   </label>
   {!taxi&&<div className={bus?'gr-bus-actions':undefined}>
    {bus&&<BusGuide key={mode} coach={coach}/>}
    <label className="gr-choose gr-camera"><Camera size={17} aria-hidden="true"/>직접 촬영
     <input type="file" capture="environment" accept="image/*" disabled={busy||!direction} onChange={select} aria-describedby={hint}/>
    </label>
   </div>}
   <div className="gr-rules" id={hint}>
    {!direction&&<p>먼저 이동 방향을 선택해 주세요.</p>}
    <p><b>남겨 주세요</b>{keep}</p>
    <p><b>가려 주세요</b>{hide}</p>
    <p>{receiptTypeNames}　한 장에 최대 {maxPhotoMB}MB</p>
   </div>
   {taxi&&<p className="gr-tip"><Info size={17} aria-hidden="true"/>캡처를 올리면 이용 일시와 결제 금액을 읽어 드려요. 읽기 어려운 사진은 운영진이 직접 확인해요.</p>}
   {transit&&<p className="gr-tip"><Info size={17} aria-hidden="true"/>무료 환승은 빼고 실제로 낸 금액만 신청해요. 왕복 내역이 한 장에 있으면 한 번에 신청하세요.</p>}
   {parking&&<p className="gr-tip"><Info size={17} aria-hidden="true"/>카드 내역에 결제 대행사만 표시되면 교내 주차임을 확인할 수 있는 주차 영수증을 올려 주세요.</p>}
  </>}
  {busy&&<p role="status">사진 처리 중…</p>}
  {errors.map((text,i)=><p className="error" role="alert" key={i}>{text}</p>)}
  {pic?.ktx&&<TicketFields ticket={pic.ktx} busy={busy} update={ktx=>onChange(photos.map((p,i)=>i===index?{...p,ktx}:p))}/>}
  {pic?.taxi&&!busy&&<TaxiResult report={report} index={index} amount={amount} rail={0} apply={apply} perPhoto/>}
  {bus&&pic&&!report.busy&&!report.wrongMode&&flags.includes('duplicate')&&
   <p className="ga-warn" role="status">사진 두 장이 비슷해요. 같은 이용 내역을 두 번 올리지 않았는지 확인해 주세요.</p>}
  {!bus&&pic&&(report.busy||report.wrongMode||flags.length>0)&&(simpleReview&&!report.busy&&!report.wrongMode?
   <p className="gr-policy" role="status">운영진이 영수증 금액을 직접 확인해요.</p>:<Scan report={report}/>)}
  {mode!=='other'?<dialog ref={example} className="receipt-dialog" aria-label={title+' 제출 예시'}>
   <div className="row"><strong>{title} 제출 예시</strong><button type="button" onClick={()=>example.current?.close()}><X size={18} aria-hidden="true"/>닫기</button></div>
   <div className="rx-examples">
    {parking?<ParkingExample eventDate={eventDate}/>:
     bus?<BusExample coach={coach} eventDate={eventDate} outbound={direction==='outbound'}/>:
     ktx?<TicketExample direction={direction} eventDate={eventDate}/>:<TaxiSample key={direction} group={false} eventDate={eventDate} initialOutbound={direction==='outbound'}/>}
    <div className="rx-how">
     <h4>개인정보를 가리는 방법</h4>
     <ol>{maskSteps.map(t=><li key={t}>{t}</li>)}</ol>
    </div>
   </div>
  </dialog>:<ReceiptGuide group={false} eventDate={eventDate} ktxEnabled={ktxEnabled}/>}
 </div>
}

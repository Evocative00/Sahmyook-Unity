'use client'

import {useState} from 'react'
import {AlertTriangle,BusFront,CheckCircle2,Clock3,Search,TrainFront,ZoomIn} from 'lucide-react'
import type {BusReview as ReviewData} from './bus-claim'
import {checkinExpired,checkinRequired} from './ktx-checkin'
import {won} from './data'
import './bus-review.css'

const directions={inbound:'오는 길',outbound:'귀갓길',both:'왕복'}
const vehicles={bus:'버스',subway:'지하철',mixed:'버스·지하철',coach:'시외·고속버스','':'확인 필요'}
const levels={
 ok:{label:'판독값 일치',Icon:CheckCircle2},
 manual:{label:'직접 확인',Icon:Search},
 alert:{label:'주의 필요',Icon:AlertTriangle}
}

type Props={item:ReviewData;index:number;src:string;onReady:()=>void}
export function BusReview({item,index,src,onReady}:Props){
 const [failed,setFailed]=useState(false)
 const {reading,level,reasons}=item
 const coach=item.kind==='coach',amount=item.inbound+item.outbound
 const {Icon,label}=levels[level]
 const Vehicle=reading.vehicle==='subway'?TrainFront:BusFront
 const name=coach?'시외·고속버스':'버스·지하철'
 const transfers=reading.flags.includes('multiple')||reading.vehicle==='mixed'
 return <div className="bus-review" data-level={level}>
  <div className="br-heading">
   <h3><Vehicle size={20} aria-hidden="true"/>증빙 {index+1} · {name} · {directions[item.direction]}</h3>
   <strong><Icon size={16} aria-hidden="true"/>{label}</strong>
  </div>
  <div className="br-content">
   {failed?<div className="br-photo">
    <p role="alert">증빙을 불러오지 못했어요.</p>
    <button className="link" type="button" onClick={()=>setFailed(false)}>다시 불러오기</button>
   </div>:<a className="br-photo" href={src} target="_blank" rel="noreferrer">
    <img loading="lazy" onLoad={onReady} onError={()=>setFailed(true)} alt={'증빙 '+(index+1)+' '+name} src={src}/>
    <span><ZoomIn size={16} aria-hidden="true"/>원본 크게 보기</span>
   </a>}
   <div className="br-data">
    <div className="br-amounts">
     <div>학생 입력<strong>{won(amount)}</strong></div>
     <div>판독 금액<strong data-different={!!reading.amount&&reading.amount!==amount}>{reading.amount?won(reading.amount):'확인 필요'}</strong></div>
    </div>
    {item.direction==='both'&&<p className="br-fares">오는 길 {won(item.inbound)} · 귀갓길 {won(item.outbound)}</p>}
    <dl>
     <div><dt>교통수단</dt><dd>{vehicles[reading.vehicle]}</dd></div>
     {coach&&<div><dt>출발 일시 · 입력</dt><dd>{item.date} {item.time}</dd></div>}
     <div><dt>{coach?'출발':'이용'} 일시 · 판독</dt><dd>{reading.date||'날짜 확인 필요'} {reading.time}</dd></div>
     {!coach&&<div><dt>학교 인근 역·정류장</dt><dd>{reading.nearby?'표기 확인':'원본 참고'}</dd></div>}
    </dl>
    <div className="br-advice">
     {reasons.length>0&&<ul>{reasons.map(reason=><li key={reason}>{reason}</li>)}</ul>}
     <p>{coach?'원본에서 구간과 결제 내역을 확인하세요. 현장 사진 승인 후에는 출발 전에도 승인할 수 있어요. 결제가 확인되지 않거나 취소·환불된 표는 반려해 주세요.':
      transfers?'환승 구간을 묶어 실제 차감액만 합산하세요. 0원 환승은 이동 경로만 확인하세요.':
      '이용 구간과 실제 차감액을 대조하세요. 충전액이나 잔액은 제외하세요.'}</p>
    </div>
   </div>
  </div>
 </div>
}

type CheckinProps={submitted:string;hold:string;combined:boolean;checked:boolean}
export function TravelCheckin({submitted,hold,combined,checked}:CheckinProps){
 const Icon=submitted?CheckCircle2:Clock3
 const status=submitted?'사진 승인 완료':hold===checkinExpired?'인증 마감':hold===checkinRequired?'사진 승인 대기':'확인 필요'
 const reason=hold===checkinExpired?'사진 제출이 마감됐어요. 검토할 사진이 남아 있는지 확인해 주세요.':
  hold===checkinRequired?'‘총회 현장 인증’에서 제출된 사진을 먼저 확인해 주세요.':hold
 return <div className="br-checkin" data-held={!!hold}>
  <div className="br-checkin-main">
   <Icon size={20} aria-hidden="true"/>
   <div>
    <strong>총회 현장 인증 · {status}</strong>
    {submitted&&<p>승인된 사진 제출 시각 {submitted}</p>}
    {hold&&<p>{reason}{combined&&' 함께 신청한 교통비 전액이 보류돼요.'}</p>}
   </div>
  </div>
  <span className="br-checkin-proof" data-checked={checked}>{checked?'증빙 확인 완료':'증빙 확인 전'}</span>
 </div>
}

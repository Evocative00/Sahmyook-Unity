'use client'

import {useState} from 'react'
import {Check,EyeOff} from 'lucide-react'
import {ktxEvent,ktxStationNames} from './ktx'
import {maskSteps,receiptSamples,sampleDate,sampleTime,taxiExample,type ReceiptSample} from './receipt-guide'
import './receipt-guide.css'

const Mask=({children='가림'}:{children?:string})=><b className="rx-mask">{children}</b>

export function TaxiSample({group,eventDate,initialOutbound=group}:{group:boolean;eventDate:string;initialOutbound?:boolean}){
 const [returnTrip,showReturn]=useState(initialOutbound)
 const outbound=group?initialOutbound:returnTrip
 const {campus}=taxiExample
 const date=eventDate.replaceAll('-','.')||taxiExample.date
 const ride=outbound?taxiExample.outbound:taxiExample.inbound
 const hiddenAddress=<Mask>주소 가림</Mask>
 return <div className="rx-taxi">
  <div className="rx-taxi-intro">
   <p><b>카카오 T ‘택시 이용 상세’ 캡처만 가능해요.</b></p>
   <p>카카오 T → 내 정보 → 이용기록 → 해당 택시 → <strong>택시 이용 상세</strong></p>
   <p>이용기록 목록, 일반 카드 영수증, 거래확인증은 사용할 수 없어요.</p>
  </div>
  <p>{group?<><b>{outbound?'귀갓길은 출발지':'오는 길은 도착지'}</b>에 삼육대학교가 보여야 해요.</>:<><b>오는 길은 도착지</b>에, <b>귀갓길은 출발지</b>에 삼육대학교가 보여야 해요.</>} 제목부터 결제 일시까지 한 장에 담아 주세요.</p>
  {!group&&<div className="rx-direction" role="group" aria-label="택시 이용 방향별 예시">
   <button type="button" aria-pressed={!outbound} onClick={()=>showReturn(false)}>오는 길 예시</button>
   <button type="button" aria-pressed={outbound} onClick={()=>showReturn(true)}>귀갓길 예시</button>
  </div>}
  <figure className="rx-card rx-taxi-screen" aria-live="polite">
   <figcaption><b>택시 이용 상세</b><span className="rx-tag">카카오 T 예시</span><time dateTime={date.replaceAll('.','-')}>{date}</time></figcaption>
   <div>
    <h4>운행 정보</h4>
    <dl>
     <div><dt>출발</dt><dd>{outbound?<strong>{campus}</strong>:hiddenAddress}</dd></div>
     <div><dt>도착</dt><dd>{outbound?hiddenAddress:<strong>{campus}</strong>}</dd></div>
     <div><dt>운행 시간</dt><dd>{ride.time}</dd></div>
    </dl>
   </div>
   <div>
    <h4>택시 정보</h4>
    <dl>
     <div><dt>기사명</dt><dd><Mask/></dd></div>
     <div><dt>차량 번호</dt><dd><Mask/></dd></div>
    </dl>
   </div>
   <div>
    <h4>요금 정보</h4>
    <dl>
     <div><dt>미터기 요금</dt><dd>{ride.amount}</dd></div>
     <div className="rx-total"><dt>결제 금액</dt><dd>{ride.amount}</dd></div>
     <div><dt>결제 수단</dt><dd><Mask>카드 정보 가림</Mask></dd></div>
     <div><dt>결제 일시</dt><dd>{date} {ride.paid}</dd></div>
    </dl>
   </div>
   <p className="rx-stamp">가상의 예시로, 실제 증빙으로 사용할 수 없어요.</p>
  </figure>
  <p className="rx-taxi-privacy"><EyeOff aria-hidden="true"/><span>운영진이 제출한 사진을 확인해요. <b>학교 외 주소, 기사명, 차량 번호, 카드 정보</b>는 첨부 전에 직접 가려 주세요.</span></p>
 </div>
}

function Sample({s}:{s:ReceiptSample}){
 const kept=[['이용 날짜',sampleDate],['이용 시간',sampleTime],['교통수단',s.way],['실제 결제 금액',s.amount]]
 return <figure className="rx-card">
  <figcaption><span className="rx-tag">제출 예시</span><b>{s.title}</b></figcaption>
  <div className="rx-keep">
   <p><Check aria-hidden="true"/>남겨야 하는 정보</p>
   <dl>{kept.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  </div>
  <div className="rx-hide">
   <p><EyeOff aria-hidden="true"/>가려야 하는 정보</p>
   <dl>{s.hidden.map(k=><div key={k}><dt>{k}</dt><dd><Mask/></dd></div>)}
    {s.others&&<div className="rx-others"><dt>다른 날짜의 이용 내역</dt><dd><Mask>관련 없는 거래 가림</Mask></dd></div>}
    {s.code&&<div><dt>{s.code}</dt><dd><b className="rx-mask rx-code">가림</b></dd></div>}</dl>
  </div>
  <p className="rx-stamp">안내용 예시이며 실제 증빙으로 사용할 수 없어요.</p>
 </figure>
}
export function ReceiptGuide({group,eventDate,ktxEnabled,initialOutbound}:{group:boolean;eventDate:string;ktxEnabled:boolean;initialOutbound?:boolean}){
 const [sample,pick]=useState(receiptSamples[0])
 return <details className="fare-help">
  <summary>영수증 예시와 가리는 방법 보기</summary>
  <div className="rx-examples">
   {!group&&<div className="rx-choices" role="group" aria-label="교통수단별 영수증 예시">
    {receiptSamples.map(s=><button key={s.id} type="button" aria-pressed={s.id===sample.id} onClick={()=>pick(s)}>{s.tab}</button>)}
   </div>}
   {group||sample.id==='taxi'?<TaxiSample group={group} eventDate={eventDate} initialOutbound={initialOutbound}/>:<Sample s={sample}/>}
   {!group&&eventDate===ktxEvent&&sample.id==='rail'&&(ktxEnabled?<p><b>KTX는 전용 항목을 선택하세요.</b> 열차 종류와 승하차역, {ktxStationNames}의 도착 또는 출발 일시, 실결제액이 보이는 코레일 이용 증빙을 올려 주세요. QR 코드와 바코드도 가려 주세요. 미션 사진은 ‘총회 현장 인증’에서 직접 찍어 제출하세요.</p>
    :<p>현재 KTX 신청과 현장 인증은 중지되어 있어요. 일반 철도 영수증에 KTX 운임을 포함하지 마세요.</p>)}
   {ktxEnabled&&<p><b>교내 주차비</b>는 1인 1건만 신청할 수 있어요. 개인 교통비나 조별 택시비와 중복 신청할 수 없어요.</p>}
   <div className="rx-how">
    <h4>개인정보를 가리는 방법</h4>
    <ol>{maskSteps.map(t=><li key={t}>{t}</li>)}</ol>
    <p>같은 사진은 한 번만 첨부해 주세요.</p>
   </div>
  </div>
 </details>
}

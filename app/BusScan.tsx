'use client'

import {CheckCircle2,ClipboardCheck,TriangleAlert} from 'lucide-react'
import {won} from './data'
import type {BusReview} from './bus-claim'
import type {TransitRow} from './transit-reader'
import type {Leg} from './guided-flow'
import {formatFare} from './application-flow'
import './bus-scan.css'

const vehicles={bus:'시내버스',subway:'지하철',mixed:'버스·지하철',coach:'시외·고속버스','':'확인 필요'}

function outsideTrip(day:string,event:string){
 return day.length===10&&Math.abs(Date.parse(day)-Date.parse(event))>86400000
}

export function BusScan({review,rows,eventDate,item,edit}:{
 review:BusReview;rows?:TransitRow[];eventDate:string;item:Leg;edit:(next:Leg)=>void
}){
 const {level,reading:r,kind,reasons}=review
 const coach=kind==='coach',both=item.returnFare!==undefined
 const departure=item.departure??{date:'',time:''}
 const outside=outsideTrip(r.date,eventDate)
 const validFare=r.amount>0&&!both&&!r.flags.length&&level!=='alert'&&!outside
 const useFare=validFare&&r.amount!==review.inbound+review.outbound
 const useDate=coach&&r.date&&!departure.date&&!outside&&level!=='alert'
 const useTime=coach&&r.time&&r.date&&!departure.time&&!outside&&level!=='alert'
 const stamp=useDate&&useTime?'출발 일시':useDate?'출발일':useTime?'출발 시간':''
 const Icon=level==='alert'?TriangleAlert:level==='manual'?ClipboardCheck:CheckCircle2
 const failed=r.flags.includes('unreadable')
 const eligible=rows?.some(row=>!outsideTrip(row.date,eventDate))
 if(!coach&&rows?.length&&level!=='alert')return <section className="bus-read bus-rows" role="status">
  <h3><ClipboardCheck size={18} aria-hidden="true"/>이용 요금 {rows.length}건을 찾았어요</h3>
  <p>{!eligible?'행사일과 다른 날짜예요. 이용 내역을 다시 확인해 주세요.':both?'오는 길과 귀갓길 요금을 구분해 아래에 입력해 주세요.':'이번 이동에 해당하는 요금을 선택해 주세요. 환승 요금이 따로 있다면 합계를 직접 입력해 주세요.'}</p>
  <ul>{rows.map(({vehicle,amount,date,time},index)=>{
   const label=<><span>{vehicles[vehicle]}<small>{date||'날짜 확인 필요'}{time&&' · '+time}</small></span><b>{won(amount)}</b></>
   const selected=amount===review.inbound+review.outbound&&rows.filter(r=>r.amount===amount).length===1
   return <li key={index}>{both||outsideTrip(date,eventDate)?<div className="bus-row">{label}</div>:
    <button className="bus-row" type="button" onClick={()=>edit({...item,fare:formatFare(String(amount))})}>
     {label}<em>{selected?'입력됨':'입력'}</em>
    </button>}</li>
  })}</ul>
  <p>이용 날짜와 경로는 운영진이 확인해요.</p>
 </section>
 return <>
  <section className={'bus-read bus-'+level} role="status">
   <h3><Icon size={18} aria-hidden="true"/>{level==='alert'?'증빙을 한 번 더 확인해 주세요':failed?'운영진이 직접 확인할 수 있어요':level==='manual'?'운영진 확인이 필요해요':coach?'승차권 정보를 읽었어요':'교통카드 내역을 읽었어요'}</h3>
   {!failed&&<dl>
    <div><dt>{coach?'출발 일시':'이용 일시'}</dt><dd>{r.date||'날짜 확인 필요'}{r.time?' · '+r.time:coach?' · 시간 확인 필요':''}</dd></div>
    <div><dt>교통수단</dt><dd>{vehicles[r.vehicle]}{!coach&&r.nearby&&' · 학교 인근'}</dd></div>
    <div><dt>판독 금액</dt><dd>{r.amount?won(r.amount):'직접 확인'}</dd></div>
   </dl>}
   {failed&&level!=='alert'?<p>날짜와 요금을 읽기 어려워요. 더 선명한 사진을 올리거나 직접 입력해 검토를 요청해 주세요.</p>:
    reasons.map(reason=><p key={reason}>{reason}</p>)}
   {(stamp||useFare)&&<button type="button" className="bus-use" onClick={()=>edit({...item,
     ...(stamp?{departure:{date:useDate?r.date:departure.date,time:useTime?r.time:departure.time}}:{}),
     ...(useFare?{fare:formatFare(String(r.amount))}:{})
    })}>{[stamp,useFare&&won(r.amount)].filter(Boolean).join(' · ')} 입력하기</button>}
  </section>
  {coach&&<div className="bus-depart">
   <label>출발일<input type="date" required value={departure.date} onChange={e=>edit({...item,departure:{...departure,date:e.target.value}})}/></label>
   <label>출발 시간<input type="time" required value={departure.time} onChange={e=>edit({...item,departure:{...departure,time:e.target.value}})}/></label>
  </div>}
 </>
}

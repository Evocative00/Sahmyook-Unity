'use client'

import {CheckCircle2,ClipboardCheck,TriangleAlert} from 'lucide-react'
import {won} from './data'
import type {BusReview} from './bus-claim'
import type {Leg} from './guided-flow'
import {formatFare} from './application-flow'
import './bus-scan.css'

const vehicles={bus:'시내버스',subway:'지하철',mixed:'버스·지하철',coach:'시외·고속버스','':'확인 필요'}

export function BusScan({review,item,edit}:{review:BusReview;item:Leg;edit:(next:Leg)=>void}){
 const {level,reading:r,kind,reasons}=review
 const coach=kind==='coach',both=item.returnFare!==undefined
 const departure=item.departure??{date:'',time:''}
 const validFare=r.amount>0&&!both&&!r.flags.length&&level!=='alert'
 const useFare=validFare&&r.amount!==review.inbound+review.outbound
 const useTime=coach&&r.time&&r.date&&(!departure.date||!departure.time)&&level!=='alert'
 const Icon=level==='alert'?TriangleAlert:level==='manual'?ClipboardCheck:CheckCircle2
 const failed=r.flags.includes('unreadable')
 return <>
  <section className={'bus-read bus-'+level} role="status">
   <h3><Icon size={18} aria-hidden="true"/>{level==='alert'?'증빙을 한 번 더 확인해 주세요':failed?'운영진이 직접 확인할 수 있어요':level==='manual'?'운영진 확인이 필요해요':coach?'승차권 정보를 읽었어요':'교통카드 내역을 읽었어요'}</h3>
   {!failed&&<dl>
    <div><dt>{coach?'출발 일시':'이용 일시'}</dt><dd>{r.date?r.date.slice(5).replace('-','월 ')+'일':'날짜 확인 필요'}{r.time&&' · '+r.time}</dd></div>
    <div><dt>교통수단</dt><dd>{vehicles[r.vehicle]}{!coach&&r.nearby&&' · 학교 인근'}</dd></div>
    <div><dt>판독 금액</dt><dd>{r.amount?won(r.amount):'직접 확인'}</dd></div>
   </dl>}
   {failed&&level!=='alert'?<p>사진을 읽지 못했어요. 필요한 정보가 보인다면 아래에 직접 입력하고 검토를 요청해 주세요.</p>:
    reasons.map(reason=><p key={reason}>{reason}</p>)}
   {(useTime||useFare)&&<button type="button" className="bus-use" onClick={()=>edit({...item,
     ...(useTime?{departure:{date:departure.date||r.date,time:departure.time||r.time}}:{}),
     ...(useFare?{fare:formatFare(String(r.amount))}:{})
    })}>{useTime&&useFare?'출발 일시와 '+won(r.amount)+' 입력하기':useTime?'출발 일시 입력하기':won(r.amount)+' 입력하기'}</button>}
  </section>
  {coach&&<div className="bus-depart">
   <label>출발일<input type="date" required value={departure.date} onChange={e=>edit({...item,departure:{...departure,date:e.target.value}})}/></label>
   <label>출발 시간<input type="time" required value={departure.time} onChange={e=>edit({...item,departure:{...departure,time:e.target.value}})}/></label>
  </div>}
 </>
}

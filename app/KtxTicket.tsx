'use client'

import {parseFare} from './application-flow'
import {won} from './data'
import {ktxDates,ktxStations} from './ktx'
import {newKtxDraft,type KtxDraft} from './receipt-files'
import './ktx-ticket.css'

type Props={
 ticket:KtxDraft;number:number;both:boolean;busy:boolean;split:boolean;total:number
 update:(ticket:KtxDraft)=>void
}

export function KtxTicket({ticket,number,both,busy,split,total,update}:Props){
 const {direction,station,date,time,fare}=ticket
 const inbound=direction==='inbound',side=inbound?'도착':'출발',leg=inbound?'오는 길':'귀갓길'
 const paid=parseFare(fare??'')
 return <fieldset className="ktx-ticket" disabled={busy} aria-label={'KTX 영수증 '+number}>
  <strong>KTX · {leg}</strong>
  {both&&<div className="receipt-types" role="group" aria-label="KTX 이동 방향">
   {(['inbound','outbound'] as const).map(dir=><button key={dir} type="button" aria-pressed={direction===dir}
    onClick={()=>{if(dir!==direction)update(newKtxDraft(dir))}}>
    {dir==='inbound'?'오는 길':'귀갓길'}
   </button>)}
  </div>}
  <div className="ktx-fields">
   <label className="field">{side}역
    <select required value={station} onChange={e=>update({...ticket,station:e.target.value as KtxDraft['station']})}>
     <option value="">역 선택</option>
     {ktxStations.map(name=><option key={name} value={name}>{name}역</option>)}
    </select>
   </label>
   <label className="field">{side}일
    <select required value={date} onChange={e=>update({...ticket,date:e.target.value})}>
     <option value="">날짜 선택</option>
     {ktxDates(direction).map(day=><option key={day} value={day}>{day.slice(5,7)}월 {day.slice(8)}일</option>)}
    </select>
   </label>
   <label className="field">{side} 시각
    <input type="time" required value={time} onChange={e=>update({...ticket,time:e.target.value})}/>
   </label>
  </div>
  {split||fare!==undefined?<><label className="field">{leg} {split&&'합계 중 '}KTX 운임 (원)
   <input required type="text" inputMode="numeric" autoComplete="off" placeholder="KTX 실결제 금액" maxLength={16}
    value={fare??''} aria-invalid={paid===null||!!paid&&!!total&&(split?paid>total:paid!==total)} onChange={e=>update({...ticket,fare:e.target.value})}/>
  </label>
  {!split?<p>지금은 {leg} KTX만 있어요. 위의 ‘{leg}’ 금액과 운임이 같은지 확인해 주세요.</p>
   :paid&&paid<=total?<p>{leg} {won(total)} 중 KTX {won(paid)} · 나머지 {won(total-paid)}</p>
   :<p>위의 ‘{leg}’ 금액에 KTX와 함께 신청할 교통비를 모두 더해 주세요.</p>}</>
   :<p>{total?leg+' '+won(total)+'을 KTX 운임으로 신청해요.':'위의 ‘'+leg+'’에 KTX 운임을 입력해 주세요.'}</p>}
 </fieldset>
}

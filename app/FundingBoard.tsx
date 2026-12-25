'use client'
import {useState} from 'react'
import {won,type Dashboard} from './data'
import './funding-board.css'

const stages=[
 {id:'waiting',label:'후원 대기 중',heading:'현재 필요한 후원 금액',empty:'새 후원을 기다리는 신청이 없어요.'},
 {id:'progress',label:'후원 연결 중',heading:'수령 확인 전 금액',empty:'수령 확인을 기다리는 후원이 없어요.'},
 {id:'done',label:'수령 확인 완료',heading:'수령 확인 금액',empty:'아직 수령이 확인된 후원이 없어요.'},
] as const
const bands={
 under5:'5천 원 미만',
 '5to10':'5천~1만 원 미만',
 '10to20':'1만~2만 원 미만',
 over20:'2만 원 이상'
}
const order=Object.keys(bands)
type Stage=(typeof stages)[number]['id']
const countText=(n:number)=>n.toLocaleString('ko-KR')+'건'

export function FundingBoard({data}:{data:Dashboard}){
 const [selected,select]=useState<Stage>()
 const board=data.fundingBoard
 if(!board)return null
 const tabs=stages.map(stage=>{
  const rows=board[stage.id].filter(row=>row.count>0).sort((a,b)=>order.indexOf(a.range)-order.indexOf(b.range))
  return {...stage,rows,count:rows.reduce((n,row)=>n+row.count,0),amount:rows.reduce((n,row)=>n+row.amount,0)}
 })
 const view=tabs.find(t=>t.id===selected)??tabs.find(t=>t.count>0)??tabs[0]
 return <section className="box funding-board" aria-label="후원 현황">
  <div className="row">
   <h2>후원 현황</h2>
   <div className="funding-sum" aria-live="polite">{view.heading} <strong>{won(view.amount)}</strong></div>
  </div>
  <div className="funding-tabs" role="group" aria-label="후원 상태별 신청 건수">
   {tabs.map(t=><button type="button" key={t.id} aria-pressed={t.id===view.id} onClick={()=>select(t.id)}>
    {t.label} <b>{countText(t.count)}</b>
   </button>)}
  </div>
  {view.count>0?<div>
   <table aria-label={view.label+' 금액대별 신청 현황'}>
    <thead><tr><th scope="col">금액대</th><th scope="col">신청</th><th scope="col">합계</th></tr></thead>
    <tbody>{view.rows.map(row=><tr key={row.range}>
     <th scope="row">{bands[row.range]}</th>
     <td>{countText(row.count)}</td>
     <td>{won(row.amount)}</td>
    </tr>)}</tbody>
   </table>
   <p>{view.id==='progress'?'계좌 제공·송금·입금 확인 대기와 신고 검토 건을 포함해요. ':''}분할 후원은 한 신청이 여러 상태에 집계될 수 있어요.</p>
  </div>:<p className="funding-empty">{view.empty}</p>}
 </section>
}

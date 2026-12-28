'use client'
import {useState} from 'react'
import {won,type Dashboard,type FundingImpact} from './data'
import './funding-board.css'

const stages=[
 {id:'waiting',label:'후원 대기',heading:'후원 대기액',empty:'새 후원을 기다리는 신청이 없어요.'},
 {id:'progress',label:'연결 진행',heading:'수령 확인 전',empty:'수령 확인을 기다리는 후원이 없어요.'},
 {id:'done',label:'수령 완료',heading:'수령 확인액',empty:'아직 수령이 확인된 후원이 없어요.'},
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

export function MyFunding({data:{myImpact}}:{data:Dashboard}){
 if(!myImpact)return null
 return <p className="note">이번 행사에서 신청자 {myImpact.students.toLocaleString('ko-KR')}명이 내 후원금 총 {won(myImpact.confirmed)}을 받았다고 확인했어요.</p>
}

export function FundingProgress({impact,practice=false}:{impact:FundingImpact;practice?:boolean}){
 const {approved,confirmed,reserved,needed,instantAmount,confirmAmount,applicants,supported,waiting}=impact
 if(!approved)return <p className="funding-empty">영수증 검토가 끝나고 승인된 신청부터 집계해요.</p>
 // Never round an outstanding balance up to 100%.
 const percent=Math.floor(100*confirmed/approved)
 const unavailable=approved-confirmed-reserved-needed
 const showOptions=!practice&&typeof instantAmount==='number'&&typeof confirmAmount==='number'
 const needAccount=needed-instantAmount-confirmAmount
 return <div className="funding-impact">
  <div className="row">
   <span>이번 행사 수령 확인액</span>
   <strong>{percent}%</strong>
  </div>
  <div className="funding-amounts" aria-live="polite">
   <b>{won(confirmed)}</b> <span>/ 승인액 {won(approved)}</span>
  </div>
  <progress aria-label="승인액 대비 수령 확인액" value={confirmed} max={approved}/>
  <dl className="funding-breakdown">
   <div><dt>추가로 필요한 후원금</dt><dd>{won(needed)}</dd></div>
   {showOptions&&<>
    <div className="funding-detail funding-available"><dt>지금 바로 후원 가능</dt><dd>{won(instantAmount)}</dd></div>
    <div className={needAccount>0?'funding-detail':'funding-detail funding-final'}><dt>학생 확인 후 후원 가능</dt><dd>{won(confirmAmount)}</dd></div>
    {needAccount>0&&<div className="funding-detail funding-final"><dt>계좌 재등록 대기</dt><dd>{won(needAccount)}</dd></div>}
   </>}
   <div><dt>연결 후 수령 확인 전</dt><dd>{won(reserved)}</dd></div>
   {unavailable>0&&<div><dt>보류·마감 등으로 연결 불가</dt><dd>{won(unavailable)}</dd></div>}
  </dl>
  {showOptions&&confirmAmount>0&&<p>‘학생 확인 후 후원’은 먼저 연결을 요청하는 방식이에요. 학생이 계좌를 입력하고 제공에 동의하면 송금할 수 있어요. 동의 기한은 후원 요청 화면에서 확인하세요.</p>}
  <dl className="funding-students">
   <div><dt>신청 승인</dt><dd>{applicants.toLocaleString('ko-KR')}명</dd></div>
   <div><dt>전액 수령</dt><dd>{supported.toLocaleString('ko-KR')}명</dd></div>
   <div><dt>후원 대기</dt><dd>{waiting.toLocaleString('ko-KR')}명</dd></div>
  </dl>
  <p>학생이 수령을 확인한 금액만 달성률에 반영해요. 신청자 한 명이 여러 번 신청해도 한 명으로 세며, 조별 택시는 대표자만 포함해요.</p>
 </div>
}

export function FundingBoard({data,practice=false}:{data:Dashboard;practice?:boolean}){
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
   <h2>{practice?'연습용 후원 현황':'후원 현황'}</h2>
  </div>
  {data.fundingImpact&&<FundingProgress impact={data.fundingImpact} practice={practice}/>}
  <div className="row">
   <h3>금액대별 누적 내역</h3>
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

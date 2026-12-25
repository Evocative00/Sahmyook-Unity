import {won,type RecordView} from './data'
import {claimAmounts} from './claim-amounts'
import './claim-amounts.css'

export function ClaimAmounts({record}:{record:RecordView}){
 const lines=claimAmounts(record)
 if(!lines)return <p className="amount-alert" role="alert">금액을 확인할 수 없어요. 내역을 새로고침한 뒤 다시 확인해 주세요.</p>
 return <section className="claim-amounts" aria-label="신청 금액별 진행 상황">
  <div className="amount-meter" aria-hidden="true">{lines.filter(l=>l.amount).map(l=>
   <span key={l.id} data-state={l.id} style={{flexGrow:l.amount}}/>)}</div>
  <dl>{lines.map(l=><div key={l.id} data-state={l.id}>
   <dt>{l.label}</dt><dd>{won(l.amount)}</dd>
  </div>)}</dl>
  {lines.some(l=>l.id==='sent')&&<p>후원자가 보냈다고 알린 금액은 은행 앱에서 입금을 확인한 뒤 ‘전액 받았어요’를 눌러 주세요.</p>}
 </section>
}

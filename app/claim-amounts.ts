import type {RecordView} from './data'
import {ledger} from './ledger'

// Use the same allocations as the operator's ledger. "Sent" is a notification,
// never evidence of receipt. A frozen or closed balance cannot be matched again.
export function claimAmounts(r:RecordView){
 const entry=ledger(r)
 const sum=(state:RecordView['state'])=>entry.connections.reduce((n,p)=>n+(p.state===state?p.amount:0),0)
 const lines=[
  {id:'received',label:'수령 완료',amount:entry.received},
  {id:'sent',label:'입금 확인 필요',amount:sum('sent')},
  {id:'overdue',label:'송금 여부 확인 중',amount:sum('overdue')},
  {id:'authorized',label:'송금 알림 대기',amount:sum('authorized')},
  {id:'offered',label:'동의 대기',amount:sum('offered')},
  {id:'hold',label:'신고 검토 중',amount:sum('hold')},
  {id:'unconfirmed',label:'입금 미확인 종료',amount:entry.unconfirmed},
  {id:'blocked',label:'추가 연결 보류',amount:entry.blocked},
  {id:'waiting',label:'후원 대기',amount:entry.waiting},
  {id:'shortfall',label:'미지원 마감',amount:entry.shortfall}
 ].filter(line=>line.amount>0||line.id==='received')
 if(entry.mismatch||lines.reduce((n,line)=>n+line.amount,0)!==r.amount)return null
 return lines
}

export function byStudentAction(a:RecordView,b:RecordView){
 const priority=(state:RecordView['state'])=>state==='hold'?0:state==='overdue'||state==='sent'?1:state==='offered'?2:state==='authorized'?3:4
 return priority(a.state)-priority(b.state)
}

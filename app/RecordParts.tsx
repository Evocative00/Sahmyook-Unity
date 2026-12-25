import {Check,ChevronRight,CircleAlert} from 'lucide-react'
import {showCode,won,type RecordView} from './data'
import {amountLabel,recordStatus,recordTitle,type Status,type Steps,type Todo,type Tone} from './record-status'
import {time} from './Ride'
import './records.css'

const tones:Record<Tone,string>={wait:'',act:'pending',done:'is-done',end:'off',problem:'hold'}
export function StatusBadge({status:{label,tone}}:{status:Pick<Status,'label'|'tone'>}){
 return <span className={'tag '+tones[tone]}>{tone==='done'&&<Check size={15} aria-hidden="true"/>}{label}</span>
}
function StepLine({names,at}:Steps){
 return <ol className="rs-steps" aria-label="진행 단계">{names.map((name,i)=>
  <li key={name} className={i<at?'is-past':''} aria-current={i===at?'step':undefined}>{name}{i<at&&<span className="sr"> 완료</span>}</li>)}</ol>
}
/** What is happening now. Wording lives in record-status.ts. */
export function StatusText({status:{title,help,steps}}:{status:Status}){
 return <div className="rs-now"><p><b>{title}</b></p>{help&&<p>{help}</p>}{steps&&<StepLine {...steps}/>}</div>
}
export function RecordSummary({r,student,approved,nested=false}:{r:RecordView;student:boolean;approved:boolean;nested?:boolean}){
 const parts=r.parts||[],claim=student&&!r.parent
 const paid=(r.inbound||0)+(r.outbound||0)
 const fares=[r.inbound&&'오는 길 '+won(r.inbound),r.outbound&&(r.settlement?'택시비 ':'귀갓길 ')+won(r.outbound)].filter(Boolean).join(' · ')
 const missing=parts.reduce((n,p)=>n+(p.state==='unconfirmed'?p.amount:0),0)
 const held=parts.some(p=>p.state==='hold')
 const rows=claim?[
  (r.inbound&&r.outbound||paid>r.amount)&&['실제로 낸 금액',fares],
  (parts.length>0||!!r.received)&&['수령 확인 금액',won(r.received||0),'is-paid'],
  parts.length>0&&r.state==='ready'&&!held&&!!r.remaining&&['후원을 기다리는 금액',won(r.remaining)],
  missing>0&&['입금 미확인 금액',won(missing)+' · 재배정 제외'],
  r.settlement&&['정산 번호',showCode(r.settlement)],
  ['신청 일시',time(r.created)],['신청 번호',showCode(r.id)],
 ]:[
  !nested&&!!r.fullAmount&&r.fullAmount!==r.amount&&['전체 신청 금액',won(r.fullAmount)],
  ['연결 일시',time(r.created)],['연결 번호',showCode(r.id)],
  !nested&&r.parent&&['신청 번호',showCode(r.parent)],
 ]
 return <><div className="rs-head"><h3>{recordTitle(r,student)}</h3><StatusBadge status={recordStatus(r,{student,approved})}/></div>
  <dl className="rs-facts"><div className="rs-amount"><dt>{amountLabel(r,student)}</dt><dd>{won(r.amount)}</dd></div>
   {(rows.filter(Boolean) as string[][]).map(([key,value,name])=><div key={key} className={name}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
  {claim&&paid>r.amount&&<p className="small">남은 신청 한도까지만 신청 금액에 반영됐어요.</p>}
  {r.note&&<p className="reason"><b>{r.state==='rejected'?'반려 사유':'처리 메모'}</b>　{r.note}</p>}</>
}
export function TodoList({items,open}:{items:Todo[];open:(item:Todo)=>void}){
 if(!items.length)return null
 return <section className="box rs-todo" aria-labelledby="todo-title">
  <h2 id="todo-title"><CircleAlert size={20} aria-hidden="true"/>확인이 필요한 내역이 있어요</h2>
  <ul>{items.map(item=><li key={item.key}><button type="button" onClick={()=>open(item)}>
   <span><b>{item.label}</b><span>{item.what}{item.amount?' · '+won(item.amount):''}</span></span><ChevronRight size={18} aria-hidden="true"/></button></li>)}</ul>
 </section>
}

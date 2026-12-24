import type {Config, Dashboard, RecordView} from './data'
import {ledger} from './ledger'
import {unopenedDelay} from './unresponsive'

type Basics=Pick<Config,'date'|'place'|'cap'|'contact'>

export function missingDetails(c:Basics){
 return [
  !c.date&&'총회 날짜', !c.place.trim()&&'장소',
  !(Number.isInteger(c.cap)&&c.cap>0&&c.cap<=1000000)&&'1인 지원 한도',
  !c.contact.trim()&&'공개 문의처'
 ].filter(Boolean)
}

export function intakeChanges(before:Config,after:Pick<Config,'accepting'|'funding'>){
 const changes:string[]=[]
 for(const key of ['accepting','funding'] as const){
  if(before[key]!==after[key])changes.push((key==='accepting'?'교통비 신청':'후원 연결')+' '+(after[key]?'열기':'닫기'))
 }
 return changes
}

export function matchStatus(r:RecordView,now:number){
 const remaining=r.state==='offered'&&r.expiresAt?Math.max(0,r.expiresAt-now):null
 const elapsed=Math.max(0,now-r.changed)
 const soon=remaining!==null&&remaining>0&&remaining<=5*60000
 const late=(r.state==='authorized'||r.state==='sent')&&elapsed>=unopenedDelay
 return {remaining,elapsed,soon,late}
}

// Count applications, including a split claim only once in each applicable step.
export function inReview(r:RecordView,filter:string,now:number){
 if(!filter)return true
 if(filter==='cleanup')return r.state!=='pending'&&!!r.proof
 if(filter==='risk')return r.state==='pending'&&!!r.risk?.length
 if(filter==='ready')return ledger(r).waiting>0
 if(filter==='finished')return r.state==='done'||r.state==='partial'||r.state==='unconfirmed'
 if(filter==='ongoing')return !['done','partial','unconfirmed','rejected','cancelled'].includes(r.state)
 if(filter==='soon'||filter==='late')return (r.parts?.length?r.parts:[r]).some(p=>matchStatus(p,now)[filter])
 return r.state===filter||!!r.parts?.some(p=>p.state===filter)
}

export function proofSize(bytes:number){
 const small=bytes>0&&bytes<1024*1024
 const amount=bytes/(small?1024:1024*1024)
 return amount.toLocaleString('ko-KR',{maximumFractionDigits:1})+(small?' KiB':' MiB')
}

export function archiveTasks(d:Dashboard){
 const ongoing=d.queue.filter(r=>inReview(r,'ongoing',d.serverNow)).length
 const cases=d.disputes?.filter(c=>!c.closed).length||0
 const pending=d.enrollment.queue?.filter(r=>r.state==='pending').length||0
 return [
  {show:d.config.accepting||d.config.funding,label:'신청·후원 접수 닫기',tab:'settings'},
  {show:d.mail.open,label:'회원 인증 닫기',tab:'mail'},
  {show:pending,label:'미처리 인증 '+pending+'건 확인',tab:'mail'},
  {show:d.taxi.slots.length,label:'남은 택시 회차 '+d.taxi.slots.length+'개 종료',tab:'taxi'},
  {show:cases,label:'미종결 신고 '+cases+'건 확인',tab:'disputes',filter:'open'},
  {show:ongoing,label:'진행 중인 신청 '+ongoing+'건 확인',tab:'review',filter:'ongoing'}
 ].filter(task=>task.show)
}

import type {Dashboard,MyTrip,RecordView} from './data'

// Participant wording for each server state. Display only: which buttons appear is
// decided in Ride.tsx and Taxi.tsx, and every action is checked again by the server.
// The operator screens keep their own short names (`states` in data.ts).
export type Tone='wait'|'act'|'done'|'end'|'problem'
export type Steps={names:readonly string[];at:number}
export type Status={label:string;tone:Tone;title:string;help?:string;steps?:Steps}
type Viewer={student:boolean;approved?:boolean}

const claimSteps=['신청 접수','운영진 검토','후원 연결','송금','수령 확인'] as const
const shareSteps=['연결','학생 동의','송금','수령 확인'] as const
const share=(at:number):Steps=>({names:shareSteps,at})

const paused:Status={label:'연결 보류',tone:'problem',title:'같은 신청에 확인할 문제가 있어 이 연결을 잠시 멈췄어요.'}
/** A state this version does not know is never shown as finished. */
const unknown:Status={label:'상태 확인 필요',tone:'end',title:'현재 상태를 표시할 수 없어요.',help:'새로고침한 뒤에도 같으면 운영진에게 번호를 알려 주세요. 확인되기 전에는 송금하지 마세요.'}

function shared(r:RecordView):Status{
 switch(r.state){
  case 'hold':return {label:'신고 확인 중',tone:'problem',title:'신고가 접수돼 이 연결을 보류하고 있어요.'}
  case 'unconfirmed':return {label:'미확인 종료',tone:'end',title:'입금 여부를 확인하지 못한 채 종료됐어요.'}
  default:return unknown
 }
}

function forStudent(r:RecordView,approved:boolean):Status{
 const parts=r.parts||[],some=(...list:string[])=>parts.some(p=>list.includes(p.state))
 switch(r.state){
  case 'pending':return {label:'운영진 검토 중',tone:'wait',title:'운영진이 제출한 교통비 내역과 영수증을 확인하고 있어요.',help:'검토 결과는 이 화면과 알림함에서 확인할 수 있어요.',steps:{names:claimSteps,at:1}}
  case 'ready':
   if(some('hold'))return {label:'입금 확인 보류',tone:'problem',title:'신고된 후원을 확인하는 동안 새 후원 연결을 멈췄어요.'}
   if(some('offered','authorized','sent'))return {label:'후원 진행 중',tone:'wait',title:parts.length>1?'후원마다 진행 상태가 달라요. 아래에서 각각 확인해 주세요.':'후원자가 연결됐어요. 아래에서 진행 상태를 확인해 주세요.'}
   if(r.received)return {label:'일부 수령 · 후원 대기',tone:'wait',title:'일부 금액의 수령을 확인했어요. 남은 금액은 후원자를 기다리고 있어요.'}
   return {label:'후원 대기 중',tone:'wait',title:'운영진 검토가 완료됐어요. 현재 후원자를 기다리고 있어요.',help:'후원자가 연결되면 여기서 송금 정보 제공 동의를 결정할 수 있어요.',steps:parts.length?undefined:{names:claimSteps,at:2}}
  case 'offered':
   if(r.paused)return paused
   if(!approved)return {label:'재학 인증 필요',tone:'act',title:'후원자가 연결됐어요. 동의하려면 재학 인증이 필요해요.',steps:share(1)}
   return {label:'동의 필요',tone:'act',title:'후원자가 연결됐어요. 안내를 확인하고 송금 정보 제공 동의를 결정해 주세요.',steps:share(1)}
  case 'authorized':return {label:'송금 대기 중',tone:'wait',title:'후원자의 송금을 기다리고 있어요.',steps:share(2)}
  case 'sent':return {label:'수령 확인 필요',tone:'act',title:'후원자가 송금을 완료했다고 알려 왔어요. 실제 입금 내역을 확인해 주세요.',steps:share(3)}
  case 'done':return {label:'수령 확인 완료',tone:'done',title:'교통비 수령 확인이 완료됐어요.'}
  case 'rejected':return {label:'반려',tone:'problem',title:'신청이 반려됐어요. 사유를 확인해 주세요.',help:'신청 기간 안에 내용을 고쳐 다시 신청할 수 있어요.'}
  case 'cancelled':return {label:'신청 취소',tone:'end',title:'취소된 신청이에요.'}
  case 'partial':return {label:'일부 수령 마감',tone:'end',title:'추가 후원이 종료됐어요. 실제로 수령한 금액만 집계했어요.'}
  default:return shared(r)
 }
}

function forDonor(r:RecordView):Status{
 switch(r.state){
  case 'offered':return r.paused?paused:{label:'학생 동의 대기 중',tone:'wait',title:'교통비 신청과 연결됐어요. 학생의 동의를 기다리고 있어요.',help:'학생이 동의하면 이 화면에서 송금 정보를 확인할 수 있어요. 아직 송금하지 마세요.',steps:share(1)}
  case 'authorized':return r.paused?{label:'송금 보류',tone:'problem',title:'추가 확인 중이라 계좌 조회를 잠시 멈췄어요. 지금은 송금하지 마세요.'}
   :{label:'송금 필요',tone:'act',title:'학생이 동의했어요. 송금 정보를 확인하고 배정된 금액을 직접 송금해 주세요.',steps:share(2)}
  case 'sent':return {label:'수령 확인 대기 중',tone:'wait',title:'송금 사실을 알렸어요. 학생의 수령 확인을 기다리고 있어요.',help:'이 건에는 다시 송금하지 마세요.',steps:share(3)}
  case 'done':return {label:'후원 완료',tone:'done',title:'교통비 수령이 확인됐어요. 함께해 주셔서 감사합니다.'}
  default:return shared(r)
 }
}
export const recordStatus=(r:RecordView,{student,approved=true}:Viewer):Status=>student?forStudent(r,approved):forDonor(r)

/** Which sum the large number on a card is. The donor's own limit is not returned by the server. */
export function amountLabel(r:RecordView,student:boolean){
 if(student&&!r.parent)return '신청 금액'
 switch(r.state){
  case 'authorized':return student?'배정된 후원 금액':'송금할 금액'
  case 'sent':return '송금을 알린 금액'
  case 'done':return '수령 확인 금액'
  case 'hold':return '확인 중인 금액'
  case 'unconfirmed':return '입금 미확인 금액'
  default:return '배정된 후원 금액'
 }
}
export function recordTitle(r:RecordView,student:boolean){
 if(!student)return '교통비 후원'
 if(r.parent)return '연결된 후원'
 if(r.settlement)return '조별 택시비'
 return r.inbound&&r.outbound?'왕복 교통비':r.inbound?'오는 길 교통비':r.outbound?'귀갓길 교통비':'교통비 신청'
}

/** `closed`: the trip no longer accepts passengers. */
export function taxiStatus(t:Pick<MyTrip,'size'|'present'|'arrived'|'hasLeader'|'leader'>,closed:boolean):Status{
 if(t.size<2)return closed?{label:'일행 없음',tone:'end',title:'모집이 끝나 일행이 없어요. 안내소에서 다른 귀가 방법을 확인해 주세요.'}
  :{label:'일행 기다리는 중',tone:'wait',title:'한 명이 더 참여하면 동행이 연결돼요. 출발 전까지 이 화면에서 인원을 확인해 주세요.'}
 if(!t.arrived)return {label:'집결 대기',tone:'wait',title:'집결 장소에 도착하면 운영진에게 확인 코드와 조 번호를 보여 주세요.',help:'같은 조인지 확인한 뒤 아래에서 도착을 표시해 주세요.'}
 if(t.present<t.size)return {label:'일행 도착 대기',tone:'wait',title:'도착을 표시했어요. 다른 일행을 기다리고 있어요.',help:'운영진과 함께 같은 조인지 확인하고, 모두 동의할 때만 함께 타세요.'}
 if(!t.hasLeader)return {label:'대표 선정 필요',tone:'act',title:'모두 도착했어요. 택시비를 결제할 대표 한 명을 정해 주세요.'}
 return t.leader?{label:'출발 확정 필요',tone:'act',title:'모두 도착했어요. 일행의 동의를 확인하고 출발을 확정해 주세요.'}
  :{label:'출발 확정 대기',tone:'wait',title:'모두 도착했어요. 대표 결제자나 운영진이 출발을 확정할 때까지 기다려 주세요.'}
}

export type Todo={key:string;where:'apply'|'sponsor'|'taxi'|'report';ref:string;label:string;what:string;amount?:number}
/** Only what this person can do now. Waiting for someone else is never listed. */
export function todos(d:Pick<Dashboard,'mine'|'giving'|'taxi'|'mail'|'enrollment'|'serverNow'> & {disputes?:Dashboard['disputes']}):Todo[]{
 const list:Todo[]=[],approved=d.mail.verified&&!!d.mail.school&&d.enrollment.state==='approved'
 const add=(r:RecordView,student:boolean)=>{
  const s=recordStatus(r,{student,approved})
  if(s.tone==='act')list.push({key:(student?'s':'d')+r.id,where:student?'apply':'sponsor',ref:r.id,label:s.label,what:student?'교통비 신청':'내가 보낸 후원',amount:r.amount})
 }
 for(const c of d.disputes||[]){
  if((c.state==='open'||c.state==='review')&&(c.mine==='student'?!c.studentAnswer:c.mine==='donor'&&!c.donorAnswer))
   list.push({key:'r'+c.id,where:'report',ref:c.ref,label:'신고 답변 필요',what:'신고 내역',amount:c.amount})
 }
 d.giving.forEach(r=>add(r,false))
 d.mine.forEach(r=>r.parts?.length?r.parts.forEach(p=>add(p,true)):add(r,true))
 const t=d.taxi.current
 if(t&&!t.confirmed&&!d.taxi.settlement&&approved){
  const s=taxiStatus(t,false)
  if(s.tone==='act')list.push({key:'t',where:'taxi',ref:t.id,label:s.label,what:t.destination+' · '+t.team+'조'})
 }
 return list
}

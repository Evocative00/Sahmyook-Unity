import type {Dashboard} from './data'
import type {Intake} from './event-status'

// Wording and order of the home screen for each event stage. Display only:
// whether something is open always comes from the server flags in the dashboard.
export type Action=readonly [href:string,label:string,hint:string]
/** Opens the contact dialog instead of a page. Support.tsx words that button itself. */
export const askOperators='support'
type Person={
 alumni:boolean;extra?:Action
 access:{approved:boolean;complete:boolean;canSelf:boolean;canGroup:boolean}
 donation:{pending:number;blocked:string|null|undefined|false;reason:string;limit:number}
}

const thanks=['함께해 주셔서','감사합니다'] as const
const headlines={
 pre:['오는 길부터','집에 닿을 때까지'],
 event:['총회에 오는 길','교통비를 나눠요'],
 return:['같은 방향이라면','함께 돌아가요'],
 settle:['학생들의 귀갓길에','힘을 보태 주세요'],
 closed:thanks,
} as const
const applyShut:Record<Intake,string>={before:'신청 시작 전이에요',ended:'신청이 마감됐어요',unknown:'지금은 신청을 받지 않아요'}
const giveShut:Record<Intake,string>={before:'후원은 아직 시작 전이에요',ended:'후원이 마감됐어요',unknown:'지금은 새 후원을 받지 않아요'}
const guide:Action=['#guide','이용 안내 보기','지원 기준과 문의처를 확인해요']
const records:Action=['#me','신청·후원 내역 확인하기','진행 상황을 확인해요']

export function openTrips({taxi,serverNow}:Pick<Dashboard,'taxi'|'serverNow'>){
 return taxi.slots.filter(s=>s.state==='open'&&(s.opensAt||0)<=serverNow&&(s.closesAt||s.departure)>serverNow).length
}

function lead(d:Dashboard,{alumni,access}:Person){
 const {stage,accepting,funding}=d.config,state=d.enrollment.state
 if(stage==='closed')return '삼육동행에 함께해 주신 모든 분께 감사드립니다.'+(d.stats?.progress?' 남은 송금과 수령 확인은 내역에서 이어서 진행해 주세요.':'')
 if(stage==='settle')return funding?'학생들의 교통비 후원과 정산이 진행되고 있어요.':'지금은 새 후원을 받지 않아요. 기존 송금과 수령 확인은 내역에서 이어서 진행해 주세요.'
 if(alumni)return funding?'동문 계정으로 학생들의 교통비를 후원할 수 있어요.':''
 if(stage==='return')return '학생총회에 함께해 주셔서 감사합니다. 귀갓길 안내를 확인해 주세요.'
 if(accepting&&access.complete)return '교통비 신청을 모두 마쳤어요. 내역에서 진행 상황을 확인해 주세요.'
 if(stage==='event'){
  if(accepting)return '학생총회에 오신 여러분을 환영합니다. 이용한 교통비를 신청해 주세요.'
  return d.mine.length||hasActivity(d)?'지금은 새 교통비 신청을 받지 않아요.':'현재 교통비 신청을 준비하고 있어요.'
 }
 if(stage!=='pre')return ''
 if(accepting)return access.approved?'지금 교통비를 신청할 수 있어요.':'재학 인증을 마치면 지금 교통비를 신청할 수 있어요.'
 if(state==='approved')return '재학 인증을 완료했어요. 신청이 시작되면 교통비를 신청해 주세요.'
 if(state==='pending')return '제출한 인증 자료를 운영진이 확인하고 있어요.'
 return d.mail.open?'지금 미리 인증하고 학생총회 당일 간편하게 신청하세요.':'지금은 회원가입과 재학 인증 기간이 아니에요.'
}

function fareAction(d:Dashboard,shut:Intake,{extra,access}:Person):Action{
 const {stage,accepting}=d.config,state=d.enrollment.state
 if(extra)return extra
 if(access.complete)return ['#me','내 신청 확인하기','교통비 신청의 진행 상황을 확인해요']
 if(accepting)return ['#apply',stage==='return'?'귀갓길 교통비 신청하기':'교통비 신청하기',access.approved?'낸 교통비와 영수증을 등록해요':'재학 인증 후 신청할 수 있어요']
 if(d.mine.length)return ['#me','내 신청 확인하기','교통비 신청의 진행 상황을 확인해요']
 if(state==='pending')return ['#verify','인증 상태 확인하기','제출한 자료를 확인하고 있어요']
 if(d.mail.open&&!access.approved)return ['#verify',stage==='pre'?'학생 사전 인증하기':'재학 인증하기',state==='rejected'?'검토 의견을 확인해 주세요':'학교 이메일과 수윙스를 준비해 주세요']
 return ['#apply','신청 기준 알아보기',applyShut[shut]]
}

function giveAction(d:Dashboard,shut:Intake,{pending,blocked,reason,limit}:Person['donation']):Action{
 if(pending&&!reason)return ['#give','다른 학생 후원하기','수령 확인 대기 '+pending+'건 · 최대 '+limit+'건']
 if(blocked||pending)return ['#me','내 후원 확인하기',blocked==='hold'?'처리 중인 신고를 확인해요':blocked==='limit'?'수령 확인을 기다리고 있어요':'진행 중인 내역을 확인해요']
 if(!d.config.funding)return ['#give','후원 방법 알아보기',giveShut[shut]]
 return ['#give','교통비 후원하기',d.stats.waiting?'후원 한도에 맞는 신청과 연결돼요':'지금은 후원을 기다리는 신청이 없어요']
}

function taxiAction(d:Dashboard,trips:number):Action{
 const {current,settlement}=d.taxi
 if(current)return ['#taxi','내 택시 동행 확인하기',current.destination+' · '+current.team+'조']
 if(settlement)return ['#taxi','내 택시 동행 확인하기',settlement.destination+' · '+settlement.team+'조']
 return trips?['#taxi','택시 동행 찾기','모집 중인 회차 '+trips+'개']:['#taxi','택시 동행 보기','현재 모집 중인 택시 동행이 없어요']
}

function ranked(d:Dashboard,shut:Intake,person:Person):Action[]{
 const {alumni,extra,access,donation}=person,{stage,accepting,funding}=d.config
 const fare=fareAction(d,shut,person),give=giveAction(d,shut,donation)
 const donor=!!(donation.blocked||donation.pending)
 if(stage==='closed')return [['#me','이용 내역 확인하기','신청과 후원 기록을 확인해요'],[askOperators,'운영진 문의하기','']]
 if(stage==='settle'){
  if(accepting&&(extra||access.canSelf||access.canGroup))return [fare,funding||donor?give:records,guide]
  // The two ways to open old records, told apart for someone who is not signed in.
  if(!funding&&!donor&&!d.mine.length&&!d.mail.verified&&d.mail.apiKey)return [['#login','로그인하고 내역 확인하기','신청과 후원 진행 상황을 확인해요'],['#me','비회원 후원 내역 찾기','개인 조회키로 확인해요']]
  if(donor||d.mine.length||!funding)return funding||donor?[records,give,guide]:[records,guide]
  return [give,records]
 }
 if(alumni)return [records,give,guide]
 if(stage==='return'){
  const trips=openTrips(d),taxi=taxiAction(d,trips)
  if(extra)return [extra,taxi]
  if(trips||d.taxi.current||d.taxi.settlement)return [taxi,accepting&&!donor?fare:give,guide]
  return [accepting?fare:funding||donor?give:records,taxi]
 }
 return [fare,give,guide]
}

/** Slogan, one line about now, and the two buttons under it. */
export function homeGuide(d:Dashboard,shut:Intake,person:Person){
 const rows=ranked(d,shut,person),first=rows[0]
 return {
  // Nobody is asked to give while new donations are shut.
  headline:d.config.stage==='settle'&&!d.config.funding?thanks:headlines[d.config.stage as keyof typeof headlines]||headlines.pre,
  lead:lead(d,person),
  actions:[first,rows.find(([href])=>href!==first[0])||guide]
 }
}

export const hasActivity=({stats:t}:Pick<Dashboard,'stats'>)=>!!(t.waiting||t.progress||t.done||t.total)
/** One line under the event name. Old records are only mentioned once there can be any. */
export function eventNote(d:Pick<Dashboard,'config'|'stats'>,shut:Intake,approved:boolean){
 const {accepting,funding,date}=d.config
 if(accepting)return approved?'오는 길과 귀갓길 교통비를 각각 한 번씩 신청할 수 있어요.':'학교 이메일과 수윙스로 재학 인증을 마친 뒤 교통비를 신청해 주세요.'
 if(funding)return hasActivity(d)?'지금은 이미 접수된 신청의 후원 연결만 진행하고 있어요.':'후원 접수는 열려 있지만 교통비 신청은 아직 받지 않아요.'
 if(!date)return '행사를 준비하고 있어요. 일정과 신청 안내를 이곳에서 알려 드려요.'
 if(shut==='before')return '교통비 신청과 후원은 아직 시작 전이에요. 시작 여부는 이 화면에서 확인할 수 있어요.'
 return '지금은 새 교통비 신청과 후원을 받지 않아요.'+(hasActivity(d)||shut==='ended'?' 기존 신청은 내역에서 확인해 주세요.':'')
}
/** soon: nothing has started. result: closed with nothing left open. missing: the numbers did not arrive. */
export function statsView(d:Pick<Dashboard,'config'|'stats'>,shut:Intake):'soon'|'live'|'result'|'missing'{
 const {stage,accepting,funding}=d.config,{waiting,progress,done,total}=d.stats
 if(![waiting,progress,done,total].every(Number.isFinite))return 'missing'
 if(stage==='closed')return waiting||progress?'live':'result'
 return shut==='before'&&!accepting&&!funding&&!hasActivity(d)?'soon':'live'
}

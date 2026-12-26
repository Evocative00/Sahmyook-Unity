import {isCampusLabel} from './kakao-campus.ts'

export type Direction='inbound'|'outbound'
type Place={state:'campus'|'near'|'outside'|'unknown';label?:string}
export type KakaoResult={
  date:string;start:string;end:string;amount:number;confirmed:boolean
  origin:Place;destination:Place;proof:string;paymentTimeMismatch?:true
}
export type KakaoTrip=Omit<KakaoResult,'proof'>
type Decision={state:'pass'|'review'|'block';reasons:string[]}

// The same ride can be captured in different resolutions or submitted in
// another direction. Compare only the practice student's own active claims.
export const tripKey=(r:KakaoTrip)=>[r.date,r.start,r.end,r.amount].join('/')

export function validDate(value:string){
  if(!/^20\d\d-\d\d-\d\d$/.test(value))return false
  const day=new Date(value+'T00:00:00Z')
  return Number.isFinite(day.getTime())&&day.toISOString().slice(0,10)===value
}
export const validTime=(value:string)=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)

// These checks never issue an approval. A live application uses the configured event date.
export function evaluateKakao(r:KakaoTrip,direction:Direction,eventDate:string):Decision{
  const block:string[]=[],review:string[]=[]
  if(!validDate(r.date))block.push('이용 날짜가 보이도록 다시 캡처해 주세요.')
  else if(!validDate(eventDate))block.push('비교할 행사 날짜를 선택해 주세요.')
  else if(r.date!==eventDate)block.push('택시 이용일이 연습 기준일과 달라요.')
  if(!validTime(r.start)||!validTime(r.end))block.push('운행 시작·종료 시간을 확인할 수 없어요.')
  else if(r.paymentTimeMismatch)review.push('운행 종료 시각과 결제 시각이 달라요. 원본에서 결제 일시와 운행 시간을 대조해 주세요.')
  if(!Number.isSafeInteger(r.amount)||r.amount<=0||r.amount>1000000)block.push('결제 금액을 확인할 수 없어요. 금액과 원 단위까지 포함해 주세요.')
  else if(!r.confirmed)review.push('결제 금액 판독 결과가 불확실해 원본과 대조해 주세요.')
  const inbound=direction==='inbound'
  const [school,other]=inbound?[r.destination,r.origin]:[r.origin,r.destination]
  const endpoint=inbound?'오는 길은 도착지':'귀갓길은 출발지'
  if(school.state==='outside'||(school.state!=='campus'&&other.state==='campus')){
    block.push(endpoint+'가 삼육대학교여야 해요.'+(other.state==='campus'?' 방향을 확인해 주세요.':''))
  }else if(school.state==='unknown'){
    block.push(endpoint+'에 학교 위치가 보이도록 다시 캡처해 주세요.')
  }else if(school.state==='near')review.push('학교 인근 또는 비슷한 지명으로 읽었어요. 운영자가 위치를 확인해야 해요.')
  else if(other.state==='campus')review.push('출발지와 도착지가 모두 교내로 보여요. 이동 방향을 확인해 주세요.')
  return {state:block.length?'block':review.length?'review':'pass',reasons:[...block,...review]}
}

function validPlace(p:unknown):p is Place{
  if(!p||typeof p!=='object'||!('state' in p))return false
  if(p.state==='campus')return 'label' in p&&isCampusLabel(p.label)
  return !('label' in p)&&(p.state==='near'||p.state==='outside'||p.state==='unknown')
}

// Browser readings are suggestions, not evidence of authenticity. Only save
// the normalized trip key and server-selected review messages in scan metadata.
export function practiceMark(value:unknown,inbound:number,outbound:number){
  if(!value||typeof value!=='object')return null
  const r=value as KakaoTrip&{direction:Direction;eventDate:string}
  if(!validPlace(r.origin)||!validPlace(r.destination)||typeof r.confirmed!=='boolean'||
    ![r.start,r.end,r.date,r.eventDate].every(v=>typeof v==='string'))return null
  if(r.direction==='inbound'?outbound!==0||inbound!==r.amount:
    r.direction!=='outbound'||inbound!==0||outbound!==r.amount)return null
  const verdict=evaluateKakao(r,r.direction,r.eventDate)
  if(verdict.state==='block')return null
  return {practiceTrip:tripKey(r),checks:verdict.reasons}
}

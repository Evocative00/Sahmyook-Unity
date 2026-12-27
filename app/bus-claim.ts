import {validDate,validTime,type Direction} from './kakao-rules.ts'
import {busFlags,type BusReading} from './bus-reader.ts'
import {ktxEvent} from './ktx.ts'

export type BusKind='transit'|'coach'
export type BusDraft={
 kind:BusKind;direction:Direction|'both';inbound:number;outbound:number
 // Only the applicant-confirmed departure of an intercity or express bus.
 date:string;time:string
}
export type BusClaim=BusDraft&{reading:BusReading}
export type BusReview=BusClaim&{level:'ok'|'manual'|'alert';reasons:string[]}
export const busCheck='대중교통 이용 증빙 원본 대조 필요'
export function unreadableBus():BusReading{
 return {date:'',time:'',amount:0,vehicle:'',nearby:false,flags:['unreadable']}
}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const won=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=1000000

// Never spread untrusted OCR objects into storage. Only normalized fields may leave the device.
function normalizedReading(value:unknown):BusReading{
 if(!object(value))return unreadableBus()
 const {date,time,amount,vehicle,nearby,flags}=value
 if(typeof date!=='string'||date!==''&&!validDate(date)||typeof time!=='string'||time!==''&&!validTime(time)||
    !won(amount)||typeof vehicle!=='string'||!['','bus','subway','mixed','coach'].includes(vehicle)||
    typeof nearby!=='boolean'||!Array.isArray(flags)||flags.length>busFlags.length||
    flags.some(flag=>!busFlags.includes(flag)))return unreadableBus()
 return {date,time,amount,vehicle:vehicle as BusReading['vehicle'],nearby,flags:[...new Set<BusReading['flags'][number]>(flags)]}
}

export function assessBus(item:BusClaim,eventDate:string):BusReview{
 const {kind,direction,inbound,outbound,date,time}=item
 const reading=normalizedReading(item.reading),coach=kind==='coach',flags=reading.flags
 const alerts:string[]=[],manual:string[]=[]
 if(flags.includes('cancel'))alerts.push('취소·환불 또는 미결제 표시를 확인해 주세요.')
 if(flags.includes('estimate'))alerts.push('예매나 예상 금액만 표시됐는지 확인해 주세요.')
 if(flags.includes('balance'))alerts.push('충전액이나 잔액 대신 실제 이용 요금을 확인해 주세요.')
 if(flags.includes('pass'))manual.push('정기권으로 이용한 구간은 추가로 낸 금액만 확인해 주세요.')
 if(flags.includes('wrong')||reading.vehicle&&(coach!==(reading.vehicle==='coach')))alerts.push('선택한 교통수단과 증빙 종류를 대조해 주세요.')
 if(flags.includes('unreadable'))manual.push('자동 판독이 어려워 원본 확인이 필요해요.')
 else {
  if(coach&&reading.date&&reading.vehicle&&reading.amount&&!reading.time)
   manual.push('승차권에서 출발 시간을 확인해 주세요.')
  else if(!reading.date||!reading.vehicle||!reading.amount||!reading.time&&(coach||!reading.nearby))
   manual.push('날짜·교통수단·금액과 이용 시각 또는 장소를 원본에서 확인해 주세요.')
  if(!coach&&!reading.nearby&&reading.vehicle)manual.push('학교 인근 이동인지 경로를 확인해 주세요.')
  if(flags.includes('multiple')||direction==='both')manual.push('환승·왕복 내역 중 실제 차감액만 합산했는지 확인해 주세요.')
  else if(flags.includes('ambiguous'))manual.push('결제 금액이 여러 개이거나 불분명해요.')
  if(reading.amount>0&&inbound+outbound>0&&reading.amount!==inbound+outbound)
   alerts.push('판독 금액과 입력 금액이 달라요. 환승이나 추가 요금을 확인해 주세요.')
  if(coach&&(reading.date&&date&&reading.date!==date||reading.time&&time&&reading.time!==time))
   alerts.push('판독한 출발 일시와 입력한 일시가 달라요.')
 }
 const travel=coach?date||reading.date:reading.date
 if(travel&&eventDate&&travel!==eventDate)manual.push('행사일과 다른 날짜예요. 행사 왕복 내역인지 확인해 주세요.')
 return {kind,direction,inbound,outbound,date,time,reading,level:alerts.length?'alert':manual.length?'manual':'ok',reasons:[...alerts,...manual]}
}

export function readBus(entry:Record<string,unknown>,eventDate:string):BusReview|{error:string}{
 const {kind,direction,inbound,outbound,date,time}=entry
 if((kind!=='transit'&&kind!=='coach')||Object.keys(entry).some(k=>!['kind','direction','inbound','outbound','date','time','reading'].includes(k)))
  return {error:'대중교통 증빙 항목을 확인해 주세요.'}
 if(!won(inbound)||!won(outbound)||!inbound&&!outbound||
    !(direction==='inbound'&&!outbound||direction==='outbound'&&!inbound||direction==='both'&&kind==='transit'&&inbound&&outbound))
  return {error:'증빙별 이동 방향과 본인이 낸 금액을 확인해 주세요.'}
 if(typeof date!=='string'||typeof time!=='string'||(kind==='coach'?!validDate(date)||!validTime(time):date!==''||time!==''))
  return {error:'승차권에 적힌 출발 날짜와 시간을 입력해 주세요.'}
 if(kind==='coach'&&eventDate!==ktxEvent)return {error:'이번 행사에는 시외·고속버스 신청이 열리지 않았어요.'}
 return assessBus({kind,direction,inbound,outbound,date,time,reading:normalizedReading(entry.reading)},eventDate)
}

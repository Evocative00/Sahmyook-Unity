import {validDate,validTime} from './kakao-rules.ts'

export const busFlags=['cancel','estimate','balance','ambiguous','unreadable','wrong','multiple','pass'] as const
export type BusFlag=typeof busFlags[number]
export type BusReading={
 date:string;time:string;amount:number;vehicle:'bus'|'subway'|'mixed'|'coach'|''
 nearby:boolean;flags:BusFlag[]
}

const pad=(s:string)=>s.padStart(2,'0')
function serviceDate(year:string|undefined,month:string,day:string,eventDate:string){
 const suffix='-'+pad(month)+'-'+pad(day)
 if(year){
  const full=(year.length===2?'20':'')+year+suffix
  return validDate(full)?full:''
 }
 // Only use the event to disambiguate a month/day in its immediate vicinity.
 if(!validDate(eventDate))return ''
 const event=Date.parse(eventDate)
 for(const delta of [-1,0,1]){
  const date=new Date(event+delta*86400000).toISOString().slice(0,10)
  if(date.endsWith(suffix))return date
 }
 return ''
}

function tripStamp(lines:string[],eventDate:string,coach:boolean){
 const dates=new Set<string>(),times=new Set<string>(),departures=new Set<string>()
 for(const [i,source] of lines.entries()){
  const line=source.replace(/\.(?=\d{1,2}:)/g,'|')
  // Payment, issue and reservation times do not demonstrate boarding.
  const boarding=/승차(?!권)|탑승|출발|이용일|이용시|이용날짜/.test(line)||
   /^(?:승차|탑승|출발)(?:일시|시간|시각)[:：]?$/.test(lines[i-1]||'')
  if(coach&&!boarding&&/\d{1,2}:\d{2}:\d{2}/.test(line))continue
  if(/(?:승인|결제|거래|구매|예매|발권|발행|예약|충전|발급|조회)(?:일|시|날짜)|인쇄/.test(line)||
    /^(?:승인|거래|결제|발행|발권|예매)(?:일시|일자|시각|시간)[:：]?$/.test(lines[i-1]||'')&&!boarding||
    coach&&!boarding&&/도착|하차/.test(line))continue
  for(const m of line.matchAll(/(?:^|[^\d./-])(?:(20\d{2}|\d{2})[년./-])?(\d\d?)[월./-](\d\d?)일?(?!\d|[./-]\d)/g)){
   const date=serviceDate(m[1],m[2],m[3],eventDate)
   if(date)dates.add(date)
  }
  for(const m of line.matchAll(/(?:^|[^\d:])(오전|오후)?(\d\d?)[:시](\d\d)(?!\d)/g)){
   let hour=Number(m[2])
   if(m[1]){
    if(!hour||hour>12)continue
    hour=hour%12+(m[1]==='오후'?12:0)
   }
   const time=pad(String(hour))+':'+m[3]
   if(!validTime(time))continue
   // A timestamp on the receipt stub or phone status bar is not a departure.
   if(coach&&!boarding&&!/승차권|탑승권/.test(line)&&!/^\d{4}[년./-]/.test(line))continue
   times.add(time)
   if(boarding)departures.add(time)
   if(boarding&&/하차|도착|[~–]/.test(line))break
  }
 }
 const selected=departures.size?departures:times
 return {date:dates.size===1?[...dates][0]:'',time:selected.size===1?[...selected][0]:'',
  multiple:dates.size>1||departures.size>1}
}

const balances=/충전|잔액|한도|보유금액|예치금|입금/
const fares=/요금|운임|이용금액|실결제|차감액|결제금액|지불금액|승인금액|청구금액|사용금액|합계/
function readFare(lines:string[],flags:Set<BusFlag>){
 const candidates:number[]=[]
 let balance=false
 for(const [i,line] of lines.entries()){
  const label=/^[₩+\-\d]/.test(line)?lines[i-1]||'':''
  if(balances.test(line)||balances.test(label)&&!/\d/.test(label)&&!fares.test(line)){
   balance=true
   if(fares.test(line)&&!/(?:충전|입금)금액/.test(line))flags.add('ambiguous')
   continue
  }
  if(/할인액|할인금액|적립|쿠폰|환급|마일리지|수수료|보증금|포인트|캐시백/.test(line)||
    !/\d/.test(label)&&/적립|쿠폰|환급|포인트|마일리지|캐시백/.test(label)){
   if(fares.test(line))flags.add('ambiguous')
   continue
  }
  // Do not parse bare times, dates, bus numbers or arbitrary trailing digits.
  if(/(?:^|[^\d:])\d{1,2}\|\d{3}원|\d[\d.,]{0,9}[oil][\d.,oil]{0,9}원/i.test(line))flags.add('ambiguous')
  for(const m of line.matchAll(/(?:^|[^\d.,₩+a-z-])([₩+-]?)(\d[\d,.]*)(원|KRW)?/gi)){
   const [,sign,s,unit]=m
   if(!unit&&sign!=='₩'&&!(fares.test(line)&&/^\d{1,3},\d{3}$/.test(s)))continue
   if(s==='0')continue // A free transfer is not a second payment.
   if(sign==='-'||sign==='+'||!/^[1-9](?:\d{1,6}|\d{0,2}([,.])\d{3}(?:\1\d{3})?)$/.test(s)){
    flags.add('ambiguous');continue
   }
   const amount=Number(s.replace(/[,.]/g,''))
   if(amount<=1000000)candidates.push(amount)
   else flags.add('ambiguous')
  }
 }
 if(!candidates.length)flags.add(balance?'balance':'unreadable')
 if(candidates.length>1)flags.add('multiple')
 return candidates[0]||0
}

// Advisory only. Never return OCR text, card numbers, individual stop names or a route.
export function parseBusText(text:string,mode:'transit'|'coach',eventDate:string):BusReading{
 const lines=text.slice(0,30000).normalize('NFKC').replace(/[−–—]/g,'-').split(/\r?\n/)
  .map(line=>line.replace(/(\d)\s+(?=\d)/g,'$1|').replace(/\s/g,'')).filter(Boolean)
 const all=lines.join('\n')
 const flags=new Set<BusFlag>()
 const transport=all.replace(/(?:시외|고속)버스(?:터미널|정류장)/g,'')
 const timetable=/(?:출발일|Dateofdeparture)/i.test(transport)&&/승차권|승객용|회수용/.test(transport)&&
  /승차홈|platform|seatno|좌석/i.test(transport)&&/버스|승차홈|회수용/.test(transport)||
  /회수용/.test(transport)&&/승객용|승차권/.test(transport)&&/버스|고속|출발일|dateofdeparture/i.test(transport)
 const coach=timetable||/시외버스|고속버스|버스승차권|버스타고|코버스|KOBUS|EXPRESSBUS|INTERCITYBUS/i.test(transport)
 const bus=/버스|BUS/i.test(transport),metro=/지하철|도시철도|전철|[1-9]호선|SUBWAY|METRO/i.test(transport)
 const vehicle=coach?'coach':bus&&metro?'mixed':bus?'bus':metro?'subway':''
 const nearby=/삼육대|화랑대|태릉입구|(?:별내(?:별가람)?|석계|갈매)(?:역|$|[^가-힣])/.test(all)
 const {date,time,multiple}=tripStamp(lines,eventDate,mode==='coach')
 if(/취소|환불|반환|결제실패|미결제|미승인|승인거절|환급완료|CANCEL|REFUND/i.test(all))flags.add('cancel')
 if(/예상요금|예상금액|요금조회|결제예정|예매하기|예매대기|예약대기|결제하기|예매확인서|운임조회/.test(all))flags.add('estimate')
 if(/정기권|무제한|기후동행카드|무료승차/.test(all))flags.add('pass')
 if(multiple||/기간합계|월합계|월이용금액|누적금액|월별합계|이용대금명세서/.test(all))flags.add('multiple')
 if(/택시|KTX|SRT|무궁화호|새마을호|ITX/i.test(all)||vehicle&&coach!==(mode==='coach'))flags.add('wrong')
 if(!vehicle||!/(이용|사용|승차|탑승|하차|출발|영수증|결제|운임|교통카드|차감|환승)/.test(all))flags.add('unreadable')
 const amount=readFare(lines,flags)
 return {date,time,vehicle,nearby,amount:flags.size?0:amount,flags:[...flags]}
}

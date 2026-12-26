import {validDate,validTime} from './kakao-rules.ts'

export const compact=(text:string)=>text.normalize('NFKC').replace(/\s/g,'')

// The header determines the UI language. The addresses, dates and won
// amounts in the same screenshot may still use either language.
const fields={
  ko:{title:'택시 이용 상세',ride:'운행 정보',from:'출발',to:'도착',time:'운행 시간',
      taxi:'택시 정보',fare:'요금 정보',total:'결제 금액',paidAt:'결제 일시'},
  en:{title:'Taxi Usage Details',ride:'Ride information',from:'From',to:'To',time:'Time',
      taxi:'Taxi Info',fare:'Fare Information',total:'Payment complete',paidAt:'Payment Date/Time'},
}
export type ReceiptLanguage=keyof typeof fields
export type ReceiptField=keyof typeof fields.ko
export function matchesField(text:string,language:ReceiptLanguage,field:ReceiptField){
  return compact(text).toLowerCase()===compact(fields[language][field]).toLowerCase()
}
export function conflictingPayment(label:string){
  return /취소|미결제|결제미완료|미승인|환불|실패|예상|결제대기|결제금액|cancel|unpaid|refund|fail|estimat|pending|incomplete|notpaid|notcompleted?|declin|revers(?:ed|al)|paymentcomplete/i.test(compact(label))
}

export function readDate(text:string){
  const parts=/^(?:20)?(\d{2})[./-](\d\d?)[./-](\d\d?)\.?$/.exec(compact(text))
  if(!parts)return ''
  const date='20'+parts[1]+'-'+parts[2].padStart(2,'0')+'-'+parts[3].padStart(2,'0')
  return validDate(date)?date:''
}
export function readTimes(text:string){
  const parts=/^(\d{1,2}:\d\d)[~–—−-](\d{1,2}:\d\d)$/.exec(compact(text))
  if(!parts)return null
  const [start,end]=parts.slice(1).map(v=>v.padStart(5,'0'))
  return validTime(start)&&validTime(end)?{start,end}:null
}

// Each string must describe exactly one value from the final payment line.
// A missing or malformed thousands separator must never turn into a decimal.
function money(text:string,withUnit:boolean){
  const raw=compact(text)
  if(withUnit&&!raw.endsWith('원'))return 0
  const value=withUnit?raw.slice(0,-1):raw
  if(!/^[1-9](?:\d{0,6}|\d{0,2}([.,])\d{3}(?:\1\d{3})?)$/.test(value))return 0
  const n=Number(value.replace(/[.,]/g,''))
  return n<=1000000?n:0
}
type Read={text:string;confidence:number}
export function payment(full:Read[],digits:Read[]){
  const candidates=full.map(v=>money(v.text,true))
  const values=digits.map(v=>money(v.text,false))
  // If readings disagree, prefer the complete won value that also matches
  // both digit crops, while still requiring review for any disagreement.
  const won=candidates.find(n=>n&&values.filter(v=>v===n).length>=2)??candidates.find(n=>n>0)??0
  const matches=values.filter(n=>n&&n===won).length
  // A different pass that read a negative/refunded amount may have lost a
  // minus sign or the second value under the digits-only whitelist.
  const conflict=[...candidates,...values].some(n=>n&&won&&n!==won)||
    full.some(v=>/[-−–—(]|원.*\d/.test(compact(v.text))||conflictingPayment(v.text))
  const clear=digits.some((v,i)=>values[i]===won&&v.confidence>=70)
  const confirmed=!!won&&!conflict&&matches>=2&&clear&&full.some((v,i)=>candidates[i]===won&&v.confidence>=50)
  // Numeric-only passes may miss a minus sign, a zero or part of a character.
  // Never infer a new fare from the meter or a digit strip alone.
  return {amount:won,confirmed}
}

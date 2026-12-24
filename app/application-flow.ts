import type {Dashboard} from './data'
import type {Reading} from './receipt-reader'

export type Fares={inbound:string;outbound:string}
// Only fares live in Ride while navigating. No photo or consent is retained.
export type FareDraft={rev:number;personal?:Fares;taxi?:{id:string;fares:Fares}}

export function eligibility(d:Dashboard){
 const bill=d.taxi.settlement
 const claims=d.mine.filter(r=>!['rejected','cancelled'].includes(r.state))
 const used=claims.reduce((a,r)=>a+(r.state==='partial'?r.received||0:r.amount),0)
 const left=Math.max(0,d.config.cap-used)
 const groupAvailable=!!bill?.leader&&!claims.some(r=>r.settlement===bill.id)
 let inboundTaken=false,outboundTaken=false
 for(const r of claims){
  if(r.settlement)continue
  const inbound=(r.inbound||0)>0,outbound=(r.outbound||0)>0
  // Legacy records without a fare breakdown reserve both directions.
  if(!inbound&&!outbound){inboundTaken=outboundTaken=true;break}
  if(inbound)inboundTaken=true
  if(outbound)outboundTaken=true
 }
 const approved=d.mail?.verified===true&&d.enrollment.state==='approved'
 const canApply=approved&&left>0
 const canInbound=canApply&&!inboundTaken,canOutbound=canApply&&!outboundTaken
 const complete=inboundTaken&&outboundTaken&&!groupAvailable||!left&&claims.length>0
 return {used,left,canInbound,canOutbound,canSelf:canInbound||canOutbound,canGroup:canApply&&groupAvailable,approved,complete}
}
// Drafts can outlive a dashboard refresh or a claim filed on another device.
export function availableFares(fares:Fares|undefined,canInbound:boolean,canOutbound:boolean):Fares{
 return {inbound:canInbound&&fares?fares.inbound:'',outbound:canOutbound&&fares?fares.outbound:''}
}
export function parseFare(value:string){
 const s=value.trim().normalize('NFKC').replace(/원$/,'').trim()
 if(!value.trim())return 0
 if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s))return null
 const n=Number(s.replaceAll(',',''))
 return n>1000000?null:n
}
/** Thousands separators for display. Anything that is not a plain number stays exactly as typed. */
export function formatFare(value:string){
 return /^\d+$/.test(value)?value.replace(/\B(?=(\d{3})+$)/g,','):value
}
/** Regroups the digits while typing and keeps the caret behind the same digit.
 A pasted value is only regrouped when it already reads as an amount, so a mistake is never turned into another sum. */
export function typedFare(raw:string,caret:number,pasted:boolean):{value:string;caret:number}{
 const digits=raw.replaceAll(',','')
 const amount=pasted&&raw.trim()?parseFare(raw):null
 if(pasted?amount===null:!/^\d+$/.test(digits))return {value:raw,caret}
 const value=formatFare(pasted?String(amount):digits)
 let left=raw.slice(0,caret).normalize('NFKC').replace(/\D/g,'').length,at=0
 while(left>0&&at<value.length)if(value[at++]!==',')left--
 return {value,caret:at}
}
export type SubmitProblem={title:string;help:string;duplicate?:boolean;records?:boolean}
/** What the applicant should do next. Status 0 means the answer never arrived, -1 that nothing was sent. */
export function submitProblem(status:number,message=''):SubmitProblem{
 const kept='입력한 금액과 첨부한 영수증은 이 화면에 그대로 있어요.'
 if(status===-1)return {title:'인터넷 연결이 원활하지 않아요. 연결 상태를 확인해 주세요.',help:'아직 신청이 전송되지 않았어요. '+kept}
 // The server answers 500 only for an unexpected fault, so the claim may or may not have been saved.
 if(!status||status===500)return {title:'신청 처리 결과를 확인하지 못했어요.',help:'중복 신청을 방지하기 위해 신청 내역을 먼저 확인해 주세요.',records:true}
 if(status===503)return {title:'영수증을 업로드하지 못했어요.',help:'신청은 접수되지 않았어요. '+kept+' 문제가 계속되면 운영진에게 문의해 주세요.'}
 if(status===409&&message.startsWith('이미 접수된 영수증'))return {title:'이미 접수된 영수증이에요.',help:'신청 내역을 먼저 확인해 주세요.',duplicate:true,records:true}
 return {title:status===400?'입력한 내용을 다시 확인해 주세요.':'신청을 접수하지 못했어요.',help:message||kept,records:status===409}
}
// Only suggest a single clear total. The applicant still chooses a direction and can edit it.
export function suggestedFare(items:Reading[]){
 if(items.length!==1||items[0].flags.length||items[0].amounts.length!==1)return 0
 const n=items[0].amounts[0]
 return Number.isInteger(n)&&n>0&&n<=1000000?n:0
}

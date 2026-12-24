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
// Only suggest a single clear total. The applicant still chooses a direction and can edit it.
export function suggestedFare(items:Reading[]){
 if(items.length!==1||items[0].flags.length||items[0].amounts.length!==1)return 0
 const n=items[0].amounts[0]
 return Number.isInteger(n)&&n>0&&n<=1000000?n:0
}

import type {Dashboard} from './data'
import type {Reading} from './receipt-reader'
import {ktxEvent} from './ktx.ts'
import {ktxPhotoMode} from './ktx-checkin.ts'

export type Fares={inbound:string;outbound:string}
// Only fares live in Ride while navigating. No photo or consent is retained.
export type GuidedFare={mode:'ktx'|'kakao'|'other'|'transit'|'coach'|'parking';direction:keyof Fares|null;fare:string;returnFare?:string}
export type FareDraft={basis:string;personal?:Fares;taxi?:Record<string,Fares>;guided?:GuidedFare[]}

// Publishing an urgent notice also increments the settings revision. Keep only
// the typed amounts when the event and application terms are unchanged.
// Consent and submission still use the server's current revision.
export function fareBasis(c:Dashboard['config']){
 return JSON.stringify([c.name,c.date,c.place,c.cap,c.accepting,c.requireCode,c.stage,c.notice])
}

export function eligibility(d:Dashboard){
 const bills=d.taxi.settlements??(d.taxi.settlement?[d.taxi.settlement]:[])
 const claims=d.mine.filter(r=>!['rejected','cancelled'].includes(r.state))
 const used=claims.reduce((a,r)=>a+(r.state==='partial'?r.received||0:r.amount),0)
 const left=Math.max(0,d.config.cap-used)
 const pendingBills=bills.filter(bill=>bill.leader&&!claims.some(r=>r.settlement===bill.id))
 const groupAvailable=pendingBills.length>0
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
 const hasParking=claims.some(r=>r.parking)
 const hasLateParking=claims.some(r=>r.lateParking)
 const canApply=approved&&left>0&&!hasParking
 const parkingAvailable=canApply&&!claims.length&&d.config.date===ktxEvent
 const lateParkingUntil=parkingAvailable&&!d.restriction&&!d.config.accepting&&d.config.stage==='settle'&&d.config.funding&&
  d.lateParkingUntil&&d.lateParkingUntil>d.serverNow?d.lateParkingUntil:undefined
 const canInbound=canApply&&!lateParkingUntil&&!inboundTaken,canOutbound=canApply&&!lateParkingUntil&&!outboundTaken
 const canParking=parkingAvailable&&(!!lateParkingUntil||d.config.ktxMode===ktxPhotoMode)
 const complete=hasParking||inboundTaken&&outboundTaken&&!groupAvailable||!left&&claims.length>0
 return {used,left,canInbound,canOutbound,canParking,hasParking,hasLateParking,lateParkingUntil,
  canSelf:!!lateParkingUntil||canInbound||canOutbound,canGroup:canApply&&!lateParkingUntil&&groupAvailable,pendingBills,approved,complete}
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

/** Thousands separators for display. Anything that is not a plain number stays exactly as typed. */
export function formatFare(value:string){
 return /^\d+$/.test(value)?value.replace(/\B(?=(\d{3})+$)/g,','):value
}
/** Only regroup commas already present in a correctly formatted amount.
 A new or malformed separator must remain visible for the applicant to correct. */
export function typedFare(raw:string,caret:number,pasted:boolean,forwardDelete=false,previous=''):{value:string;caret:number}{
 if(!pasted&&raw.includes(',')&&(!previous.includes(',')||previous!==formatFare(previous.replaceAll(',','')))){
  return {value:raw,caret}
 }
 const digits=raw.replaceAll(',','')
 const amount=pasted&&raw.trim()?parseFare(raw):null
 if(pasted?amount===null:!/^\d+$/.test(digits))return {value:raw,caret}
 const value=formatFare(pasted?String(amount):digits)
 let left=raw.slice(0,caret).normalize('NFKC').replace(/\D/g,'').length,at=0
 while(left>0&&at<value.length)if(value[at++]!==',')left--
 // If Delete removed only a separator, advance past it rather than getting stuck.
 if(forwardDelete&&value[at]===','&&raw[caret]!==',')at++
 return {value,caret:at}
}

// Changing an input's value to add commas discards the browser's undo history.
// Keep a short history per field, grouping consecutive typing as one edit.
export function fareHistory(){
 const undo:string[]=[],redo:string[]=[]
 let current='',typing=false
 function sync(value:string){
  if(value===current)return
  undo.length=redo.length=0
  current=value
  typing=false
 }
 return {
  record(before:string,after:string,append:boolean){
   sync(before)
   if(after===before)return
   if(!typing||!append)undo.push(before)
   if(undo.length>50)undo.shift()
   redo.length=0
   current=after
   typing=append
  },
  stop(){typing=false},
  restore(value:string,forward:boolean){
   sync(value)
   typing=false
   const next=(forward?redo:undo).pop()
   if(next===undefined)return value
   const destination=forward?undo:redo
   destination.push(value)
   return current=next
  },
 }
}

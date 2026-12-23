import type {Dashboard} from './data'
import type {Reading} from './receipt-reader'

export type Fares={inbound:string;outbound:string}
// Only fares live in Ride while navigating. No photo, code or consent is retained.
export type FareDraft={rev:number;personal?:Fares;taxi?:{id:string;fares:Fares}}

export function eligibility(d:Dashboard){
 const bill=d.taxi.settlement
 const claims=d.mine.filter(r=>!['rejected','cancelled'].includes(r.state))
 const used=claims.reduce((a,r)=>a+(r.state==='partial'?r.received||0:r.amount),0)
 const left=Math.max(0,d.config.cap-used)
 const canGroup=!!bill?.leader&&!claims.some(r=>r.settlement===bill.id)
 const canSelf=!claims.some(r=>!r.settlement)
 const approved=d.enrollment.state==='approved'
 const usedCode=d.mine.some(r=>r.verifiedCode&&!r.settlement&&!r.byMail)
 const needCode=!!d.config.requireCode&&!approved&&(!d.taxi.verified||usedCode)
 return {left,canGroup,canSelf,approved,needCode,usedCode,complete:!canSelf&&!canGroup||!left&&claims.length>0}
}
export function parseFare(value:string){
 const s=value.trim().normalize('NFKC').replace(/원$/,'').trim()
 if(!value.trim())return 0
 if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s))return null
 const n=Number(s.replaceAll(',',''))
 return n>1000000?null:n
}
export function normalizeCode(value:string){
 return value.normalize('NFKC').replace(/[\s-]/g,'').toUpperCase()
}
// Only suggest a single clear total. The applicant still chooses a direction and can edit it.
export function suggestedFare(items:Reading[]){
 if(items.length!==1||items[0].flags.length||items[0].amounts.length!==1)return 0
 const n=items[0].amounts[0]
 return Number.isInteger(n)&&n>0&&n<=1000000?n:0
}

export type PayoutInput={bank:string;holder:string;account:string;collect:true;version:'next-v1'|'split-v1'|'balance-v1';share:true}
export const payoutWindow=24*60*60*1000
export const splitPayoutLimit=3 // Existing split-v1 consent only.

// A targeted renewal requires fresh balance consent even on older tabs.
export const renewalRequired=`EXISTS(SELECT 1 FROM match_events e WHERE e.ref=r.id AND e.student=r.student
 AND e.kind='payoutRenewal' AND e.donor IS NULL)`

// Only an explicitly enabled claim can take a pledge without an immediate
// account grant. This flag is never permission to access a bank account.
export const confirmationEligible=`(r.payout IS NULL AND r.heldAccount IS NULL AND r.payoutUntil IS NULL
 AND EXISTS(SELECT 1 FROM match_events flag WHERE flag.ref=r.id AND flag.kind='confirmationEnabled'
 AND flag.student=r.student AND flag.donor IS NULL))`

function validName(v:string,max:number){
 const name=v.trim()
 return name.length>0&&name.length<=max&&/[가-힣a-z]/i.test(name)&&
  !/[^가-힣a-z0-9 .()&·'-]/i.test(v)&&!/\d{7}/.test(name)
}
export const validBank=(v:string)=>validName(v,24)
export const validHolder=(v:string)=>validName(v,32)
export const validAccount=(v:string)=>v.length<=40&&/^\d{7,20}$/.test(v.replace(/[- ]/g,''))

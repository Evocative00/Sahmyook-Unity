/** One allocation per photo, in attachment order. A transit screenshot can cover both directions. */
export type ReceiptAllocation={inbound:number;outbound:number}
export type ReceiptAmount=ReceiptAllocation&{detected?:number;mismatch?:true;unverified?:true}
type Direction=keyof ReceiptAllocation
type Receipt={kind:'other'}|{kind:'kakao';direction:Direction}|{kind:'ktx';direction:Direction;amount:number}|
 {kind:'parking';amount:number}|({kind:'transit'|'coach'}&ReceiptAllocation)
type Result={items:ReceiptAmount[]}|{error:string}
const directions=['inbound','outbound'] as const
const valid=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=1000000
const invalid={error:'각 영수증에 해당하는 금액을 원 단위로 입력해 주세요.'}
const incorrect={error:'영수증별 금액과 오는 길·귀갓길 합계가 일치하지 않아요. 금액과 방향을 확인해 주세요.'}

// null means that the amount can be freely allocated to this photo.
function fixed(r:Receipt,d:Direction):number|null{
 switch(r.kind){
  case 'ktx':return r.direction===d?r.amount:0
  case 'parking':return d==='outbound'?r.amount:0
  case 'coach':case 'transit':return r[d]
  case 'kakao':return r.direction===d?null:0
  case 'other':return null
 }
}

/** Ordinary form: ask only where the two receipts could both cover the same amount. */
export function sharedDirections(receipts:Receipt[],totals:ReceiptAllocation){
 return directions.filter(d=>totals[d]>0&&receipts.length===2&&receipts.every(r=>fixed(r,d)===null))
}

export function ordinaryAmounts(receipts:Receipt[],totals:ReceiptAllocation,first:Partial<ReceiptAllocation>){
 const shared=sharedDirections(receipts,totals)
 if(!shared.length)return checkReceiptAmounts(undefined,receipts,totals)
 const items=[{inbound:0,outbound:0},{inbound:0,outbound:0}]
 for(const d of directions){
  if(shared.includes(d)){
   const n=first[d]
   if(!valid(n)||n>totals[d])return {error:'첫 번째 영수증 금액을 방향별 합계 이내로 입력해 주세요. 해당 금액이 없다면 0을 입력하세요.'}
   items[0][d]=n
   items[1][d]=totals[d]-n
  }else if(totals[d]){
   items[fixed(receipts[0],d)===null?0:1][d]=totals[d]
  }
 }
 return checkReceiptAmounts(items,receipts,totals)
}

/** Validate against server-checked receipts and full expenses, before applying the subsidy cap.
 * Older clients sent only direction totals. Infer deterministic splits and flag any ambiguity
 * for manual review instead of guessing a payment amount or counting either payment twice. */
export function checkReceiptAmounts(raw:unknown,receipts:Receipt[],totals:ReceiptAllocation):Result{
 if(receipts.length<1||receipts.length>2||!directions.every(d=>valid(totals[d]))||!totals.inbound&&!totals.outbound)return invalid
 const items:ReceiptAmount[]=receipts.map(()=>({inbound:0,outbound:0}))
 if(raw===undefined){
  for(const d of directions){
   const open:ReceiptAmount[]=[]
   let rest=totals[d]
   for(const [i,r] of receipts.entries()){
    const known=fixed(r,d)
    if(known===null)open.push(items[i])
    else{items[i][d]=known;rest-=known}
   }
   if(rest<0||rest&&!open.length)return incorrect
   if(rest&&open.length===2)for(const item of open)item.unverified=true
   else if(rest)open[0][d]=rest
  }
 }else{
  if(!Array.isArray(raw)||raw.length!==receipts.length)return invalid
  for(const [i,entry] of raw.entries()){
   if(!entry||typeof entry!=='object'||Array.isArray(entry)||Object.keys(entry).some(k=>!['inbound','outbound','detected'].includes(k)))return invalid
   const {inbound,outbound,detected}=entry
   if(!valid(inbound)||!valid(outbound))return invalid
   items[i]={inbound,outbound}
   if(detected!==undefined){
    if(!Number.isSafeInteger(detected)||detected<=0||detected>2000000)return invalid
    items[i].detected=detected
    if(detected!==inbound+outbound)items[i].mismatch=true
   }
   for(const d of directions){
    const known=fixed(receipts[i],d)
    if(known!==null&&items[i][d]!==known)return incorrect
   }
  }
  if(directions.some(d=>items.reduce((sum,item)=>sum+item[d],0)!==totals[d]))return incorrect
 }
 if(items.some(i=>!i.unverified&&!i.inbound&&!i.outbound))return {error:'각 영수증에 실제로 낸 금액을 입력해 주세요. 신청하지 않는 사진은 삭제해 주세요.'}
 return {items}
}

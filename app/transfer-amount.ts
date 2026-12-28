type Share={id:string;amount:number}
export type TransferQuote=Share & {limit:number}

export function transferQuote(id:string,amount:unknown,limit:unknown):TransferQuote|undefined{
 if(!id||typeof amount!=='number'||typeof limit!=='number'||!Number.isSafeInteger(amount)||
    !Number.isSafeInteger(limit)||amount<1||amount>limit||limit>1_000_000)return
 return {id,amount,limit}
}

// Only the live checkout response can authorize an automatic first reveal.
// The dashboard must agree on both the connection and the amount.
export function exactCheckout(quote:TransferQuote,share:Share){
 return quote.id===share.id&&quote.limit===share.amount&&quote.amount===share.amount
}

// Display hint for this tab only. No account data or permission to reveal
// survives a reload. A different device can always confirm the server amount.
const key='ride:transfer-limit:v1'
let hint:TransferQuote|undefined
export function rememberLimit(quote?:TransferQuote){
 hint=quote&&quote.limit>quote.amount?quote:undefined
 try{
  if(hint)sessionStorage.setItem(key,JSON.stringify(hint))
  else sessionStorage.removeItem(key)
 }catch{/* Storage may be disabled. Keep the hint in memory for this checkout. */}
}
export function higherLimit(share:Share){
 let value=hint
 if(!value)try{
  const saved=JSON.parse(sessionStorage.getItem(key)||'null')
  if(saved?.id===share.id)value=transferQuote(saved.id,saved.amount,saved.limit)
 }catch{/* A missing hint never changes the amount or opens the account. */}
 return value?.id===share.id&&value.amount===share.amount&&value.limit>share.amount?value.limit:undefined
}

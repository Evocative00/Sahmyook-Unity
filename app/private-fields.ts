import {env} from 'cloudflare:workers'

// AES-GCM with purpose- and record-specific additional data. Keep the wire
// format of the existing payment details and operator settings unchanged.
const bytes=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const base=(v:Uint8Array)=>btoa(Array.from(v,n=>String.fromCharCode(n)).join(''))
const enc=new TextEncoder()
export const paymentReady=()=>/^[0-9a-f]{64}$/i.test(env.PAYMENT_KEY||'')
async function key(){
 if(!paymentReady())throw Error('보안 설정을 확인하세요.')
 return crypto.subtle.importKey('raw',Uint8Array.from(env.PAYMENT_KEY!.match(/../g)!,v=>parseInt(v,16)),{name:'AES-GCM'},false,['encrypt','decrypt'])
}
export async function lock(aad:string,payload:unknown){
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const buf=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(aad)},await key(),enc.encode(JSON.stringify(payload)))
 return base(iv)+'.'+base(new Uint8Array(buf))
}
export async function unlock(aad:string,text:string){
 const [iv,cipher,...extra]=text.split('.')
 if(extra.length||iv.length!==16||!cipher)throw Error('Invalid encrypted field')
 const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(iv),additionalData:enc.encode(aad)},await key(),bytes(cipher))
 return JSON.parse(new TextDecoder().decode(raw))
}

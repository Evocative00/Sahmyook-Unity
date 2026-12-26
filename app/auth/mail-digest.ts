import {env} from 'cloudflare:workers'
import {AsyncLocalStorage} from 'node:async_hooks'

// Never share a pending Web Crypto operation, secret or address across
// requests. Only the non-extractable signing key is reused within this call.
const scope=new AsyncLocalStorage<{key?:Promise<CryptoKey>}>()
const enc=new TextEncoder()
export function withMailDigests<T>(run:()=>T){
 return scope.run({},run)
}
async function signingKey(){
 const seed=await crypto.subtle.importKey('raw',Uint8Array.from(env.MAIL_KEY!.match(/../g)!,v=>parseInt(v,16)),'HKDF',false,['deriveKey'])
 return crypto.subtle.deriveKey({name:'HKDF',salt:enc.encode('samyook-mail-v1'),info:enc.encode('digest'),hash:'SHA-256'},seed,{name:'HMAC',hash:'SHA-256',length:256},false,['sign'])
}

// Preserve the existing address mapping so a second device cannot re-register an address.
export async function addressId(email:string){
 const current=scope.getStore()??{}
 const key=await (current.key??=signingKey())
 const digest=new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('address:'+email)))
 return btoa(Array.from(digest,n=>String.fromCharCode(n)).join(''))
}

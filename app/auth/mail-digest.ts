import {env} from 'cloudflare:workers'

// Preserve the existing address mapping so a second device cannot re-register an address.
export async function addressId(email:string){
 const enc=new TextEncoder()
 const seed=await crypto.subtle.importKey('raw',Uint8Array.from(env.MAIL_KEY!.match(/../g)!,v=>parseInt(v,16)),'HKDF',false,['deriveKey'])
 const key=await crypto.subtle.deriveKey({name:'HKDF',salt:enc.encode('samyook-mail-v1'),info:enc.encode('digest'),hash:'SHA-256'},seed,{name:'HMAC',hash:'SHA-256',length:256},false,['sign'])
 const digest=new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('address:'+email)))
 return btoa(Array.from(digest,n=>String.fromCharCode(n)).join(''))
}

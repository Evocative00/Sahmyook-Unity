import assert from 'node:assert/strict'
import {createHmac,hkdfSync,randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import test from 'node:test'
import {Miniflare} from 'miniflare'

// Run the real module in workerd. Only count derivations, never log inputs.
const source=stripTypeScriptTypes(readFileSync(new URL('../app/auth/mail-digest.ts',import.meta.url),'utf8'))
const runtime=JSON.parse(readFileSync(new URL('../deploy/wrangler.json',import.meta.url),'utf8'))
const probe=`
 import {addressId,withMailDigests} from './mail-digest.js'
 const derive=crypto.subtle.deriveKey.bind(crypto.subtle)
 let calls=0
 crypto.subtle.deriveKey=(...args)=>{calls++;return derive(...args)}
 export default {async fetch(request){
   const inputs=await request.json()
   const read=()=>withMailDigests(async()=>{
     const parallel=await Promise.all(inputs.map(addressId))
     const sequential=await addressId(inputs[0])
     return [...parallel,sequential]
   })
   const results=await Promise.all([read(),read()])
   return Response.json({calls,results})
 }}
`
const options=secret=>({
 compatibilityDate:runtime.compatibility_date,compatibilityFlags:runtime.compatibility_flags,
 cf:false,bindings:{MAIL_KEY:secret},
 modules:[{type:'ESModule',path:'index.js',contents:probe},{type:'ESModule',path:'mail-digest.js',contents:source}],
 outboundService:()=>{throw Error('No outbound requests allowed')}
})

test('메일 식별값은 기존과 일치하고 요청별로 한 번만 키를 만들며 교체된 키를 반영한다',async()=>{
 const first=randomBytes(32).toString('hex'),second=randomBytes(32).toString('hex')
 const mf=new Miniflare(options(first))
 async function check(secret,calls){
  const inputs=['student@example.test','pilot:school-total','mail-delivery/hold/student@example.test']
  const key=hkdfSync('sha256',Buffer.from(secret,'hex'),'samyook-mail-v1','digest',32)
  const expected=[...inputs,inputs[0]].map(input=>createHmac('sha256',key).update('address:'+input).digest('base64'))
  const response=await mf.dispatchFetch('https://mail.test/',{method:'POST',body:JSON.stringify(inputs)})
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{calls,results:[expected,expected]})
 }
 try{
  await check(first,2)
  await check(first,4)
  await mf.setOptions(options(second))
  await check(second,2)
 }finally{await mf.dispose()}
})

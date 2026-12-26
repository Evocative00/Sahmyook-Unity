import test from 'node:test'
import assert from 'node:assert/strict'
import {MailNotSentError,MailRequestError,requestPilot,requestSchoolCode} from '../app/auth/mail-request.ts'

const signup={requestType:'VERIFY_EMAIL',idToken:'fixture'}
const reset={requestType:'PASSWORD_RESET',email:'example@syuin.ac.kr'}
const limited=(seconds,body={})=>Response.json({ok:false,...body},{status:429,headers:{'Retry-After':String(seconds)}})
const burst=()=>limited(2,{retryBurst:true})
const queued=queueMs=>limited(2,{retryBurst:true,queueMs})
const signal=()=>new AbortController().signal

function simulate(t,respond){
 t.mock.timers.enable({apis:['Date','setTimeout'],now:10_000})
 t.mock.method(Math,'random',()=>0.5)
 const calls=[],waits=[]
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  calls.push([url,JSON.parse(options.body)])
  return respond(calls.length)
 })
 function advance(until){
  const delay=until-Date.now()
  waits.push(delay)
  queueMicrotask(()=>t.mock.timers.tick(delay))
 }
 return {calls,waits,advance}
}

test('발송 전 혼잡 응답만 대기 후 재요청하고 기존 가입 토큰을 유지한다',async t=>{
 const {calls,waits,advance}=simulate(t,n=>n<3?burst():Response.json({ok:true,challengeId:'test'}))
 const result=await requestSchoolCode(signup,signal(),advance)
 assert.equal(result.challengeId,'test')
 assert.deepEqual(waits,[4000,6000])
 assert.deepEqual(calls,Array(3).fill(['/api/auth-mail',signup]))
})

test('혼잡이 이어져도 재시도는 3회까지이며 사용자가 링크로 전환할 수 있다',async t=>{
 const {calls,waits,advance}=simulate(t,burst)
 await assert.rejects(requestSchoolCode(reset,signal(),advance),/Firebase 링크/)
 assert.deepEqual(waits,[4000,6000,10000])
 assert.deepEqual(calls,Array(4).fill(['/api/auth-mail',reset]))
})

test('가입용 발송 대기열은 서버가 정한 시각까지 추가 조회 없이 기다린다',async t=>{
 const {calls,waits,advance}=simulate(t,n=>n===1?queued(108_000):sent())
 const reply=await requestSchoolCode(signup,signal(),advance)
 assert.equal(reply.challengeId,'test')
 assert.deepEqual(calls,[['/api/auth-mail',signup],['/api/auth-mail',signup]])
 assert.deepEqual(waits,[108_040])
})

test('대기 중 취소한 탭에서는 재요청하지 않고 2분을 넘어가는 추가 대기는 중단한다',async t=>{
 const {calls,waits,advance}=simulate(t,()=>queued(85_000))
 const controller=new AbortController()
 await assert.rejects(requestSchoolCode(signup,controller.signal,()=>queueMicrotask(()=>controller.abort())),{name:'AbortError'})
 assert.equal(calls.length,1)
 await assert.rejects(requestSchoolCode(signup,signal(),advance),e=>e instanceof MailNotSentError&&e.retryBurst)
 assert.deepEqual(waits,[85_040])
 assert.equal(calls.length,3)
})

test('발송 전 혼잡이 아니면 대기 예약을 무시하고 비밀번호 재설정에 장기 예약을 적용하지 않는다',async t=>{
 const replies=[limited(2,{queueMs:20_000}),queued(40_000),sent(),queued(110_001),sent()]
 const {calls,waits,advance}=simulate(t,n=>replies[n-1])
 await assert.rejects(requestSchoolCode(signup,signal(),advance),e=>e instanceof MailRequestError&&!e.retryBurst)
 assert.equal(calls.length,1)
 assert.deepEqual(waits,[])
 await requestSchoolCode(reset,signal(),advance)
 await requestSchoolCode(signup,signal(),advance)
 assert.deepEqual(waits,[4000,4000])
})

test('반송 주소 안내는 가입 번호 요청에만 표시하고 자동 재시도나 기존 번호 취소를 하지 않는다',async t=>{
 const {calls,waits,advance}=simulate(t,()=>Response.json({ok:false},{status:422}))
 await assert.rejects(requestSchoolCode(signup,signal(),advance),
  e=>e instanceof MailNotSentError&&e.status===422&&e.message.includes('주소를 수정'))
 const otherError=e=>e instanceof MailRequestError&&!(e instanceof MailNotSentError)&&!e.message.includes('주소를 수정')
 await assert.rejects(requestSchoolCode(reset,signal(),advance),otherError)
 await assert.rejects(requestPilot(signup,{challengeId:'test',code:'000000'}),otherError)
 assert.equal(calls.length,3)
 assert.deepEqual(waits,[])
})

test('일반 한도, 모호한 응답, 통신 장애는 자동 재요청하지 않는다',async t=>{
 const responses=[
  ()=>limited(2),()=>limited(86400),()=>limited(60,{retryBurst:true}),
  ()=>limited(2,{retryBurst:'true'}),()=>new Response('offline',{status:502}),
  ()=>{throw Error('timeout')}
 ]
 const {calls,waits,advance}=simulate(t,n=>responses[n-1]())
 for(let n=1;n<=responses.length;n++){
  await assert.rejects(requestSchoolCode(signup,signal(),advance),error=>error instanceof MailRequestError&&!error.retryBurst)
  assert.equal(calls.length,n)
 }
 assert.deepEqual(waits,[])
})

test('인증번호 확인과 시험용 발송은 혼잡 응답을 받아도 한 번만 요청한다',async t=>{
 const {calls}=simulate(t,burst)
 const answer={challengeId:'test',code:'000000'}
 await assert.rejects(requestPilot(signup,answer),e=>e.status===429&&!e.retryBurst)
 await assert.rejects(requestPilot(signup),e=>e.status===429)
 assert.deepEqual(calls,[['/api/auth-mail/confirm',{...signup,...answer}],['/api/auth-mail',signup]])
})

test('페이지 이탈 또는 오래 잠든 탭에서는 대기 중인 발송을 중단한다',async t=>{
 const {calls}=simulate(t,burst)
 const controller=new AbortController()
 await assert.rejects(requestSchoolCode(signup,controller.signal,()=>{
  queueMicrotask(()=>controller.abort())
 }),{name:'AbortError'})
 await assert.rejects(requestSchoolCode(signup,signal(),()=>{
  queueMicrotask(()=>t.mock.timers.tick(50_000))
 }),MailRequestError)
 assert.equal(calls.length,2)
})

const gated=(siteKey='site_key-1')=>Response.json({ok:false,siteKey},{status:428})
const sent=()=>Response.json({ok:true,challengeId:'test'})

test('보안 확인을 요구한 학교 번호 요청만 한 번 증명하고 혼잡 재시도 때 새 토큰을 사용한다',async t=>{
 const replies=[sent,gated,burst,gated,sent,gated,sent]
 const {calls,waits,advance}=simulate(t,n=>replies[n-1]())
 let visits=0
 const active=signal()
 const verify=async(key,s)=>{
  assert.equal(key,'site_key-1')
  assert.equal(s,active)
  return 'proof-'+(++visits)
 }
 for(const request of [signup,signup,reset]){
  assert.equal((await requestSchoolCode(request,active,advance,verify)).challengeId,'test')
 }
 assert.equal(visits,3)
 assert.deepEqual(waits,[4000])
 assert.deepEqual(calls,[signup,signup,{...signup,turnstileToken:'proof-1'},signup,
  {...signup,turnstileToken:'proof-2'},reset,{...reset,turnstileToken:'proof-3'}].map(body=>['/api/auth-mail',body]))
})

test('토큰 거절, 잘못된 보안 응답, 발송 중지, 위젯 취소 시 이전 번호를 보존하고 추가 발송을 막는다',async t=>{
 const replies=[gated,gated,()=>gated('invalid/site'),()=>Response.json({ok:false,paused:true},{status:503}),gated,gated]
 const {calls,waits,advance}=simulate(t,n=>replies[n-1]())
 let visits=0
 const verify=async()=>{visits++;return 'proof'}
 await assert.rejects(requestSchoolCode(signup,signal(),advance,verify),MailNotSentError)
 await assert.rejects(requestSchoolCode(reset,signal(),advance,verify),MailNotSentError)
 await assert.rejects(requestSchoolCode(reset,signal(),advance,verify),e=>e instanceof MailNotSentError&&e.status===503)
 await assert.rejects(requestSchoolCode(reset,signal(),advance,async()=>{throw new MailNotSentError('취소',428)}),MailNotSentError)
 await assert.rejects(requestSchoolCode(signup,signal(),advance,async()=>''),MailNotSentError)
 assert.equal(visits,1)
 assert.equal(calls.length,6)
 assert.deepEqual(waits,[])
})

test('보안 확인 도중 화면을 닫으면 이후 토큰이 도착해도 발송하지 않고 번호 확인에는 위젯을 띄우지 않는다',async t=>{
 const {calls,advance}=simulate(t,()=>gated())
 const controller=new AbortController()
 await assert.rejects(requestSchoolCode(signup,controller.signal,advance,async()=>{
  controller.abort()
  return 'late-proof'
 }),{name:'AbortError'})
 const answer={challengeId:'test',code:'000000'}
 await assert.rejects(requestPilot(reset,answer,{signal:signal(),verify:async()=>assert.fail()}),MailRequestError)
 assert.deepEqual(calls,[['/api/auth-mail',signup],['/api/auth-mail/confirm',{...reset,...answer}]])
})

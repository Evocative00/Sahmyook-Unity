import test from 'node:test'
import assert from 'node:assert/strict'
import {watchMailDelivery} from '../app/auth/mail-delivery-status.ts'

const challenge='00000000-0000-4000-8000-000000000001'
const verify='VERIFY_EMAIL'
function simulate(t,reply){
 t.mock.timers.enable({apis:['Date','setTimeout'],now:10_000})
 const calls=[],failures=[],blocks=[],start=Date.now()
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  calls.push({url,options,elapsed:Date.now()-start})
  return reply(calls.length)
 })
 const watch=(pilot,type,lifetime=300_000)=>watchMailDelivery(pilot,type,challenge,Date.now()+lifetime,blocked=>{
  failures.push(Date.now()-start)
  blocks.push(blocked)
 })
 const tick=async ms=>{
  t.mock.timers.tick(ms)
  await new Promise(resolve=>setImmediate(resolve))
 }
 return {calls,failures,blocks,watch,tick}
}

test('영구 반송일 때만 번호 재발송을 막고 일시 장애와 구버전 응답은 복구 경로를 유지한다',async t=>{
 const replies=[{blocked:true},{failed:true,blocked:true},{failed:true},{failed:true,blocked:false},{failed:true,blocked:'true'}]
 const {blocks,calls,watch,tick}=simulate(t,n=>Response.json(replies[n-1]))
 watch('school',verify)
 await tick(4000)
 assert.deepEqual(blocks,[])
 await tick(8000)
 assert.deepEqual(blocks,[true])
 for(let n=0;n<3;n++){
  watch('school',verify)
  await tick(4000)
 }
 assert.deepEqual(blocks,[true,false,false,false])
 assert.equal(calls.length,5)
})

test('학교 가입 확인은 인증 요청 ID만 보내며 반송이 확인되면 한 번 안내하고 멈춘다',async t=>{
 const {calls,failures,watch,tick}=simulate(t,n=>Response.json({failed:n===2}))
 watch('school',verify)
 await tick(4000)
 assert.deepEqual(failures,[])
 await tick(8000)
 await tick(300_000)
 assert.deepEqual(calls.map(c=>c.elapsed),[4000,12000])
 assert.deepEqual(failures,[12000])
 for(const {url,options} of calls){
  assert.equal(url,'/api/auth-mail/status')
  assert.equal(options.method,'POST')
  assert.equal(options.credentials,'omit')
  assert.equal(options.redirect,'error')
  assert.equal(options.cache,'no-store')
  assert.deepEqual(JSON.parse(options.body),{challengeId:challenge})
 }
})

test('비밀번호 재설정·테스트 발송·만료된 번호는 조회하지 않는다',async t=>{
 const {calls,failures,watch,tick}=simulate(t,()=>Response.json({failed:true}))
 watch('school','PASSWORD_RESET')
 for(const pilot of ['code','link',undefined])watch(pilot,verify)
 watch('school',verify,0)
 watch('school',verify,3000)
 await tick(4000)
 await tick(300_000)
 assert.deepEqual(calls,[])
 assert.deepEqual(failures,[])
})

test('조회 오류는 발송 실패로 간주하지 않고 첫 1분 이후에는 드물게 조회한다',async t=>{
 const {calls,failures,watch,tick}=simulate(t,n=>{
  if(n===1)throw Error('offline')
  if(n===2)return Response.json({failed:true},{status:503})
  if(n===3)return new Response('bad response')
  if(n===4)return Response.json({failed:'true'})
  return Response.json({failed:false})
 })
 watch('school',verify)
 for(let n=0;n<305;n++)await tick(1000)
 assert.deepEqual(calls.map(c=>c.elapsed/1000),[4,12,25,40,55,95,155,215,275])
 assert.deepEqual(failures,[])
})

test('주소 수정·재발송으로 화면을 떠나면 이전 조회를 중단하고 늦은 결과를 무시한다',async t=>{
 let finish
 const {calls,failures,watch,tick}=simulate(t,()=>new Promise(resolve=>{finish=resolve}))
 const stop=watch('school',verify)
 await tick(4000)
 stop()
 assert(calls[0].options.signal.aborted)
 finish(Response.json({failed:true}))
 await tick(300_000)
 assert.equal(calls.length,1)
 assert.deepEqual(failures,[])
})

test('기한이 지난 탭이 다시 열려도 이전 인증번호를 조회하지 않는다',async t=>{
 const {calls,watch,tick}=simulate(t,()=>Response.json({failed:false}))
 watch('school',verify)
 await tick(320_000)
 assert.deepEqual(calls,[])
})

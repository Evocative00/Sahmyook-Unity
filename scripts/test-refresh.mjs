import assert from 'node:assert/strict'
import test from 'node:test'
import {hasLiveActivity,refreshDelay,refreshGate} from '../app/refresh-policy.ts'

const idle={page:'home',operator:false,active:false,notifications:false,hidden:false,loading:false}
const delay=overrides=>refreshDelay({...idle,...overrides})
const active=overrides=>hasLiveActivity({mine:[],giving:[],enrollment:{state:'none'},taxi:{current:null},...overrides})

test('일반 화면은 분당 한 번, 참여 화면과 최초 조회 재시도는 15초마다 확인한다',()=>{
 for(const page of ['home','guide','login'])assert.equal(delay({page}),60000)
 for(const page of ['give','taxi','me','funding','apply'])assert.equal(delay({page}),15000)
 assert.equal(delay({loading:true}),15000)
 assert.equal(delay({operator:true}),5000)
})

test('가입 중에는 1분마다 갱신하고 증빙 검토나 알림 대기 중에는 15초 간격을 유지한다',()=>{
 const verify={page:'verify'}
 assert.equal(delay(verify),60000)
 assert.equal(delay({...verify,hidden:true}),0)
 assert.equal(delay({...verify,loading:true}),15000)
 assert.equal(delay({...verify,notifications:true}),15000)
 const reviewing=active({enrollment:{state:'pending'}})
 assert.equal(delay({...verify,active:reviewing}),15000)
 assert.equal(delay({...verify,active:reviewing,hidden:true}),15000)
})

test('활동 없는 숨김 탭만 멈추고 진행 건, 탭 알림, 운영자 갱신은 유지한다',()=>{
 for(const page of ['home','guide','give','me','taxi'])assert.equal(delay({hidden:true,page}),0)
 assert.equal(delay({hidden:true,active:true}),15000)
 assert.equal(delay({hidden:true,notifications:true}),15000)
 assert.equal(delay({hidden:true,operator:true}),5000)
})

test('학적 심사, 합승, 후원 대기, 분할 송금과 분쟁을 활동으로 분류한다',()=>{
 assert.equal(active({enrollment:{state:'pending'}}),true)
 assert.equal(active({taxi:{current:{team:1}}}),true)
 for(const state of ['pending','ready','offered','authorized','sent','hold']){
  assert.equal(active({mine:[{state}]}),true)
  assert.equal(active({mine:[{state:'done',parts:[{state}]}]}),true)
  assert.equal(active({giving:[{state}]}),true)
 }
 for(const state of ['open','review'])assert.equal(active({disputes:[{state}]}),true)
})

test('종료된 기록과 로그인 상태만으로는 일반 화면을 자주 조회하지 않는다',()=>{
 const completed=['rejected','done','cancelled','partial'].map(state=>({state}))
 assert.equal(active({mine:completed,giving:completed,mail:{verified:true},enrollment:{state:'approved'},disputes:[{state:'paid'}]}),false)
})

test('같은 시점에 겹친 타이머와 수동 조회는 결과를 공유하고 완료 뒤에는 새로 읽는다',async()=>{
 const gate=refreshGate()
 let calls=0
 const get=async()=>++calls
 assert.deepEqual(await Promise.all([gate.request(get),gate.request(get),gate.request(get)]),[1,1,1])
 assert.equal(await gate.request(get),2)
})

test('쓰기와 계정 변경 시 이전 요청을 취소하며 늦은 응답이 새 요청을 지우지 않는다',async()=>{
 const gate=refreshGate()
 let prior,finish,resolveNew
 const old=gate.request(signal=>{prior=signal;return new Promise(resolve=>{finish=resolve})})
 gate.cancel()
 assert.equal(prior.aborted,true)
 const fresh=gate.request(()=>new Promise(resolve=>{resolveNew=resolve}))
 finish('stale')
 await old
 assert.equal(gate.request(async()=>'unexpected'),fresh)
 resolveNew('new')
 assert.equal(await fresh,'new')
})

test('통신 오류 뒤 다시 시도할 수 있다',async()=>{
 const gate=refreshGate()
 await assert.rejects(gate.request(async()=>{throw Error('offline')}),/offline/)
 assert.equal(await gate.request(async()=>'recovered'),'recovered')
})

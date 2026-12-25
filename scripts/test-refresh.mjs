import assert from 'node:assert/strict'
import {publicFundingCache} from '../app/public-funding.ts'
import {supportContact} from '../app/support-contact.ts'
import test from 'node:test'
import {isReadProblem,missingPage,problemText,readProblem,unknownResult} from '../app/read-problem.ts'
import {hasLiveActivity,isPublicSummaryPage,refreshDelay,refreshGate} from '../app/refresh-policy.ts'

const idle={page:'home',operator:false,active:false,notifications:false,hidden:false,loading:false}

test('운영자 연락처 중 검증한 1:1 링크·메일·전화만 클릭할 수 있다',()=>{
 const link='https://open.kakao.com/o/sDemo123'
 assert.deepEqual(supportContact(' '+link+' '),{kind:'chat',value:link,href:link})
 assert.equal(supportContact('desk@example.test').href,'mailto:desk@example.test')
 assert.equal(supportContact('02-000-0000').href,'tel:020000000')
 assert.equal(supportContact('안내 데스크').kind,'text')
 assert.equal(supportContact('').kind,'empty')
 for(const value of [link+'?key=demo',link+'#extra',link+'/other',link.replace('/sD','/gD'),
  link.replace('https:','http:'),link.replace('.com/','.com.example/'),link.replace('.com/','.com@example/'),
  'javascript:alert(1)','//example.test',link+'\n','abc'.repeat(40)]){
  assert.equal(supportContact(value).kind,'invalid')
  assert.equal(supportContact(value).href,undefined)
 }
})

test('공개 금액·건수만 10초 미만 보관하고, 변경 후 늦은 결과와 오류는 재사용하지 않는다',async()=>{
 let now=1,calls=0
 const cache=publicFundingCache(()=>now)
 const load=async()=>({stats:{done:++calls},fundingBoard:{waiting:[]},mine:['private']})
 const first=await cache.read(load)
 assert.deepEqual(Object.keys(first).sort(),['fundingBoard','stats'])
 now+=9999
 assert.equal(await cache.read(load),first)
 now++
 assert.equal((await cache.read(load)).stats.done,2)
 cache.clear()
 let release
 const late=cache.read(()=>new Promise(resolve=>{release=resolve}))
 cache.clear()
 release(first)
 await late
 await assert.rejects(cache.read(async()=>{throw Error('query')}))
 assert.equal((await cache.read(load)).stats.done,3)
})

test('공개 집계를 읽는 중 후원이나 수동 새로고침을 요청하면 최신 조회가 우선한다',async()=>{
 const gate=refreshGate()
 let signal,finish
 const display=gate.request(s=>{signal=s;return new Promise(resolve=>{finish=resolve})},true)
 assert.equal(gate.request(async()=>0,true),display)
 const fresh=gate.request(async()=>2)
 assert.equal(signal.aborted,true)
 assert.equal(gate.request(async()=>0,true),fresh)
 finish(1)
 assert.equal(await fresh,2)
 await display
})
const delay=overrides=>refreshDelay({...idle,...overrides})
const active=overrides=>hasLiveActivity({mine:[],giving:[],enrollment:{state:'none'},taxi:{current:null},...overrides})

test('홈과 금액대별 현황에서만 공개 집계를 사용한다',()=>{
 for(const page of ['home','funding'])assert.equal(isPublicSummaryPage(page),true)
 for(const page of ['guide','login','verify','give','taxi','me','apply','admin','practice','','unknown']){
  assert.equal(isPublicSummaryPage(page),false)
 }
})

test('일반 화면은 분당 한 번, 참여 화면과 최초 조회 재시도는 15초마다 확인한다',()=>{
 for(const page of ['home','guide','login'])assert.equal(delay({page}),60000)
 for(const page of ['give','taxi','me','funding','apply'])assert.equal(delay({page}),15000)
 assert.equal(delay({loading:true}),15000)
 assert.equal(delay({operator:true}),5000)
})

test('보이는 가입 화면은 1분마다 갱신하고 증빙 검토나 알림 대기 중에는 15초마다 확인한다',()=>{
 const verify={page:'verify'}
 assert.equal(delay(verify),60000)
 assert.equal(delay({...verify,hidden:true}),0)
 assert.equal(delay({...verify,loading:true}),15000)
 assert.equal(delay({...verify,notifications:true}),15000)
 const reviewing=active({enrollment:{state:'pending'}})
 assert.equal(delay({...verify,active:reviewing}),15000)
 assert.equal(delay({...verify,active:reviewing,hidden:true}),0)
})

test('알림을 끈 일반 탭을 숨기면 진행 건이나 최초 조회 재시도가 있어도 정기 갱신을 멈춘다',()=>{
 for(const page of ['home','guide','login','verify','give','me','taxi','funding','apply']){
  assert.equal(delay({hidden:true,page}),0)
  assert.equal(delay({hidden:true,page,active:true}),0)
  assert.equal(delay({hidden:true,page,loading:true}),0)
  assert.equal(delay({hidden:false,page,active:true}),15000)
 }
})

test('숨김 탭에서도 브라우저 알림은 15초, 운영자는 5초마다 갱신한다',()=>{
 assert.equal(delay({hidden:true,notifications:true}),15000)
 assert.equal(delay({hidden:true,notifications:true,active:true}),15000)
 assert.equal(delay({hidden:true,operator:true}),5000)
 assert.equal(delay({hidden:true,operator:true,notifications:true,active:true}),5000)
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

test('불러오기 실패는 원인을 넘겨짚지 않고 알린다',()=>{
 assert.match(readProblem(0,true).help,/네트워크 연결을 확인/)
 assert.match(readProblem(0,false).title,/인터넷 연결이 원활하지 않아요/)
 // An answer arrived, so the connection works whatever the browser says.
 assert.equal(readProblem(500,false),readProblem(503,true))
 assert.match(readProblem(429,true).title,/요청이 많아/)
 for(const status of [0,401,404,429,500,503]){
  const text=problemText(readProblem(status,true))
  assert.doesNotMatch(text,/\d/);assert.equal(isReadProblem(text),true)
 }
 assert.equal(isReadProblem(unknownResult),false)
})
test('없는 주소만 안내하고 기존 주소는 그대로 연다',()=>{
 for(const page of ['home','verify','login','apply','give','funding','taxi','guide','me','admin','_=_',''])assert.equal(missingPage(page),false,page)
 for(const page of ['nope','apply/x','homes'])assert.equal(missingPage(page),true,page)
})

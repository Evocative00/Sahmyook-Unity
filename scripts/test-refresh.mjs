import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {donorSummaryQuery,fundingSummary} from '../app/funding-summary.ts'
import {publicFundingCache} from '../app/public-funding.ts'
import {supportContact} from '../app/support-contact.ts'
import test from 'node:test'
import {hasLiveActivity,isPublicSummaryPage,readScope,refreshDelay,refreshGate} from '../app/refresh-policy.ts'

const idle={page:'home',operator:false,active:false,notifications:false,hidden:false,loading:false}

test('개인 후원 기록은 같은 학생의 왕복을 한 명으로 세며 다른 후원자와 수령 전 금액은 제외한다',t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 db.exec(`
  CREATE TABLE requests (id TEXT,student TEXT,donor TEXT,state TEXT,amount INTEGER);
  CREATE TABLE parts (parent TEXT,donor TEXT,state TEXT,amount INTEGER);
  CREATE TABLE match_events (donor TEXT,kind TEXT);
  INSERT INTO match_events VALUES ('a','matched'),('a','expired'),('b','matched');
  INSERT INTO requests VALUES ('1','student1','a','done',1000),('2','student1',NULL,'done',3000),
   ('3','student2',NULL,'done',4000),('4','student3',NULL,'ready',5000);
  INSERT INTO parts VALUES ('2','a','done',2000),('2','b','done',1000),
   ('3','a','done',4000),('4','a','sent',3000),('4','a','unconfirmed',2000);
 `)
 const read=key=>({...db.prepare(donorSummaryQuery).get(key,key,key)})
 assert.deepEqual(read('a'),{version:1,confirmed:7000,students:2})
 assert.deepEqual(read('b'),{version:1,confirmed:1000,students:1})
 assert.deepEqual(read('c'),{version:0,confirmed:0,students:0})
})

function fundingFixture(t){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const read=()=>fundingSummary({prepare:query=>({all:()=>({results:db.prepare(query).all()})})})
 db.exec(`
  CREATE TABLE requests (id TEXT,student TEXT,state TEXT,amount INTEGER,received INTEGER,settlement TEXT DEFAULT NULL,
    payout TEXT,heldAccount TEXT,payoutUntil INTEGER,donor TEXT,changed INTEGER,scan TEXT);
  CREATE TABLE parts (parent TEXT,state TEXT,amount INTEGER,id TEXT,donor TEXT,changed INTEGER,reportedAt INTEGER,transferExpiresAt INTEGER);
  CREATE TABLE transfer_timeouts (parent TEXT,lateAt INTEGER,lateClosedAt INTEGER,id TEXT);
  CREATE TABLE disputes (ref TEXT,role TEXT,state TEXT,closed INTEGER);
  CREATE TABLE match_events (ref TEXT,kind TEXT,student TEXT,donor TEXT);
  CREATE TABLE student_mail (student TEXT,account TEXT,school INTEGER,code TEXT);
  CREATE TABLE enrollments (student TEXT,kind TEXT,state TEXT,hint TEXT);
  CREATE TABLE taxi_settlements (id TEXT,leader TEXT,confirmed INTEGER);
  CREATE TABLE taxi_passengers (student TEXT,settlement TEXT);
  INSERT INTO student_mail VALUES ('student-a','account',1,'mail');
  INSERT INTO enrollments VALUES ('student-a','student','approved','suwings-auto');
  INSERT INTO requests(id,student,state,amount,received) VALUES
    ('1','archived:1','done',10000,0),('2','other','pending',777,0),
    ('3','other','rejected',777,0),('4','other','cancelled',777,0);
 `)
 return {db,read}
}

test('제한 중에는 다른 신청의 신규 매칭 잔액만 제외하고 기존 송금은 보존한다',async t=>{
 const {db,read}=fundingFixture(t)
 db.exec(`
  INSERT INTO requests(id,student,state,amount,received,scan) VALUES
   ('5','student-a','rejected',3000,0,'[{"restriction":{"active":true}}]'),('6','student-a','ready',5000,0,NULL);
  INSERT INTO parts(parent,state,amount,id,donor,changed) VALUES ('6','sent',1500,'p1','d1',1);
 `)
 const limited=await read()
 assert.equal(limited.fundingImpact.needed,0)
 assert.equal(limited.fundingImpact.reserved,1500)
 db.exec("UPDATE requests SET scan='[{\"restriction\":{\"active\":false}}]' WHERE id='5'")
 assert.equal((await read()).fundingImpact.needed,3500)
})

test('이번 행사 후원 현황은 신청자를 중복 없이 세고, 승인·수령·연결·추가 필요액을 구분한다',async t=>{
 const {db,read}=fundingFixture(t)
 const baseline=await read()
 assert.equal(baseline.instantWaiting,0)
 assert.equal(baseline.verifiedMembers,1)
 assert.deepEqual(baseline.fundingImpact,{approved:0,confirmed:0,reserved:0,needed:0,instantAmount:0,confirmAmount:0,applicants:0,supported:0,waiting:0})
 assert.equal(baseline.stats.total,10000)
 db.exec(`
  INSERT INTO student_mail VALUES ('alumni-b','other',0,'other-mail');
  INSERT INTO requests(id,student,state,amount,received) VALUES
   ('5','student-a','done',3000,0),('6','student-a','ready',5000,1000),
   ('7','student-b','done',1000,0),('8','student-b','done',2000,0);
  INSERT INTO parts(parent,state,amount,id,donor,changed) VALUES ('6','done',1000,'p1','d1',1),('6','sent',1500,'p2','d2',2);
 `)
 const mixed=await read()
 assert.equal(mixed.verifiedMembers,2)
 const summary={approved:11000,confirmed:7000,reserved:1500,needed:2500,instantAmount:0,confirmAmount:0,applicants:2,supported:1,waiting:1}
 assert.deepEqual(mixed.fundingImpact,{...summary,reported:1500})
 assert.doesNotMatch(JSON.stringify(mixed),/student-|archived:|account|mail/)
 db.exec("UPDATE parts SET state='hold' WHERE state='sent'")
 assert.deepEqual((await read()).fundingImpact,{...summary,needed:0,waiting:0})
 db.exec("UPDATE parts SET state='unconfirmed' WHERE state='hold'")
 assert.deepEqual((await read()).fundingImpact,{...summary,reserved:0})
 db.exec("UPDATE enrollments SET state='rejected'")
 assert.deepEqual((await read()).fundingImpact,{...summary,needed:0,waiting:0,reserved:0})
 db.exec("UPDATE requests SET state='partial' WHERE id='6'; DELETE FROM parts WHERE state='unconfirmed'")
 assert.deepEqual((await read()).fundingImpact,{...summary,needed:0,waiting:0,reserved:0})
})

test('송금 알림은 정상 연결별로 집계하고 지연·신고·충돌·종료 후 제보는 제외한다',async t=>{
 const {db,read}=fundingFixture(t)
 db.exec(`
  INSERT INTO requests(id,student,state,amount,received,donor,changed) VALUES
   ('direct','student-a','sent',3000,0,'d1',1),('split','student-a','ready',11500,1000,NULL,1),
   ('old','archived:p','sent',9000,0,'d2',1);
  INSERT INTO parts VALUES
   ('split','done',1000,'paid','a',1,1,2),('split','sent',5000,'current','b',2,1,2),
   ('split','sent',2000,'late','c',2,2,2),('split','overdue',1000,'overdue','d',1,NULL,1),
   ('split','hold',1000,'hold','e',1,1,2),('split','sent',1500,'conflict','f',1,1,2);
  INSERT INTO disputes VALUES ('conflict','student','open',0);
 `)
 const check=async amount=>{
  const {fundingImpact:impact,stats}=await read()
  assert.deepEqual([impact.approved,impact.confirmed,impact.supported,impact.reserved,impact.reported||0,impact.autoClosed||0],
   [14500,1000,0,13500,amount,0])
  assert.equal(stats.total,11000)
 }
 await check(8000)
 db.exec("INSERT INTO transfer_timeouts VALUES ('split',1,0,'earlier')")
 await check(3000)
 db.exec("UPDATE transfer_timeouts SET lateClosedAt=2; INSERT INTO disputes VALUES ('direct','donor','review',0)")
 await check(5000)
 db.exec("INSERT INTO transfer_timeouts VALUES ('split',0,0,'current')")
 await check(0)
})

test('자동 미확인 마감은 후원 진행액에만 남고 재검토·수동 마감·수령 시 중복 합산하지 않는다',async t=>{
 const {db,read}=fundingFixture(t)
 db.exec(`
  INSERT INTO requests(id,student,state,amount,received) VALUES
   ('direct','student-a','unconfirmed',3000,0),('split','student-a','unconfirmed',6000,1000);
  INSERT INTO parts(parent,state,amount,id) VALUES ('split','done',1000,'paid'),('split','unconfirmed',5000,'closed');
  INSERT INTO disputes VALUES ('direct','auto','unconfirmed',1),('closed','auto','unconfirmed',2);
 `)
 const check=async (closed,received=1000)=>{
  const {fundingImpact:i,stats}=await read()
  assert.deepEqual([i.approved,i.confirmed,i.reported||0,i.autoClosed||0,i.needed,i.supported],[9000,received,0,closed,0,0])
  assert.equal(stats.total,10000+received)
 }
 await check(0)
 db.exec("INSERT INTO match_events(ref,kind) VALUES ('direct','receiptClosed'),('closed','receiptClosed'),('closed','receiptClosed')")
 await check(8000)
 db.exec("UPDATE parts SET state='hold' WHERE id='closed'; INSERT INTO disputes VALUES ('closed','operator','review',0)")
 await check(3000)
 db.exec("UPDATE parts SET state='unconfirmed' WHERE id='closed'; UPDATE disputes SET state='unconfirmed',closed=3 WHERE closed=0")
 await check(3000)
 db.exec("UPDATE requests SET state='done' WHERE id='direct'")
 await check(0,4000)
})

test('즉시 연결 건수는 같은 학생의 별도 신청을 구분하고, 유효한 동의와 잔액이 있는 신청만 센다',async t=>{
 const {db,read}=fundingFixture(t)
 db.exec(`
  INSERT INTO requests(id,student,state,amount,received) VALUES
   ('a','student-a','ready',5000,0),('b','student-a','ready',7000,0),
   ('c','student-a','ready',1000,0),('d','student-a','pending',1000,0);
  INSERT INTO parts(parent,state,amount) VALUES ('a','authorized',2000),('c','authorized',1000);
 `)
 const baseline=await read()
 assert.equal(baseline.instantWaiting,0)
 assert.equal(baseline.stats.waiting,2)
 assert.equal(baseline.fundingImpact.waiting,1)
 db.exec("UPDATE requests SET payout='private-grant',payoutUntil=(unixepoch()+60)*1000")
 const active=await read()
 assert.deepEqual(active,{...baseline,instantWaiting:2,fundingImpact:{...baseline.fundingImpact,instantAmount:10000}})
 assert.doesNotMatch(JSON.stringify(active),/private-grant|payout|student-a|heldAccount/)
 const check=async (count,available,awaiting)=>{
  const {instantWaiting,fundingImpact:{needed,instantAmount}}=await read()
  assert.deepEqual([instantWaiting,instantAmount,needed-instantAmount],[count,available,awaiting])
 }
 db.exec("UPDATE requests SET heldAccount='manual' WHERE id='a'")
 await check(1,7000,3000)
 db.exec("UPDATE requests SET payoutUntil=unixepoch()*1000 WHERE id='b'")
 await check(0,0,10000)
 db.exec("UPDATE requests SET heldAccount=NULL,payoutUntil=(unixepoch()+60)*1000; UPDATE parts SET state='hold' WHERE parent='a'")
 await check(1,7000,0)
 db.exec("INSERT INTO transfer_timeouts VALUES ('b',1,0,'other')")
 await check(0,0,0)
 db.exec("DELETE FROM transfer_timeouts; UPDATE enrollments SET state='rejected'")
 await check(0,0,0)
})

test('학생 확인 후 후원 가능액은 대상 신청의 남은 금액만 집계하고 즉시·재등록 대기액과 겹치지 않는다',async t=>{
 const {db,read}=fundingFixture(t)
 db.exec(`
  INSERT INTO requests(id,student,state,amount,received) VALUES
   ('a','student-a','ready',5000,0),('b','student-a','ready',7000,0),('c','student-a','ready',3000,0);
  INSERT INTO parts(parent,state,amount) VALUES ('a','offered',2000);
  UPDATE requests SET payout='grant',payoutUntil=(unixepoch()+60)*1000 WHERE id='b';
  INSERT INTO match_events VALUES
   ('a','confirmationEnabled','student-a',NULL),('b','confirmationEnabled','student-a',NULL),
   ('c','confirmationEnabled','student-b',NULL),('c','confirmationEnabled','student-a','donor');
 `)
 const check=async (instant,manual,account)=>{
  const summary=await read()
  const {needed,instantAmount,confirmAmount}=summary.fundingImpact
  assert.deepEqual([instantAmount,confirmAmount,needed-instantAmount-confirmAmount],[instant,manual,account])
  assert.doesNotMatch(JSON.stringify(summary),/student-|grant|confirmationEnabled|donor/)
 }
 await check(7000,3000,3000)
 db.exec("UPDATE requests SET heldAccount='held' WHERE id='a'")
 await check(7000,0,6000)
 db.exec("UPDATE requests SET heldAccount=NULL; UPDATE parts SET state='hold'")
 await check(7000,0,3000)
 db.exec("UPDATE parts SET state='offered',amount=5000; UPDATE requests SET payoutUntil=unixepoch()*1000 WHERE id='b'")
 await check(0,0,10000)
 db.exec("DELETE FROM parts; DELETE FROM match_events WHERE ref='a'")
 await check(0,0,15000)
})

test('가입·로그인·안내 간 조회만 공유하고, 홈·신청 전환 때 이전 응답을 버린다',async()=>{
 for(const next of ['home','apply','give','me','taxi','funding']){
  const gate=refreshGate()
  let signal,finish
  const first=gate.request(s=>{signal=s;return new Promise(resolve=>{finish=resolve})},readScope('login'))
  for(const page of ['login','verify','guide']){
   assert.equal(readScope(page),'access')
   assert.equal(gate.request(async()=>0,readScope(page)),first)
  }
  assert.equal(await gate.request(async()=>2,readScope(next)),2)
  assert(signal.aborted)
  finish(1)
  await first
 }
})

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
 const load=async()=>({stats:{done:++calls},fundingBoard:{waiting:[]},verifiedMembers:calls,mine:['private']})
 const first=await cache.read(load)
 assert.deepEqual(Object.keys(first).sort(),['fundingBoard','stats','verifiedMembers'])
 assert.equal(first.verifiedMembers,1)
 now+=9999
 assert.equal(await cache.read(load),first)
 now++
 assert.equal((await cache.read(load)).stats.done,2)
 assert.equal((await cache.read(load)).verifiedMembers,2)
 cache.clear()
 let release
 const late=cache.read(()=>new Promise(resolve=>{release=resolve}))
 cache.clear()
 release(first)
 await late
 await assert.rejects(cache.read(async()=>{throw Error('query')}))
 assert.equal((await cache.read(load)).stats.done,3)
 for(const instantWaiting of [0,2]){
  cache.clear()
  const fundingImpact={needed:10000,instantAmount:instantWaiting?7000:0,confirmAmount:3000}
  const summary=await cache.read(async()=>({...first,instantWaiting,fundingImpact,payout:'private'}))
  assert.deepEqual(summary,{...first,instantWaiting,fundingImpact})
  assert.deepEqual(await cache.read(load),summary)
 }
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

import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {fareCriteria,noPromise,operation,taxiRoles} from '../app/policy.ts'
import {privacySections,retention} from '../app/privacy.ts'
import {noticesFor,reportFor,splitExample} from '../app/public-feed.ts'
import {empty,photoNotice} from '../app/data.ts'
import {eventNote,homeGuide} from '../app/home-guide.ts'

const none={notice:'',urgent:'',urgentId:''}
test('공지는 서버 설정에 있는 것만, 긴급 공지를 먼저 보여준다',()=>{
 assert.deepEqual(noticesFor(none,'home'),[])
 assert.deepEqual(noticesFor({...none,notice:'  '},'home'),[])
 const both={notice:'일정 안내',urgent:'장소 변경',urgentId:'a'}
 assert.deepEqual(noticesFor(both,'home').map(n=>n.level),['urgent','info'])
 assert.deepEqual(noticesFor(both,'apply').map(n=>n.level),['urgent'],'첫 화면 공지는 홈에만 표시한다')
 assert.notEqual(noticesFor({...both,urgentId:'b'},'home')[0].id,'a','내용이 바뀌면 다른 공지로 다룬다')
 for(const n of noticesFor(both,'home'))assert.deepEqual(Object.keys(n).sort(),['body','id','level'],'서버에 없는 제목과 시각을 만들지 않는다')
})
test('서버가 정산 완료를 알려 주기 전에는 최종 결과와 분담 예시를 띄우지 않는다',()=>{
 for(const stage of ['settle','closed'])assert.equal(reportFor({...empty,config:{...empty.config,stage}}),null)
 assert.equal(splitExample(),null)
})
test('신청 기준은 설정값을 쓰고 없는 마감 시각을 적지 않는다',()=>{
 const rows=Object.fromEntries(fareCriteria({cap:70000},'신청 마감'))
 assert.equal(rows['접수 상태'],'신청 마감')
 assert.match(rows['1인 최대 한도'],/70,000원/)
 assert.match(Object.fromEntries(fareCriteria({cap:0},''))['1인 최대 한도'],/추후 공지/)
 assert.doesNotMatch(JSON.stringify([fareCriteria({cap:0},''),taxiRoles,operation]),/\d{1,2}:\d{2}|\d+일 이내|23시/)
 assert.ok(operation.some(([,text])=>text===noPromise))
})
test('개인정보 안내는 항목별로 나누고 원문을 모두 담는다',()=>{
 const text=privacySections.flatMap(([,lines])=>lines).join(' ')
 assert.ok(text.includes(photoNotice))
 for(const word of ['Firebase Authentication','Resend','SU-WINGs','R2','엑셀','최대 7일','최대 30일','동의를 거부할 수 있으며'])assert.ok(text.includes(word),word)
 assert.equal(new Set(privacySections.map(([title])=>title)).size,privacySections.length)
 assert.doesNotMatch(JSON.stringify(retention),/행사 종료 즉시|자동으로 삭제/)
})
test('후원·정산과 행사 종료를 최종 정산 완료로 표현하지 않는다',()=>{
 const person={alumni:false,access:{},extra:false,donation:{}}
 for(const stage of ['settle','closed'])for(const progress of [0,3]){
  const g=homeGuide({...empty,config:{...empty.config,stage},stats:{waiting:0,progress,done:1,total:1},mail:{open:true,verified:false,apiKey:'x'}},stage==='closed'?'ended':'unknown',person)
  assert.doesNotMatch(JSON.stringify(g),/정산이 완료|정산을 마쳤|완전히 종료/)
  if(stage==='settle')assert.deepEqual(g.actions.map(([href])=>href),['#login','#me'])
  if(stage==='closed'&&progress)assert.match(g.lead,/남은 송금과 수령 확인/)
 }
})
test('미리보기 예시는 서비스 코드에서 불러오지 않는다',()=>{
 for(const file of ['Ride','Taxi','NoticeBar','FinalResult'])assert.doesNotMatch(readFileSync(new URL('../app/'+file+'.tsx',import.meta.url),'utf8'),/preview\//)
})
test('행사 안내 문구는 아직 없는 신청이나 이미 마친 인증을 말하지 않는다',()=>{
 const zero={waiting:0,progress:0,done:0,total:0},used={...zero,waiting:1}
 const note=(config,stats=zero,shut='unknown',approved=false)=>eventNote({config:{...empty.config,date:'2026-12-28',...config},stats},shut,approved)
 assert.doesNotMatch(note({stage:'pre'},zero,'before'),/기존 신청/)
 assert.doesNotMatch(note({stage:'event'}),/기존 신청/,'당일 접수를 열기 전')
 assert.doesNotMatch(note({stage:'pre',funding:1},zero,'before'),/이미 접수된/)
 assert.match(note({stage:'settle',funding:1},used),/이미 접수된/)
 assert.match(note({stage:'settle'},used),/기존 신청/)
 assert.match(note({stage:'closed'},zero,'ended'),/기존 신청/)
 assert.match(note({accepting:1}),/재학 인증을 마친 뒤/)
 assert.doesNotMatch(note({accepting:1},zero,'unknown',true),/인증을 마친 뒤/)
})

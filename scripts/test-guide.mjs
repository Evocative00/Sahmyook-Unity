import assert from 'node:assert/strict'
import test from 'node:test'
import {closedIntake,dDay,koreaDay,longDate,shortDate,untilMidnight} from '../app/event-status.ts'
import {homeGuide,openTrips,statsView} from '../app/home-guide.ts'
import {faq,faqGroups} from '../app/faq.ts'

const stats={waiting:0,progress:0,done:0,total:0}
const intake=(config={},changes={})=>closedIntake({
 config:{stage:'pre',date:'2026-12-28',...config},stats,serverNow:Date.parse('2026-12-27T23:59:59+09:00'),...changes
})

test('시작 전과 마감은 행사 자료로 확실할 때만 구분한다',()=>{
 assert.equal(intake(),'before')
 assert.equal(intake({stage:'closed'}),'ended')
 assert.equal(intake({date:''}),'unknown')
 assert.equal(intake({},{serverNow:Date.parse('2026-12-28T00:00:00+09:00')}),'unknown')
 for(const stage of ['event','return','settle'])assert.equal(intake({stage}),'unknown')
 for(const key of Object.keys(stats))assert.equal(intake({},{stats:{...stats,[key]:1}}),'unknown',key)
})

test('행사 날짜가 없으면 짧은 날짜도 비워 둔다',()=>{
 assert.equal(shortDate('2026-12-28'),'2026. 12. 28.')
 assert.equal(shortDate('2027-03-05'),'2027. 3. 5.')
 assert.equal(shortDate(''),'')
})

test('이용 안내 질문은 여섯 분야에 중복 없이 들어 있고 설정값을 답변에 반영한다',()=>{
 const entries=faq({cap:100000,responseMinutes:45})
 assert.deepEqual(Object.keys(entries),Object.keys(faqGroups))
 const rows=Object.values(entries).flat(),titles=rows.map(([title])=>title)
 assert.equal(new Set(titles).size,titles.length)
 for(const [title,answer] of rows)assert(title&&answer.length>30,title)
 for(const group of Object.values(entries))assert(group.length)
 assert.match(entries.fare[0][1],/100,000원입니다/)
 assert.match(faq({cap:0,responseMinutes:45}).fare[0][1],/행사 전에 공지합니다/)
 assert(rows.some(([,answer])=>answer.includes('45분 안에')))
})

const korea=text=>Date.parse(text+'+09:00')
test('D-Day는 한국 달력 날짜로만 계산한다',()=>{
 const on=(now,date='2026-12-28')=>dDay(date,koreaDay(korea(now)))
 assert.equal(on('2026-09-19T12:00:00'),'D-100')
 assert.equal(on('2026-11-28T12:00:00'),'D-30')
 assert.equal(on('2026-12-21T00:00:00'),'D-7')
 assert.equal(on('2026-12-27T23:59:59'),'D-1')
 assert.equal(on('2026-12-28T00:00:00'),'D-DAY')
 assert.equal(on('2026-12-28T23:59:59'),'D-DAY')
 assert.equal(on('2026-12-29T00:00:00'),'')
 for(const date of ['','2026-13-45','2026-02-30','12/28/2026','2026-12-28T10:00:00','soon'])
  assert.equal(on('2026-12-25T12:00:00',date),'',date)
 assert.equal(on('2026-12-25T12:00:00','2026-12-27T16:00:00Z'),'D-3')
 assert.equal(untilMidnight(korea('2026-12-27T23:59:00')),60000)
 assert.equal(untilMidnight(korea('2026-12-27T00:00:00')),86400000)
 assert.equal(longDate('2026-12-28'),'2026년 12월 28일 (월)')
 for(const date of ['','2026-13-45']){assert.equal(longDate(date),'추후 공지');assert.equal(shortDate(date),'')}
})

const person={alumni:false,access:{approved:false,complete:false,canSelf:false,canGroup:false},
 donation:{pending:0,blocked:null,reason:'',limit:3}}
const guideFor=(config,{stats={waiting:0,progress:0,done:0,total:0},shut='unknown',who={},...rest}={})=>{
 const data={serverNow:1000,mine:[],mail:{open:false,verified:false},enrollment:{state:'none'},taxi:{slots:[],current:null},
  ...rest,stats,config:{stage:'pre',accepting:0,funding:0,...config}}
 const {headline,lead,actions}=homeGuide(data,shut,{...person,...who})
 return {headline,lead,links:actions.map(([href])=>href),labels:actions.map(([,label])=>label),hints:actions.map(([,,hint])=>hint)}
}
const slot={id:'a',state:'open',opensAt:1,closesAt:5000,departure:6000}
test('홈 버튼은 단계가 아니라 서버의 접수 상태를 따른다',()=>{
 const flags=[0,1].flatMap(accepting=>[0,1].map(funding=>({accepting,funding})))
 for(const stage of ['pre','event','return','settle','closed','weird',undefined])for(const flag of flags){
  const g=guideFor({stage,...flag},{mail:{open:true,verified:false}})
  assert.equal(g.headline.length,2);assert.equal(g.labels.length,2)
  assert.notEqual(g.links[0],g.links[1])
  if(!flag.accepting)assert.ok(!g.labels.some(v=>v.includes('교통비 신청하기')),stage)
  if(!flag.funding)assert.ok(!g.labels.includes('교통비 후원하기'),stage)
 }
 const open={mail:{open:true,verified:false}}
 assert.deepEqual(guideFor({},open).labels,['학생 사전 인증하기','후원 방법 알아보기'])
 assert.deepEqual(guideFor({funding:1},open).labels,['학생 사전 인증하기','교통비 후원하기'])
 assert.deepEqual(guideFor({stage:'event',accepting:1,funding:1},open).labels,['교통비 신청하기','교통비 후원하기'])
 assert.equal(guideFor({stage:'event'}).lead,'현재 교통비 신청을 준비하고 있어요.')
 assert.equal(guideFor({stage:'event'},{stats:{waiting:1,progress:0,done:0,total:0}}).lead,'지금은 새 교통비 신청을 받지 않아요.')
 assert.equal(guideFor({stage:'settle',funding:1}).links[0],'#give')
 assert.equal(guideFor({stage:'settle'}).links[0],'#me')
 assert.deepEqual(guideFor({stage:'closed'}).labels,['이용 내역 확인하기','운영진 문의하기'])
})
test('인증을 마쳤거나 신청이 끝난 학생에게 같은 일을 다시 권하지 않는다',()=>{
 const approved={mail:{open:true,verified:true},enrollment:{state:'approved'},who:{access:{...person.access,approved:true,canSelf:true}}}
 const pre=guideFor({},approved)
 assert.match(pre.lead,/재학 인증을 완료했어요/);assert.ok(!pre.links.includes('#verify'))
 const done=guideFor({stage:'event',accepting:1,funding:1},{...approved,who:{access:{...person.access,approved:true,complete:true}}})
 assert.equal(done.links[0],'#me');assert.ok(!done.links.includes('#apply'))
})
test('택시 모집은 실제 열린 회차가 있을 때만 권한다',()=>{
 const at={stage:'return',accepting:1,funding:1}
 assert.equal(openTrips({serverNow:1000,taxi:{slots:[slot,{...slot,state:'paused'},{...slot,opensAt:2000},{...slot,closesAt:900}]}}),1)
 assert.deepEqual(guideFor(at,{taxi:{slots:[slot],current:null}}).labels,['택시 동행 찾기','귀갓길 교통비 신청하기'])
 const none=guideFor(at)
 assert.equal(none.links[0],'#apply');assert.equal(none.hints[1],'현재 모집 중인 택시 동행이 없어요')
 assert.equal(guideFor(at,{taxi:{slots:[],current:{destination:'역',team:2}}}).labels[0],'내 택시 동행 확인하기')
})
test('지원 현황은 시작 전, 진행, 결과, 누락을 구분한다',()=>{
 const zero={waiting:0,progress:0,done:0,total:0}
 const view=(config,stats=zero,shut='unknown')=>statsView({config:{stage:'pre',accepting:0,funding:0,...config},stats},shut)
 assert.equal(view({},zero,'before'),'soon')
 assert.equal(view({funding:1},zero,'before'),'live')
 assert.equal(view({},{...zero,waiting:1},'before'),'live')
 assert.equal(view({stage:'event',accepting:1}),'live')
 assert.equal(view({stage:'settle'},{...zero,done:3,total:9000}),'live')
 assert.equal(view({stage:'closed'},{...zero,done:3,total:9000},'ended'),'result')
 assert.equal(view({stage:'closed'},{...zero,progress:1},'ended'),'live')
 assert.equal(view({},{waiting:0},'before'),'missing')
})

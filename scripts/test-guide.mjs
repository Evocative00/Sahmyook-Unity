import assert from 'node:assert/strict'
import test from 'node:test'
import {closedIntake,shortDate} from '../app/event-status.ts'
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

import test from 'node:test'
import assert from 'node:assert/strict'
import {classifyWithNames,campusNames} from '../app/campus-names.ts'
import monitor,{collect} from '../worker/monitor.ts'
import {activity,bucketStart,healthIssues,hour,period,sumMetric} from '../app/health.ts'

const now=Date.UTC(2026,11,26,5,3,40)
const scriptName='samyook-donghaeng'
const sample=(outcome,status=200,wallTime=3,cpuTime=1)=>({scriptName,outcome,cpuTime,wallTime,
 event:{get request(){throw Error('must not access request')},response:{status}},
 get logs(){throw Error('must not read logs')},get exceptions(){throw Error('no exceptions')}})
const rows=[
 sample('ok'),sample('ok',401),sample('ok',429),sample('ok',503,3000,4),
 sample('exception',500),sample('exceededCpu',503),sample('exceededMemory',500),
 {scriptName:'other',event:{request:{}},outcome:'ok',cpuTime:3,wallTime:3}, {scriptName,outcome:'ok',event:{cron:'*/5 * * * *'}}
]
test('private monitor counts only bounded numeric metrics, not input values, and never double-counts 1102 as 5xx',async()=>{
 const chart=activity(collect(rows,now),now)
 assert.equal(chart.length,12)
 assert.deepEqual(chart.at(-1),{start:bucketStart(now),cpu:10,requests:7,errors:4,limits:2,slow:1,signup:0,auto:0,manual:0})
 const writes=[]
 const db={prepare:()=>({bind:(...values)=>values}),batch:async batch=>writes.push(...batch)}
 await monitor.tail(rows,{DB:db})
 assert.equal(writes.length,5)
 for(const [key,hits,expires] of writes){
  assert.match(key,/^ops:v1:\d+:(requests|cpu|errors|limits|slow)$/)
  assert(hits>=1&&Number.isSafeInteger(hits))
  assert(expires>Date.now()&&expires<=Date.now()+hour+period)
 }
 assert(!('fetch' in monitor))
 assert.equal(sumMetric(activity(collect(rows,now),now+hour),'requests'),0)
})
test('resource exhaustion, repeated faults and enrollment review thresholds use recent intervals',()=>{
 const h={chart:activity(collect(rows,now),now),checked:now}
 const issues=()=>healthIssues(h,undefined,now)
 assert.deepEqual([...issues().keys()],['limits'])
 const current=h.chart.at(-1)
 Object.assign(current,{errors:5,manual:5,auto:10,slow:5,requests:50})
 assert.deepEqual([...issues().keys()],['limits','errors','slow','review'])
 Object.assign(current,{requests:51,auto:11})
 assert.deepEqual([...issues().keys()],['limits','errors'])
 h.chart=activity(collect(rows,now),now+period*3)
 assert.equal(issues().size,0)
})
test('mail rules distinguish missing samples from actual faults',()=>{
 assert.equal(healthIssues(undefined,undefined,now).size,0)
 const mail={used:80,limit:100,signupUsed:70,signupLimit:90,queued:30,pausedUntil:now+1,delivery:{last24h:{delivered:24,bounced:1}}}
 assert.deepEqual([...healthIssues(undefined,mail,now).keys()],['provider','bounce','quota','queued'])
})
test('additional campus labels only match the approved phrase in full',()=>{
 const names=campusNames(['삼육대학교 후문 회차장','Sahmyook University East Gate Plaza'])
 assert(names)
 assert.equal(classifyWithNames('삼육대학교후문회차장',names).state,'campus')
 assert.equal(classifyWithNames('SAHMYOOK UNIVERSITY EAST GATE PLAZA',names).state,'campus')
 assert.equal(classifyWithNames('삼육대학교후문회차장 맞은편',names).state,'near')
 assert.equal(classifyWithNames('삼육대학교후문회차장',[]).state,'near')
 for(const name of ['삼육대학교병원','삼육대학교 후문 맞은편','삼육대학교 후문 아파트','다른대학','삼육대 010-1234-1234','후문'])assert.equal(campusNames([name]),null)
})

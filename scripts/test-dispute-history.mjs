import test from 'node:test'
import assert from 'node:assert/strict'
import {buildDisputeHistory} from '../app/dispute-history-server.ts'
import {historyIndex,previousCases} from '../app/dispute-history.ts'

const report=(id,at,released=0,options={})=>({
 id,ref:id,parent:'request',student:'applicant',donor:'sponsor',at,released,...options
})
const match=(ref,at,options={})=>report(null,at,0,{ref,...options})
const view=(rows,options={})=>{
 const cases=rows.filter(row=>row.id).map(({id,ref,at,released})=>({
  id,ref,opened:at,closed:released,reviewed:released?at+1:0,
  role:'student',state:released?'released':'open',...options[id]
 }))
 const history=buildDisputeHistory(rows)
 const index=historyIndex(cases,history)
 return (id,role='student')=>previousCases(index,index.byId.get(id),role)
}

test('separate parties, deleted parts and split gifts only count one new connection per release',()=>{
 const rows=[match('before',9),report('prior',3,10),match('parallel',10),
  match('new',12,{parent:null,donor:'other'}),match('split',14,{donor:'third'}),
  report('next',17,0,{ref:'new',donor:'other'}),match('otherRequest',20,{student:'other-student',parent:'new-request'}),
  report('donation',25,0,{ref:'otherRequest',student:'other-student',parent:'new-request'})]
 const history=buildDisputeHistory([...rows].reverse())
 const first=role=>history[role].find(group=>group.ids.includes('prior'))
 assert.deepEqual(first('student').rematches,[{caseId:'prior',ref:'new',at:12}])
 assert.deepEqual(first('donor').rematches,[{caseId:'prior',ref:'otherRequest',at:20}])
 assert(!JSON.stringify(history).includes('applicant'))
 assert(!JSON.stringify(history).includes('sponsor'))
 const previous=view(rows)
 assert.equal(previous('next')[0].rematch.ref,'new')
 assert.deepEqual(previous('next','donor'),[])
 assert.equal(previous('donation','donor')[0].rematch.ref,'otherRequest')
 assert.deepEqual(previous('donation'),[])
})

test('a student needs a matching application, not just a subsequent donation or release',()=>{
 const rows=[report('prior',1,4),match('prior',5),match('unmapped',6,{parent:null}),
  match('other',7,{parent:'different'}),report('latest',9,0,{parent:'different'})]
 assert.deepEqual(buildDisputeHistory(rows).student[0].rematches,[])
 assert.equal(view(rows)('latest').length,1)
 assert.equal(view(rows)('latest')[0].rematch,undefined)
})

test('one match cannot satisfy two releases, duplicate events and future activity are ignored',()=>{
 const rows=[report('first',1,3),report('second',2,4),match('a',5),match('a',5),
  report('now',6),match('b',7),report('future',9)]
 const before=view(rows)('now')
 assert.deepEqual(before.map(row=>row.first.id),['second','first'])
 assert.deepEqual(before.map(row=>row.rematch?.ref),[undefined,'a'])
 for(const role of ['student','donor']){
  assert.deepEqual(buildDisputeHistory(rows)[role][0].rematches.map(row=>row.ref),['a','b'])
 }
})

test('exclude current connection and administrative events, keep original reporter on review',()=>{
 const rows=[report('auto',1),report('unopened',2),report('old',3),
  report('review',5,7,{ref:'old'}),match('next',8),report('next',9),
  report('again',10,0,{ref:'next'})]
 const previous=view(rows,{
  auto:{role:'auto',automatic:1,state:'unconfirmed'},unopened:{role:'operator',state:'released'},
  old:{role:'donor',state:'unconfirmed'},review:{role:'operator'},again:{role:'operator'}
 })
 assert.deepEqual(previous('review'),[])
 const results=previous('again')
 assert.equal(results.length,1)
 assert.equal(results[0].first.role,'donor')
 assert.equal(results[0].last.id,'review')
 assert.equal(results[0].rematch.ref,'next')
 assert.equal(previousCases(historyIndex([]),{id:'unknown'},'student'),null)
})

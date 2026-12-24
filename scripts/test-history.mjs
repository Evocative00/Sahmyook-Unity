import test from 'node:test'
import assert from 'node:assert/strict'
import {states} from '../app/data.ts'
import {amountLabel,recordStatus,taxiStatus,todos} from '../app/record-status.ts'
import {faq,faqLinks} from '../app/faq.ts'

const row=(state,more={})=>({id:'A',created:1,changed:1,state,amount:10000,rev:1,inbound:10000,outbound:0,parts:[],...more})
const part=(state,more={})=>row(state,{parent:'S',...more})
const board=more=>({mine:[],giving:[],disputes:[],serverNow:1,mail:{verified:true,school:true},enrollment:{state:'approved'},taxi:{slots:[],current:null,settlement:null},...more})

test('모든 서버 상태에 학생·후원자 문구가 있다',()=>{
 for(const state of Object.keys(states))for(const student of [true,false]){
  const s=recordStatus(row(state),{student})
  assert.ok(s.label&&s.title,state)
 }
})
test('수령이 확인된 건만 완료로 보인다',()=>{
 for(const state of [...Object.keys(states),'mystery'])for(const student of [true,false]){
  const s=recordStatus(student?row(state):part(state),{student})
  assert.equal(s.tone==='done',state==='done',state)
  if(state!=='done')assert.doesNotMatch(s.label,/완료/,state)
 }
 assert.equal(recordStatus(row('mystery'),{student:true}).tone,'end')
})
test('일부만 받은 신청은 완료가 아니다',()=>{
 const s=recordStatus(row('ready',{received:10000,remaining:20000,parts:[part('done')]}),{student:true})
 assert.match(s.label,/일부 수령/);assert.equal(s.tone,'wait')
})
test('금액 이름은 상태를 따른다',()=>{
 assert.equal(amountLabel(row('done'),true),'신청 금액')
 assert.equal(amountLabel(part('sent'),false),'송금을 알린 금액')
 assert.equal(amountLabel(part('offered'),false),'배정된 후원 금액')
 assert.equal(amountLabel(part('done'),false),'수령 확인 금액')
})
test('본인이 할 일이 있을 때만 확인이 필요하다고 알린다',()=>{
 const of=more=>todos(board(more)).map(t=>t.label)
 assert.deepEqual(of({mine:[row('pending')],giving:[part('offered'),part('sent'),part('done')]}),[])
 assert.deepEqual(of({mine:[row('ready',{parts:[part('offered'),part('sent'),part('authorized')]})]}),['동의 필요','수령 확인 필요'])
 assert.deepEqual(of({giving:[part('authorized')]}),['송금 필요'])
 assert.deepEqual(of({giving:[part('authorized',{paused:true})]}),[])
 assert.deepEqual(of({mine:[row('mystery')]}),[])
})
test('신고는 답변이 빠진 사람에게만 알린다',()=>{
 const c={id:'D',ref:'A',amount:1,state:'review',mine:'donor',studentAnswer:'',donorAnswer:''}
 assert.equal(todos(board({disputes:[c]})).length,1)
 assert.equal(todos(board({disputes:[{...c,donorAnswer:'x'}]})).length,0)
 assert.equal(todos(board({disputes:[{...c,state:'closed'}]})).length,0)
})
test('동승자에게 대표자의 단계를 요구하지 않는다',()=>{
 const t={size:3,present:3,arrived:1,hasLeader:true}
 assert.equal(taxiStatus({...t,leader:true},false).tone,'act')
 assert.equal(taxiStatus({...t,leader:false},false).tone,'wait')
 assert.equal(taxiStatus({...t,size:1},true).tone,'end')
})
test('도움말 링크는 실제 질문을 연다',()=>{
 const titles=Object.values(faq({cap:30000,contact:''})).flat().map(([title])=>title)
 for(const title of Object.values(faqLinks))assert.equal(titles.filter(t=>t===title).length,1,title)
})

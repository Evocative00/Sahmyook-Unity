import test from 'node:test'
import assert from 'node:assert/strict'
import {bounceRate} from '../app/auth/bounce-rate.ts'

test('전달·반송 결과가 없으면 반송률을 0%로 표시하지 않는다',()=>{
 assert.deepEqual(bounceRate({delivered:0,bounced:0}),{total:0,warning:false,label:'집계 전'})
 assert.deepEqual(bounceRate({delivered:3,bounced:0}),{total:3,warning:false,label:'0%'})
})

test('학교 메일 반송률은 전달 완료와 반송만 분모에 넣는다',()=>{
 assert.deepEqual(bounceRate({delivered:3,bounced:2,suppressed:2,failed:4,pending:5}),
  {total:5,warning:true,label:'40%'})
 assert.deepEqual(bounceRate({delivered:29,bounced:4}),{total:33,warning:true,label:'12.12%'})
})

test('4% 경고 경계는 반올림 전의 반송 건수로 결정한다',()=>{
 assert.deepEqual(bounceRate({delivered:24,bounced:1}),{total:25,warning:true,label:'4%'})
 assert.deepEqual(bounceRate({delivered:25,bounced:1}),{total:26,warning:false,label:'3.85%'})
 assert.deepEqual(bounceRate({delivered:961,bounced:40}),{total:1001,warning:false,label:'4% 미만'})
})

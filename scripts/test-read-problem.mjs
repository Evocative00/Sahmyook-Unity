import test from 'node:test'
import assert from 'node:assert/strict'
import {readProblem} from '../app/read-problem.ts'

test('조회 실패 시 연결 상태와 서버 응답에 맞춰 원인을 안내한다',()=>{
 assert.match(readProblem(0,false).help,/Wi-Fi/)
 assert.match(readProblem(0,true).title,/연결이 원활하지/)
 assert.match(readProblem(429,true).title,/요청이 많아요/)
 assert.match(readProblem(503,true).title,/불러오지 못했어요/)
 assert.deepEqual(readProblem(200,true),readProblem(500,true))
})

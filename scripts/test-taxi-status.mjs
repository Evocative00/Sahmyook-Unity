import assert from 'node:assert/strict'
import test from 'node:test'
import {taxiStatus} from '../app/taxi-status.ts'

const party={size:3,present:1,arrived:0,hasLeader:true,leader:false}
test('혼자일 때는 모집 상태에 따라 일행 대기와 대체 귀가 안내를 구분한다',()=>{
 const alone={...party,size:1,arrived:1,hasLeader:false}
 assert.equal(taxiStatus(alone,false).label,'일행 기다리는 중')
 assert.equal(taxiStatus(alone,true).label,'일행 없음')
})
test('본인 도착 표시와 취소에 맞춰 집결 안내가 바뀐다',()=>{
 const before=taxiStatus(party,false)
 assert.equal(before.label,'집결 대기')
 assert.match(before.title,/확인 코드와 조 번호/)
 assert.equal(taxiStatus({...party,present:2,arrived:1},false).label,'일행 도착 대기')
 assert.equal(taxiStatus({...party,leader:true},false).label,'집결 대기')
})
test('모집 마감과 관계없이 전원 도착 후에만 대표와 일행에게 서로 다른 안내를 한다',()=>{
 for(const closed of [false,true]){
  const here={...party,arrived:1,present:party.size}
  assert.equal(taxiStatus({...here,hasLeader:false},closed).label,'대표 선정 필요')
  assert.equal(taxiStatus({...here,leader:true},closed).label,'출발 확정 필요')
  assert.equal(taxiStatus(here,closed).label,'출발 확정 대기')
  assert.equal(taxiStatus({...here,leader:true,present:2},closed).label,'일행 도착 대기')
 }
})

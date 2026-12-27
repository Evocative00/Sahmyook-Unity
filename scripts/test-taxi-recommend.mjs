import assert from 'node:assert/strict'
import test from 'node:test'
import {availableChoice,rankDepartures} from '../app/taxi-rooms.ts'

const when=3000
const trip=(id,departure,sizes,other={})=>({id,destination:'태릉입구역',direction:'inbound',state:'open',departure,
 rooms:sizes.map((size,i)=>({size,team:i+1})),...other})

test('여석 있는 방의 출발 순서, 같은 시간의 1인 대기 우선, 원본 보존',()=>{
 const slots=[trip('empty',3500,[]),trip('later',5000,[1]),trip('near',4000,[2,3,4]),trip('solo',4000,[2,1,1,3])]
 const snapshot=structuredClone(slots)
 const sorted=rankDepartures(slots,when)
 assert.deepEqual(sorted.map(t=>t.slot.id),['solo','near','later','empty'])
 assert.deepEqual(sorted.map(t=>t.rooms.map(r=>r.team)),[[2,3,4,1],[2,1],[1],[]])
 assert.deepEqual(slots,snapshot)
})

test('모집 전·마감·중지 및 가득 찬 방에는 추천·참여 불가',()=>{
 const closed=[trip('early',5000,[1],{opensAt:3001}),trip('past',3000,[1]),trip('cutoff',5000,[1],{closesAt:3000}),trip('off',4500,[1],{state:'paused'})]
 assert.ok(rankDepartures([...closed,trip('full',4000,[4,0])],when).every(t=>!t.rooms.length))
 for(const slot of closed){
  assert.equal(availableChoice(closed,{trip:slot.id,mode:'create'},when),undefined)
  assert.equal(availableChoice(closed,{trip:slot.id,mode:'join',team:1},when),undefined)
 }
})

test('선택한 방에만 참여하며 새로고침으로 추천이 바뀌어도 다른 방 생성·참여로 대체하지 않는다',()=>{
 const slots=[trip('chosen',5000,[1,3],{opensAt:3000}),trip('other',5000,[1,1])]
 const choice={mode:'join',trip:'chosen',team:2}
 assert.equal(availableChoice(slots,choice,when).size,3)
 slots[0].rooms[1].size=4
 assert.equal(availableChoice(slots,choice,when),undefined)
 slots[0].rooms.pop()
 assert.equal(availableChoice(slots,choice,when),undefined)
 assert.equal(availableChoice(slots,{mode:'create',trip:'chosen'},when).size,0)
 assert.equal(availableChoice(slots.slice(1),choice,when),undefined)
})

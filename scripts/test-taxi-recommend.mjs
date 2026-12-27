import assert from 'node:assert/strict'
import test from 'node:test'
import {availableChoice,phase,rankDepartures,flexible,hhmm,timeChoices} from '../app/taxi-rooms.ts'
import {changeDirection,ms as kst,nextDraft,recommended} from '../app/taxi-schedule.ts'

const when=3000
const trip=(id,departure,sizes,other={})=>({id,destination:'태릉입구역',direction:'inbound',state:'open',departure,
 rooms:sizes.map((size,i)=>({size,team:i+1})),...other})

test('방을 만들 때 한국 시간으로 같은 역과 방향의 열린 일정 안에서만 분 단위로 고른다',()=>{
 const at=t=>kst('2026-12-28T'+t)
 const slot=(id,end,extra={})=>trip(id,at(end),[],{direction:'outbound',opensAt:at('18:00'),selfService:true,closesAt:at(end)-600000,...extra})
 const early=slot('ABCDEF123456','22:00'),late=slot('123456ABCDEF','23:15')
 const occupied=slot(late.id+'_111111111111','22:32',{rooms:[{team:1,size:2}]})
 const all=[late,occupied,early,slot('123456123456','23:30',{direction:'inbound'}),
  slot('000000000000','23:59',{destination:'석계역'}),slot('111111111111','23:55',{state:'paused'})]
 const choose=(v,now='18:00')=>timeChoices(all,early,at(now),v)
 const selected=choose('22:32')
 assert.equal(selected.existing,occupied)
 assert.equal(selected.source,late)
 assert.deepEqual(selected.presets,[early,late])
 assert.equal(hhmm(selected.earliest),'18:11')
 assert.equal(hhmm(selected.latest),'23:15')
 for(const v of ['18:11','21:48','22:00'])assert.equal(choose(v).source,early)
 for(const v of ['22:01','23:15'])assert.equal(choose(v).source,late)
 for(const v of ['','23:16','1:23','24:00','22:60','18:10'])assert.equal(choose(v).source,undefined)
 assert.equal(choose('22:32','22:22').source,undefined)
 assert.equal(flexible({...late,opensAt:null}),false)
 assert.equal(flexible({...late,closesAt:late.departure}),false)
})

test('총회 추천 9회차는 한국 시각 09시·18시에 열리고 각 출발 10분 전부터 참여를 막는다',()=>{
 const drafts=recommended('2026-12-28')
 assert.equal(drafts.length,9)
 for(const [direction,time,start,end] of [
  ['inbound','13:00','00:00','03:50'],
  ['outbound','22:00','09:00','12:50'],
  ['outbound','23:15','09:00','14:05']
 ]){
  const wave=drafts.filter(t=>t.direction===direction&&t.departure==='2026-12-28T'+time)
  assert.deepEqual(wave.map(t=>t.destination).sort(),['별내역','석계역','태릉입구역'])
  for(const draft of wave){
   assert.equal(draft.meeting,'')
   const opensAt=kst(draft.opensAt),closesAt=kst(draft.closesAt)
   assert.equal(opensAt,Date.parse('2026-12-28T'+start+':00Z'))
   assert.equal(closesAt,Date.parse('2026-12-28T'+end+':00Z'))
   const slot={...draft,id:'test',state:'open',departure:kst(draft.departure),opensAt,closesAt,rooms:[{team:1,size:1}]}
   for(const [now,status] of [[opensAt-1,'모집 예정'],[opensAt,'모집 중'],[closesAt-1,'모집 중'],[closesAt,'모집 마감']]){
    assert.equal(phase(slot,now),status)
    for(const choice of [{mode:'create'},{mode:'join',team:1}])
     assert.equal(!!availableChoice([slot],{trip:slot.id,...choice},now),status==='모집 중')
   }
  }
 }
})

test('관리자 입력 시 마감된 회차를 건너뛰고 방향 변경은 직접 정한 시각을 보존한다',()=>{
 const date='2026-12-28'
 const school=nextDraft(date,kst(date+'T09:00'))
 assert.equal(school.departure,date+'T13:00')
 assert.equal(school.closesAt,date+'T12:50')
 assert.deepEqual(nextDraft(date,kst(date+'T12:50')-1),school)
 const early=nextDraft(date,kst(date+'T12:50'))
 const late=nextDraft(date,kst(date+'T21:50'))
 assert.equal(early.departure,date+'T22:00')
 assert.equal(late.departure,date+'T23:15')
 assert.deepEqual(changeDirection({...school,meeting:'학교행 집결지'},'outbound'),late)
 assert.deepEqual(changeDirection(early,'inbound'),school)
 const custom={...school,departure:date+'T20:00',opensAt:date+'T15:00',closesAt:date+'T19:30'}
 assert.deepEqual(changeDirection(custom,'outbound'),{...custom,direction:'outbound'})
})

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

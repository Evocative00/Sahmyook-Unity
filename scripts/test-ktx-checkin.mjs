import test from 'node:test'
import assert from 'node:assert/strict'
import {distanceToHall,inWindow,ktxHold,ktxWindow,positionError} from '../app/ktx-checkin.ts'

const now=Date.parse('2026-12-28T15:12:10+09:00')
const here={latitude:37.643927,longitude:127.105538,accuracy:20,measuredAt:now}
test('현장 확인 시간은 한국 시간 14시 30분부터 20시 직전까지',()=>{
 const {start,end}=ktxWindow
 assert.equal(start,Date.parse('2026-12-28T05:30Z'))
 assert.equal(end,Date.parse('2026-12-28T11:00Z'))
 for(const t of [start,end-1])assert.equal(positionError({...here,measuredAt:t},t),'')
 for(const t of [start-1,end])assert.ok(!inWindow(t)&&positionError(here,t))
 assert.ok(positionError({...here,measuredAt:start-1},start))
})
test('기준점은 학교 대표점과 구분하며 정확도와 거리를 따로 검사',()=>{
 assert.equal(distanceToHall(here.latitude,here.longitude),0)
 assert.ok(distanceToHall(37.6433447,127.1088311)>290)
 assert.equal(positionError({...here,latitude:here.latitude+0.00134,accuracy:100},now),'')
 assert.match(positionError({...here,latitude:here.latitude+0.00136},now),/150m/)
 assert.match(positionError({...here,accuracy:100.1},now),/오차/)
})
test('캐시된 측정, 미래 시각, 숫자가 아닌 값과 잘못된 좌표 거부',()=>{
 for(const value of [null,{},[],false,'here',...[
  {latitude:NaN},{longitude:Infinity},{accuracy:-1},{accuracy:0},{accuracy:'5'},
  {latitude:91},{longitude:181},{latitude:String(here.latitude)},{measuredAt:null},
  {measuredAt:now-60001},{measuredAt:now+10001}
 ].map(part=>({...here,...part}))])assert.ok(positionError(value,now))
})
test('현장 확인 한 번으로 왕복을 검토하되 열차 이용 전이거나 시간 순서가 맞지 않으면 보류',()=>{
 const arrival={direction:'inbound',date:'2026-12-28',time:'13:38'}
 const departure={direction:'outbound',date:'2026-12-29',time:'10:35'}
 const later=Date.parse('2026-12-29T14:00:00+09:00')
 assert.match(ktxHold([arrival],null,now),/한 번/)
 assert.match(ktxHold([arrival],null,later),/끝났/)
 assert.equal(ktxHold([arrival],now,now),'')
 assert.match(ktxHold([arrival,departure],now,now),/지난 뒤/)
 assert.equal(ktxHold([arrival,departure],now,later),'')
 assert.match(ktxHold([{...arrival,time:'15:13'}],now,later),/늦/)
 assert.match(ktxHold([{...departure,date:arrival.date}],now,later),/빨라/)
})

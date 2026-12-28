import {test} from 'node:test'
import assert from 'node:assert/strict'
import {watchTimes} from '../app/taxi-watch-times.ts'
import {flexible,suggestedDeparture,timeChoices} from '../app/taxi-rooms.ts'
import {stationRoute} from '../app/taxi-station-choices.ts'

const at=hm=>Date.parse('2026-12-29T'+hm+':00+09:00')
const base={id:'ABCDEFGHIJKL',state:'open',direction:'outbound',destination:'태릉입구역',
 opensAt:at('00:00'),departure:at('03:10'),closesAt:at('03:00'),selfService:true,reservedStations:['태릉입구역','수원역']}
const times=(slots,now=at('02:45'),station='강남역')=>watchTimes(slots,'outbound',station,now)

test('빈자리 알림은 현재 방향의 열린 역과 출발 시간만 제시한다',()=>{
 assert.deepEqual(times([base]),[at('03:00'),at('03:05'),at('03:10')])
 assert.deepEqual(times([base],at('02:45')-1),[at('02:55'),at('03:00'),at('03:05'),at('03:10')])
 assert.deepEqual(times([base],at('02:59')),[at('03:10')])
 assert.deepEqual(times([base],at('03:00')),[])
 assert.deepEqual(times([base],at('02:45'),'수원역'),[])
 assert.deepEqual(times([base],at('02:45'),'집 앞'),[])
 for(const overrides of [{state:'paused'},{direction:'inbound'},{opensAt:at('02:46')},{reservedStations:undefined}])
  assert.deepEqual(times([{...base,...overrides}]),[])
})

test('고정 회차나 학생이 만든 방은 별도 시각을 추가하지 않고 중복 출발 시각은 합친다',()=>{
 const fixed={...base,destination:'수원역',selfService:false,departure:at('03:02'),closesAt:at('02:52')}
 const child={...base,id:base.id+'_S12345678901',destination:'강남역',departure:at('03:05'),closesAt:at('02:55')}
 assert.deepEqual(times([base,fixed],at('02:45'),'수원역'),[at('03:02')])
 assert.deepEqual(times([base,fixed],at('02:52'),'수원역'),[])
 assert.deepEqual(times([child]),[at('03:05')])
 assert.deepEqual(times([base,child]),times([base]))
})

test('상시 모집은 한국 시간 23:45에 다음 날 0시부터 열리고 알림과 출발 시간의 범위가 일치한다',()=>{
 const next=hm=>at(hm)+86400000
 const today={...base,departure:at('23:55'),closesAt:at('23:45')}
 const rolling={...today,id:'R0123456789A',opensAt:at('23:45'),closesAt:next('23:45'),departure:next('23:55')}
 const slots=[today,rolling]
 const boundary=at('23:45')
 const route=now=>stationRoute(slots,'outbound','강남역',now)
 assert.deepEqual(times(slots,boundary-1),[at('23:55')])
 assert.equal(route(boundary-1).initial,'23:55')
 assert.equal(route(boundary).initial,'00:00')
 assert.equal(route(at('23:59')).initial,'00:15')
 assert.equal(route(next('00:00')).initial,'00:15')
 assert.equal(times(slots,boundary)[0],next('00:00'))
 assert.equal(times(slots,boundary).at(-1),next('23:55'))
 assert.equal(times(slots,at('23:50'))[0],next('00:05'))
 const pick=(now,value)=>timeChoices(route(now).here,route(now).base,now,value)
 assert.equal(pick(boundary,'00:00').earliest,next('00:00'))
 assert.equal(pick(boundary,'00:00').departure,next('00:00'))
 assert.equal(pick(boundary,'00:00').source.id,rolling.id)
 assert.equal(pick(at('23:50'),'00:00').source,undefined)
 assert.equal(pick(next('03:01'),'23:55').source.id,rolling.id)
 assert.equal(pick(next('03:01'),'23:56').source,undefined)
 assert.equal(timeChoices(slots,today,boundary,'23:55').source,undefined)
 assert.equal(suggestedDeparture(today,at('04:01')),at('04:20'))
 assert.equal(suggestedDeparture(base,at('02:00')),base.departure)
 assert.equal(suggestedDeparture(rolling,next('23:44')),next('23:55'))
 const child={...rolling,id:rolling.id+'_S12345678901',destination:'강남역',departure:next('00:00'),closesAt:at('23:50')}
 assert.equal(flexible(child),true)
 assert.equal(suggestedDeparture(child,boundary),child.departure)
 assert.equal(flexible({...rolling,id:today.id}),false)
 assert.equal(flexible({...rolling,opensAt:at('23:44')}),false)
 assert.equal(flexible({...rolling,departure:next('18:10'),closesAt:next('18:00')}),false)
 assert.equal(flexible({...rolling,opensAt:at('23:45')-86400000}),false)
 assert.deepEqual(times([today,{...rolling,state:'paused'}],boundary),[])
})

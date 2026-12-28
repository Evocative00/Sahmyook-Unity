import {test} from 'node:test'
import assert from 'node:assert/strict'
import {watchTimes} from '../app/taxi-watch-times.ts'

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

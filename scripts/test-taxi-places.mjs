import assert from 'node:assert/strict'
import {test} from 'node:test'
import {inTime, looksPrivate} from '../app/taxi-places.ts'
import {fiveMinutes, hhmm, stationDepartures, timeChoices} from '../app/taxi-rooms.ts'
import {areaGroups, areasIn, directionOf, directions, otherAreas, otherDirection} from '../app/taxi-areas.ts'
import {findStation, metroStations, networkMeeting} from '../app/taxi-stations.ts'
import {catalogTime, searchStations, stationOptions, stationQuery, stationRoute} from '../app/taxi-station-choices.ts'

test('수도권 역 목록과 권역이 일치하고 역명·초성·별칭·노선을 검색한다',()=>{
 const areas=areaGroups.flatMap(g=>g.areas)
 assert.equal(metroStations.length,655)
 assert.equal(new Set(metroStations.flatMap(s=>s.lines)).size,24)
 for(const s of metroStations){
  assert.equal(findStation(s.name),s)
  assert(areas.includes(s.region),s.name)
  assert(s.district&&s.lines.length&&new Set(s.lines).size===s.lines.length)
  assert(s.name.length<=40&&networkMeeting(s.name).length<=70)
 }
 const results=(q,line)=>searchStations(metroStations,q,line).map(s=>s.name)
 assert.equal(stationQuery('03:10'),'')
 assert.equal(stationQuery('강남 오전 3시 10분'),'강남')
 assert.equal(stationQuery('2호선 강남 03:10'),'2호선 강남')
 assert.equal(results('ㅌㄹㅇㄱ')[0],'태릉입구역')
 assert.equal(results('별내')[0],'별내역')
 assert.equal(results('역삼')[0],'역삼역')
 assert.equal(results('서 울 역')[0],'서울역')
 assert.equal(results('강남')[0],'강남역')
 assert.equal(results('당고개')[0],'불암산역')
 assert(results('노원구','6호선').includes('화랑대역'))
 assert(results('gtxa').includes('운정중앙역'))
 assert.equal(results('양평역').length,2)
 assert.deepEqual(results('양평','5호선'),['양평역(5호선)'])
 assert.deepEqual(results('신촌','경의중앙선'),['신촌역(경의중앙선)'])
 assert.equal(findStation('우리집 앞'),undefined)
 assert.equal(findStation(' ㄱㄴ '),undefined)
})

test('학교행과 귀가행을 분리하고 운영자 중지·마감 시 새 역을 대신 열지 않는다',()=>{
 const t=hm=>Date.parse('2026-12-29T'+hm+':00+09:00')
 const anchor={id:'123456789ABC',destination:'태릉입구역',direction:'inbound',selfService:true,state:'open',
  opensAt:t('00:00'),departure:t('03:10'),closesAt:t('03:00'),reservedStations:['태릉입구역','수원역'],
  rooms:[{team:7,size:3}]}
 const now=t('02:00')
 const choices=(slots,leg='inbound',at=now)=>stationOptions(slots,leg,at).map(s=>s.name)
 assert.deepEqual(choices([anchor],'outbound'),[])
 assert.deepEqual(choices([anchor],'inbound',t('03:00')),[])
 assert.deepEqual(choices([{...anchor,state:'paused'}]),[])
 assert.deepEqual(choices([{...anchor,reservedStations:undefined}]),['태릉입구역'])
 assert(!choices([anchor]).includes('수원역'))
 assert.equal(stationRoute([anchor],'inbound','수원역',now).base,undefined)
 assert.equal(stationRoute([anchor],'inbound','태릉입구역',now).network,false)
 assert(choices([anchor]).includes('강남역'))
 const project=stationRoute([anchor],'inbound','강남역',now)
 assert(project.network)
 assert.equal(project.base.rooms,undefined)
 assert.equal(project.initial,'03:10')
 assert.equal(timeChoices(project.here,project.base,now,'02:10').source,undefined)
 assert.equal(timeChoices(project.here,project.base,now,'02:15').source.id,anchor.id)
 assert.equal(timeChoices(project.here,project.base,now,'03:15').source,undefined)
 const child={...anchor,id:anchor.id+'_S12345678901',destination:'강남역',rooms:[{team:3,size:1}]}
 assert(catalogTime(child))
 const again=stationRoute([anchor,child],'inbound','강남역',now)
 const atEnd=timeChoices(again.here,again.base,now,'03:10')
 assert.equal(atEnd.source.id,anchor.id)
 assert.equal(atEnd.existing.id,child.id)
 assert.equal(atEnd.existing.rooms[0].team,3)
})

test('flags addresses, phone numbers and links but not station exits', () => {
  for (const text of ['가상로 12길 34', '가상로 815', '010-0000-0000', '01000000000', 'a@example.test', '가상아파트 101호', '가상동 12번지']) assert.equal(looksPrivate(text), true, text)
  for (const text of ['종로3가역', '종로 3가역', '석계역 1번 출구', '인천터미널', '4호선 별내별가람역', '수원역 12번 출구']) assert.equal(looksPrivate(text), false, text)
})

test('offers departure times in five-minute steps inside the open range', () => {
  const at = time => Date.parse('2026-12-28T' + time + ':00+09:00'), times = (a, b) => fiveMinutes(at(a), at(b)).map(hhmm)
  assert.deepEqual(times('10:11', '10:30'), ['10:15', '10:20', '10:25', '10:30'])
  assert.deepEqual(times('12:55', '13:00'), ['12:55', '13:00'])
  assert.deepEqual(times('12:56', '12:59'), [])
  assert.deepEqual(times('13:01', '13:00'), [])
})

test('a selected 22:00 departure expires without moving the student to 23:15', () => {
  const at = time => Date.parse('2026-12-28T' + time + ':00+09:00')
  const trip = (id, departure, direction='outbound') => ({
    id, direction, destination:'석계역', state:'open', selfService:true,
    opensAt:at('18:00'), departure:at(departure), closesAt:at(departure)-600000
  })
  const slots = [trip('111111111111','23:15'),trip('222222222222','22:00'),trip('333333333333','21:59','inbound')]
  const {initial} = stationDepartures(slots,'outbound','석계역',at('21:49'))
  assert.equal(initial,'22:00')
  const now = at('21:50'), next = stationDepartures(slots,'outbound','석계역',now)
  assert.equal(next.initial,'23:15')
  assert.equal(timeChoices(slots,next.base,now,initial).source,undefined)
  assert.equal(timeChoices(slots,next.base,now,'23:15').source.id,slots[0].id)
})

test('filters by Korean time of day or an exact departure', () => {
  const at = time => Date.parse('2026-12-28T' + time + ':00+09:00')
  assert.ok(inTime(at('08:41'), 'am') && inTime(at('11:59'), 'am') && !inTime(at('12:00'), 'am'))
  assert.ok(inTime(at('12:00'), 'pm') && inTime(at('17:59'), 'pm') && !inTime(at('18:00'), 'pm'))
  assert.ok(inTime(at('18:00'), 'evening') && inTime(at('23:15'), 'evening') && !inTime(at('00:10'), 'evening'))
  assert.ok(inTime(at('22:00'), '') && inTime(at('22:00'), String(at('22:00'))) && !inTime(at('22:01'), String(at('22:00'))))
})

test('adds only a few areas under 기타 without touching the listed ones', () => {
  const listed = directions.flatMap(d => d.areas), all = areaGroups.flatMap(g => g.areas)
  assert.equal(listed.length, 27)
  assert.deepEqual(all, [...listed, ...otherAreas])
  assert.equal(new Set(all).size, all.length)
  assert.ok(otherAreas.length <= 8 && otherAreas.every(name => name.length <= 20 && directionOf(name) === otherDirection))
  assert.deepEqual(areasIn(otherDirection, [otherAreas[0], '석계']), [otherAreas[0], '석계'])
})

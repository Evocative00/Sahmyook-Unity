import assert from 'node:assert/strict'
import {test} from 'node:test'
import {inTime, looksPrivate} from '../app/taxi-places.ts'
import {fiveMinutes, hhmm} from '../app/taxi-rooms.ts'
import {areaGroups, areasIn, directionOf, directions, otherAreas, otherDirection} from '../app/taxi-areas.ts'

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

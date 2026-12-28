import assert from 'node:assert/strict'
import {test} from 'node:test'
import {meetingMap} from '../app/taxi-meeting-map.ts'
import {metroStations,networkMeeting} from '../app/taxi-stations.ts'

const inward=(destination,meeting=networkMeeting(destination))=>meetingMap({direction:'inbound',destination,meeting})
const outward=meeting=>meetingMap({direction:'outbound',destination:'가상역',meeting})
const search='https://map.kakao.com/link/search/'

test('학교행 동행에서 공개 역명과 출구만 지도에 담고 연락처와 임의 장소는 제외한다',()=>{
 for(const [name,exit] of [['태릉입구역','7'],['별내역','2'],['석계역','4'],['강남역','1-1']]){
  const result=inward(name,name+' '+exit+'번 출구 앞 (환승센터 쪽) · 010-0000-0000 · token=secret')
  assert.equal(result.primary.url,search+encodeURIComponent(name+' '+exit+'번 출구'))
  assert.notEqual(result.primary.query,result.alternate.query)
  assert(!result.label.includes('secret'))
 }
 assert.equal(inward('가상역','비공개 집결지'),undefined)
 assert.equal(inward('서울역','임의 문구 12345번 출구 010-1234-1234').primary.query,'서울역')
 assert.equal(inward('양평역(5호선)').primary.query,'영등포구 양평역 5호선 1번 출구')
 assert.equal(inward('양평역(경의중앙선)').primary.query,'양평군 양평역 경의중앙선 1번 출구')
})

test('자동 안내를 쓰는 모든 역은 기본 출구와 대체 장소를 구분한다',()=>{
 for(const station of metroStations){
  const spots=inward(station.name)
  assert(spots.station)
  assert(spots.primary.query.endsWith(' 1번 출구'))
  assert(spots.alternate.query.endsWith(' 2번 출구'))
  for(const link of [spots.primary,spots.alternate])assert.equal(link.url,search+encodeURIComponent(link.query))
 }
})

test('귀가행 지도는 도착역이 아닌 지정된 학교 집결지 주변을 가리킨다',()=>{
 const hall=outward('삼육대학교 선교70주년기념관 정문 앞')
 assert.equal(hall.primary.query,'삼육대학교 선교70주년기념관')
 assert.equal(hall.alternate.query,'삼육대학교 정문')
 assert.equal(outward('삼육대학교 정문 안내판 앞').alternate.query,hall.primary.query)
 assert.equal(outward('삼육대학교 동문').primary.query,'삼육대학교 동문')
 assert.equal(outward('삼육대학교 후문').primary.query,'삼육대학교 후문')
 const other=outward('010-0000-0000 비공개 안내')
 assert.equal(other.primary.query,'삼육대학교')
 assert(!JSON.stringify(other).includes('비공개'))
})

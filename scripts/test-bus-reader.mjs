import test from 'node:test'
import assert from 'node:assert/strict'
import {parseBusText} from '../app/bus-reader.ts'

const event='2026-12-28'
const transit=s=>parseBusText(s,'transit',event)
const coach=s=>parseBusText(s,'coach',event)
const subway='교통카드 이용 내역\n이용일 2026.12.28\n승차 시간 13:05\n교통수단 지하철\n하차역 화랑대역\n이용 요금 1,750원'
const express='고속버스 승차권 영수증\n출발일 2026.12.28\n출발 시간 10:20\n출발지 대전 복합\n도착지 서울 경부\n결제 금액 12,300원'

test('대중교통 판독 결과에 원문, 상세 이동 장소, 식별 번호를 포함하지 않는다',()=>{
 const sensitive='\n회원명 예시사용자\n카드번호 0000-1111-2222-3333\n승차역 가상출발지'
 assert.deepEqual(transit(subway+sensitive),{
  date:event,time:'13:05',amount:1750,vehicle:'subway',nearby:true,flags:[],
 })
 assert.deepEqual(coach(express+'\n예매번호 12345678\n좌석 23'),{
  date:event,time:'10:20',amount:12300,vehicle:'coach',nearby:false,flags:[],
 })
})

test('출발 날짜·시간은 예매·결제·도착 정보와 분리하고 오후 시간을 변환한다',()=>{
 const sample='시외버스 영수증\n승인일시 26.12.22 12:30\n출발 2026년 12월 28일 오후 1:05\n도착 15:00\n운임 ￦12,300'
 assert.equal(coach(sample).date,event)
 assert.equal(coach(sample).amount,12300)
 assert.equal(coach(sample).time,'13:05')
 const payment=coach('고속버스 결제 내역\n승인일시 2026.12.28 10:30\n도착 예정 20:50\n요금 10,000원')
 assert.equal(payment.time,'')
 assert.equal(payment.date,'')
 const booking=coach('시외버스 승차권 결제금액 12,300원 결제일시 2026-12-20 11:20')
 assert.equal(booking.time,'')
 assert.equal(booking.date,'')
 assert.equal(coach(express.replace('10:20','오전 12:20')).time,'00:20')
 assert.equal(coach(express.replace('10:20','오후 12:20')).time,'12:20')
})

test('연도 생략 시 행사일과 바로 전후 날짜만 추론한다',()=>{
 assert.equal(transit('시내버스 이용 12/28 13:05 1,550원').date,event)
 assert.equal(transit('시내버스 이용 12/08 13:05 1,550원').date,'')
 assert.equal(transit('시내버스 이용 25.12.28 13:05 1,550원').date,'2025-12-28')
 assert.equal(transit('시내버스 이용 2026. 12. 28. 13:05 1,750원').date,event)
 assert.equal(parseBusText('버스 이용 12월 31일 20:00 1,500원','transit','2027-01-01').date,'2026-12-31')
 assert.equal(transit('시내버스 이용 2026.02.29 25:62 1,550원').date,'')
 assert.equal(transit('시내버스 이용 2026.02.29 25:62 1,550원').time,'')
 assert.equal(transit('2026-12-28 지하철 06:55~07:55 승차 요금 1,550원').time,'06:55')
})

test('시내버스 노선번호·승하차 시각·잔액을 요금으로 제시하지 않는다',()=>{
 const r=transit('버스 이용내역\n26.12.28 12:25 1155번 1,500원\n태릉입구역\n잔액 6,530원')
 assert.deepEqual(r,{date:event,time:'12:25',amount:1500,vehicle:'bus',nearby:true,flags:[]})
 assert.equal(transit('지하철 승차\n2026.12.28 13:05\n하차 화랑대역\n잔액 20,000원').amount,0)
 assert.equal(transit('지하철 이용 2026.12.28 13:05\n충전 금액\n10,000원').amount,0)
 assert.equal(transit('지하철 이용 내역\n2026.12.28 13:05\n요금은 별도 안내').amount,0)
 assert.equal(transit('지하철 승차 2026.12.28 13:05\n고속버스터미널역\n이용금액 1,550원').vehicle,'subway')
 for(const stop of ['삼육대학교','화랑대','태릉입구','별내','석계','갈매']){
  assert.equal(transit(subway.replace('화랑대역',stop)).nearby,true)
 }
})

test('환승 0원은 합산하지 않고 유료 거래가 여럿이면 임의로 더하거나 선택하지 않는다',()=>{
 const r=transit(subway+'\n버스 환승 0원')
 assert.equal(r.vehicle,'mixed')
 assert.equal(r.amount,1750)
 for(const other of ['\n버스 1,750원','\n버스 1,500원','\n추가 요금 100원','\n다른 날짜 2026.12.27']){
  const result=transit(subway+other)
  assert.equal(result.amount,0)
  assert.ok(result.flags.includes('multiple'))
 }
})

test('취소·예상·충전·정기권·다른 증빙에는 금액 바로 입력을 제공하지 않는다',()=>{
 for(const [result,reason] of [
  [coach(express+'\n승인 취소'),'cancel'],
  [coach(express+'\n승인 거절'),'cancel'],
  [coach(express+'\n환불 완료'),'cancel'],
  [coach(express+'\n예매 대기'),'estimate'],
  [transit('교통카드 충전 내역\n거래일 2026.12.28\n충전금액 10,000원\n잔액 12,300원'),'balance'],
  [transit(subway+'\n기후동행카드 정기권'),'pass'],
  [transit('교통카드 이용대금명세서 버스 월 합계 12,300원'),'multiple'],
  [transit(express),'wrong'],[coach(subway),'wrong'],
  [transit('카카오 T 택시 이용 상세\n결제 금액 12,300원'),'wrong'],
  [coach('KTX 영수증\n결제 금액 21,400원'),'wrong'],
  [transit('일반 신용카드 영수증 금액 1,500원'),'unreadable'],
  [transit(''),'unreadable'],
 ]){
  assert.equal(result.amount,0,reason)
  assert.ok(result.flags.includes(reason),reason)
 }
})

test('의심스러운 숫자 일부를 금액으로 제안하지 않는다',()=>{
 assert.equal(transit(subway.replace('1,750','1,5O0')+'\n추가요금 100원').amount,0)
 for(const n of ['1,50','1,55O','1,O50','-1,550','+1,550','1,200,000','1.500,000','1,0,50','1 500']){
  assert.equal(transit(subway.replace('1,750',n)).amount,0,n)
 }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {checkReceiptAmounts,ordinaryAmounts,sharedDirections} from '../app/receipt-amounts.ts'
import {guidedAmounts,guidedTotals,draftAmounts} from '../app/guided-flow.ts'

const fare=(inbound=0,outbound=0)=>({inbound,outbound})
const other={kind:'other'}
const taxi={kind:'kakao',direction:'inbound'}
const home={...taxi,direction:'outbound'}
const train={kind:'ktx',direction:'inbound',amount:21400}
const metro={kind:'transit',...fare(1500,1650)}
const coach={kind:'coach',...fare(0,18000)}
const parking={kind:'parking',amount:7500}

test('한 장으로 왕복하거나 두 장으로 환승해도 첨부 순서와 한도 적용 전 실부담액을 유지한다',()=>{
 const bus={mode:'transit',direction:'inbound',fare:'1,500',returnFare:'1,650',photo:{src:'a'}}
 const cab={mode:'kakao',direction:'inbound',fare:'8,000',photo:{src:'b',taxi:{direction:'inbound'}}}
 for(const legs of [[bus],[bus,cab],[cab,bus]]){
  const totals=guidedTotals(legs,3000),amounts=guidedAmounts(legs)
  assert.equal(totals.amount,3000)
  assert.equal(totals.problem,'')
  assert.deepEqual(amounts,legs.map(l=>l===bus?fare(1500,1650):fare(8000)))
  assert.deepEqual(checkReceiptAmounts(amounts,legs.map(l=>l===bus?metro:taxi),totals),{items:amounts})
 }
 assert.deepEqual(draftAmounts([{...cab,receiptRef:'SAMPLE01'}]),[{mode:'kakao',direction:'inbound',fare:'8,000'}])
})

test('이전 화면의 단일·왕복·환승 신청은 방향과 고정 금액을 이용해 배분한다',()=>{
 for(const [photos,totals,expected] of [
  [[other],fare(9000,4500),[fare(9000,4500)]],
  [[taxi],fare(12000),[fare(12000)]],
  [[home,taxi],fare(5000,8000),[fare(0,8000),fare(5000)]],
  [[parking],fare(0,7500),[fare(0,7500)]],
  [[train,other],fare(24600,1900),[fare(21400),fare(3200,1900)]],
  [[taxi,train],fare(24600),[fare(3200),fare(21400)]],
  [[metro,coach],fare(1500,19650),[fare(1500,1650),fare(0,18000)]],
 ])assert.deepEqual(checkReceiptAmounts(undefined,photos,totals),{items:expected})
})

test('이전 화면에서 구분할 수 없는 금액은 중복 합산하지 않고 검토 표시한다',()=>{
 for(const photos of [[other,other],[taxi,other],[taxi,taxi]]){
  const result=checkReceiptAmounts(undefined,photos,fare(5000))
  assert.deepEqual(result.items,[{...fare(),unverified:true},{...fare(),unverified:true}])
 }
 const mixed=checkReceiptAmounts(undefined,[taxi,other],fare(5000,8000))
 assert.equal(mixed.items[1].outbound,8000)
 assert(mixed.items.every(i=>i.unverified))
})

test('일반 신청은 모호한 방향만 묻고 두 번째 영수증 금액을 자동 계산한다',()=>{
 const totals=fare(9000,4500)
 assert.deepEqual(sharedDirections([home,taxi],totals),[])
 assert.deepEqual(sharedDirections([other,home],totals),['outbound'])
 assert.deepEqual(sharedDirections([other,other],totals),['inbound','outbound'])
 assert.deepEqual(ordinaryAmounts([other,home],totals,{outbound:0}),{items:[fare(9000),fare(0,4500)]})
 assert.deepEqual(ordinaryAmounts([taxi,other],totals,{inbound:3000}),{items:[fare(3000),fare(6000,4500)]})
 assert.deepEqual(ordinaryAmounts([taxi,taxi],fare(9000),{inbound:4000}),{items:[fare(4000),fare(5000)]})
 for(const n of [0,9000,9001,-1,null,'4000',undefined])assert(ordinaryAmounts([taxi,taxi],fare(9000),{inbound:n}).error)
})

test('합계가 같아도 영수증별 판독 금액이 뒤바뀌면 두 건 모두 확인을 요청한다',()=>{
 const swapped=[{...fare(4500),detected:5500},{...fare(5500),detected:4500}]
 assert.deepEqual(checkReceiptAmounts(swapped,[taxi,taxi],fare(10000)).items,swapped.map(r=>({...r,mismatch:true})))
 const exact={...fare(1500,1650),detected:3150}
 assert.deepEqual(checkReceiptAmounts([exact],[metro],exact),{items:[exact]})
})

test('불완전한 입력·위조 표시·방향 바꾸기·고정 운임 재배분을 거부한다',()=>{
 for(const raw of [null,'',{},[],[null],[{}],[fare(1000),fare()],[fare(1.5)],[fare(-1)],[fare('1000')],[fare(true)],
  [fare(0,1000)],[fare(1000001)],[fare(999)],[{...fare(1000),mismatch:false}],[{...fare(1000),unverified:true}],
  ...[0,-1,999.9,2000001,'1000',null,NaN,Infinity].map(detected=>[{...fare(1000),detected}])])
  assert(checkReceiptAmounts(raw,[taxi],fare(1000)).error)
 for(const [raw,photos,totals] of [
  [[fare(1000),fare()],[taxi,other],fare(1000)],
  [[fare(500,500),fare(500,500)],[taxi,home],fare(1000,1000)],
  [[fare(21401),fare(499)],[train,other],fare(21900)],
  [[fare(1500,1600),fare(0,50)],[metro,home],fare(1500,1650)],
  [undefined,[taxi],fare(1000,1000)],
  [undefined,[metro],fare(1500,1600)],
  [undefined,[parking],fare(0,7550)],
  [undefined,[other],fare(1000001)],
 ])assert(checkReceiptAmounts(raw,photos,totals).error)
})

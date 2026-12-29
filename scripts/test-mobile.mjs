import test from 'node:test'
import assert from 'node:assert/strict'
import {availableFares, eligibility, fareBasis, parseFare, suggestedFare} from '../app/application-flow.ts'
import {interpretReceipt} from '../app/receipt-reader.ts'
import {changeDirection, draftAmounts, guidedTotals} from '../app/guided-flow.ts'
import {ktxFare} from '../app/receipt-files.ts'
import {parkingAmountNotice} from '../app/parking.ts'
import {areasIn, directionOf, directions, otherDirection} from '../app/taxi-areas.ts'

const dashboard = (changes = {}) => ({
  config: {cap: 20000, requireCode: 1},
  mail: {verified: true},
  enrollment: {state: 'approved'},
  taxi: {verified: false, settlement: null},
  mine: [],
  ...changes,
})
const leader = {verified: true, settlement: {id: 'group', leader: true}}
test('마감 후 지정 계정은 기한 안에 주차비만 신청할 수 있다',()=>{
 for(const ktxMode of ['','photo-v1']){
  const config={cap:20000,date:'2026-12-28',ktxMode,stage:'settle',funding:1,accepting:0}
  const view=dashboard({taxi:leader,config,serverNow:100,lateParkingUntil:200})
  const access=eligibility(view)
  assert.equal(access.lateParkingUntil,200)
  assert(access.canParking&&access.canSelf&&!access.canGroup&&!access.canInbound&&!access.canOutbound)
  for(const change of [{lateParkingUntil:undefined},{serverNow:200},{restriction:{}},{mail:{verified:false}},
   {enrollment:{state:'pending'}},{config:{...config,funding:0}},{config:{...config,date:'2027-01-01'}},
   {mine:[{state:'ready',amount:10000,inbound:10000}]}]){
   assert.equal(eligibility({...view,...change}).lateParkingUntil,undefined)
  }
 }
})
test('주차비 학생·일반 요금 초과는 실결제 확인을 안내하되 금액만으로 신청을 차단하지 않는다',()=>{
 assert.equal(parkingAmountNotice(10000),'')
 assert.match(parkingAmountNotice(10001),/학생증/)
 assert.match(parkingAmountNotice(20000),/학생증/)
 assert.match(parkingAmountNotice(20001),/정기권/)
 const totals=guidedTotals([{mode:'parking',direction:'outbound',fare:'21,000',photo:{src:'p'}}],30000)
 assert.equal(totals.problem,'')
 assert.equal(totals.amount,21000)
})

const train = {mode:'ktx',direction:'inbound',fare:'21,400',photo:{src:'a',ktx:{station:'서울',date:'2026-12-28',time:'13:35'}}}
const cab = {mode:'kakao',direction:'inbound',fare:'12,300',photo:{src:'b',taxi:{file:{},direction:'inbound'}}}
test('주차비와 양방향 개인·대표 정산은 서로 배타적이며 취소·반려 후 다시 신청할 수 있다',()=>{
 const config={cap:20000,date:'2026-12-28',ktxMode:'photo-v1'}
 const access=mine=>eligibility(dashboard({mine,taxi:leader,config}))
 assert(access([]).canParking)
 assert(!eligibility(dashboard({config:{...config,ktxMode:''}})).canParking)
 assert(!eligibility(dashboard({config:{...config,date:'2026-12-27'}})).canParking)
 for(const state of ['pending','ready','done','partial','unconfirmed']){
  const entry={state,amount:7000,outbound:7000}
  const locked=access([{...entry,parking:true}])
  assert(locked.complete&&locked.hasParking&&!locked.canGroup&&!locked.canParking&&!locked.canSelf&&!locked.canInbound&&!locked.canOutbound)
  for(const existing of [entry,{...entry,inbound:7000,outbound:0},{...entry,settlement:'group'}])assert(!access([existing]).canParking)
 }
 for(const state of ['rejected','cancelled']){
  const released=access([{state,parking:true,outbound:7000,amount:7000}])
  assert(!released.complete&&released.canGroup&&released.canSelf&&released.canParking)
 }
 const leg={mode:'parking',direction:'outbound',photo:{src:'p'},fare:'7,500'}
 assert.deepEqual(guidedTotals([leg],6000),{inbound:0,outbound:7500,total:7500,amount:6000,photos:[{src:'p',parking:true}],problem:''})
 for(const legs of [[leg,train],[cab,leg],[leg,leg],[{...leg,direction:'inbound'}],[{...leg,returnFare:'100'}]])assert(guidedTotals(legs,20000).problem)
})
test('KTX와 택시의 첨부 순서에 관계없이 운임을 구분하고 합계에 한도를 적용한다', () => {
  for(const order of [[train,cab],[cab,train]]){
    const claim=guidedTotals(order,30000)
    assert.equal(claim.problem,'')
    assert.deepEqual([claim.inbound,claim.outbound,claim.amount],[33700,0,30000])
    assert.deepEqual(claim.photos.map(p=>p.src),order.map(leg=>leg.photo.src))
    assert.equal(ktxFare(claim.photos,'inbound',claim.inbound),21400)
    assert.equal(claim.inbound-ktxFare(claim.photos,'inbound',claim.inbound),12300)
  }
})
test('방향 변경 시 역과 열차 일시를 초기화하고 사진별 금액과 방향을 다시 계산한다', () => {
  const next=changeDirection(train,'outbound')
  assert.deepEqual(next.photo.ktx,{direction:'outbound',station:'',date:'',time:''})
  assert.equal(train.photo.ktx.station,'서울')
  const claim=guidedTotals([next,cab],40000)
  assert.deepEqual([claim.inbound,claim.outbound,claim.amount],[12300,21400,33700])
  const taxi=guidedTotals([changeDirection(cab,'outbound')],40000)
  assert.equal(taxi.photos[0].taxi.direction,'outbound')
  assert.equal(taxi.inbound,0)
})
test('불완전한 증빙과 방향별 한도를 초과한 합계는 제출하지 않는다', () => {
  for(const item of [{...cab,photo:undefined},{...cab,direction:null},{...cab,fare:'0'},{...cab,fare:'1,2'},{...cab,fare:'990,000'},{...cab,photo:train.photo}]){
    assert.ok(guidedTotals([train,item],30000).problem)
  }
})
test('두 번째 금액은 첫 증빙을 다시 첨부해도 유지하고 사진과 열차 정보는 남기지 않는다', () => {
  const saved=draftAmounts([train,cab])
  assert.deepEqual(saved,[{mode:'ktx',direction:'inbound',fare:'21,400'},{mode:'kakao',direction:'inbound',fare:'12,300'}])
  assert.deepEqual(draftAmounts([train],saved),saved)
  assert.equal(draftAmounts([cab],saved).length,1)
  assert.equal(draftAmounts([train]).length,1)
  assert.deepEqual(draftAmounts([],saved),[])
})

test('긴급 공지만 갱신할 때 금액을 유지하고 다른 행사나 신청 조건에 재사용하지 않는다', () => {
  const event = {...dashboard().config, date: '2026-12-28', accepting: 1, rev: 1}
  const updated = {...event, urgent: '집결지 변경', urgentId: 'new', rev: 2}
  assert.equal(fareBasis(updated), fareBasis(event))
  for (const change of [{date: '2026-12-29'}, {cap: 10000}, {accepting: 0}, {notice: '신청 기준 변경'}]) {
    assert.notEqual(fareBasis({...updated, ...change}), fareBasis(event))
  }
})

test('빈 편도는 0원으로 처리하고 원 단위와 전각 숫자를 읽는다', () => {
  for (const [value, amount] of [[' ', 0], ['0', 0], [' 1,550 원 ', 1550], ['１２，３００원', 12300], ['1,000,000', 1000000]]) {
    assert.equal(parseFare(value), amount, value)
  }
})

test('비정상 금액을 임의로 잘라 계산하지 않는다', () => {
  for (const value of ['원', '-100', '1.2', '3e3', '1,20', '1,000,001', '1 500', '천원']) {
    assert.equal(parseFare(value), null, value)
  }
})

test('학교 메일과 수윙스 재학 확인을 모두 마쳐야 개인 신청과 조별 정산이 가능하다', () => {
  for (const change of [{mail: {verified: false}}, ...['none', 'pending', 'rejected'].map(state => ({enrollment: {state}}))]) {
    const result = eligibility(dashboard({taxi: leader, config: {cap: 20000, requireCode: 0}, ...change}))
    assert.equal(result.approved, false)
    assert.equal(result.canSelf, false)
    assert.equal(result.canInbound, false)
    assert.equal(result.canOutbound, false)
    assert.equal(result.canGroup, false)
    assert.equal(result.complete, false)
  }
  const approved = eligibility(dashboard({taxi: leader}))
  assert(approved.approved && approved.canSelf && approved.canGroup && approved.canInbound && approved.canOutbound)
  assert.equal(approved.used, 0)
})

const inbound = {state: 'pending', amount: 3500, inbound: 3500, outbound: 0}
const outbound = {state: 'pending', amount: 6500, inbound: 0, outbound: 6500}
const taxi = {...outbound, settlement: 'group'}

test('조 대표는 양방향을 따로 정산하고 반려·취소된 방향만 다시 신청한다', () => {
  const school = {id:'school', direction:'inbound', leader:true}
  const home = {...leader.settlement, direction:'outbound'}
  const ride = {...inbound, settlement:school.id}
  const read = (mine, settlements=[school,home])=>eligibility(dashboard({taxi:{...leader,settlements},mine}))
  assert.deepEqual(read([]).pendingBills,[school,home])
  assert.deepEqual(read([taxi]).pendingBills,[school])
  assert.deepEqual(read([ride]).pendingBills,[home])
  assert.deepEqual(read([],[{...school,leader:false},home]).pendingBills,[home])
  assert.deepEqual(read([],[]).pendingBills,[])
  for(const state of ['rejected','cancelled'])assert.deepEqual(read([{...ride,state},taxi]).pendingBills,[school])
  const both = read([taxi,ride])
  assert(!both.canGroup && both.canInbound && both.canOutbound)
  assert.equal(both.left,20000-taxi.amount-ride.amount)
  assert(!read([taxi,{...inbound,amount:13500}]).canGroup)
})

test('개인 교통비는 신청 순서와 진행 상태에 관계없이 남은 방향만 허용한다', () => {
  for (const state of ['pending', 'ready', 'offered', 'authorized', 'sent', 'hold', 'done', 'partial', 'unconfirmed']) {
    for (const first of [inbound, outbound]) {
      const mine = [{...first, state, received: 1000}]
      const result = eligibility(dashboard({mine}))
      assert.equal(result.used, state === 'partial' ? 1000 : first.amount, state)
      assert.equal(result.left, 20000 - result.used)
      assert.equal(result.canInbound, first === outbound)
      assert.equal(result.canOutbound, first === inbound)
      assert(result.canSelf && !result.complete)
    }
  }
})

test('왕복 한 건, 양쪽 두 건 또는 방향이 불분명한 기존 신청이 있으면 개인 추가 신청을 막는다', () => {
  const roundTrip = {...inbound, outbound: outbound.amount, amount: 10000}
  for (const mine of [[inbound, outbound], [outbound, inbound], [roundTrip],
    [{state: 'done', amount: 10000}], [{...roundTrip, inbound: 0, outbound: 0}]]) {
    const result = eligibility(dashboard({mine}))
    assert.equal(result.used, 10000)
    assert(result.complete && !result.canSelf && !result.canInbound && !result.canOutbound)
    const withTaxi = eligibility(dashboard({mine, taxi: leader}))
    assert(!withTaxi.complete && !withTaxi.canSelf && withTaxi.canGroup)
  }
})

test('반려·취소된 편도만 다시 열고 다른 편도와 조별 택시비의 한도는 유지한다', () => {
  for (const state of ['rejected', 'cancelled']) {
    const result = eligibility(dashboard({taxi: leader, mine: [inbound, {...outbound, state}, taxi]}))
    assert.equal(result.used, 10000)
    assert.equal(result.left, 10000)
    assert(result.canOutbound && !result.canInbound && !result.canGroup)
  }
})

test('조별 택시비는 개인 방향을 차지하지 않고 한도 소진 시에는 모든 신청을 막는다', () => {
  const onlyTaxi = eligibility(dashboard({taxi: leader, mine: [taxi]}))
  assert(onlyTaxi.canInbound && onlyTaxi.canOutbound && !onlyTaxi.canGroup)
  assert.equal(onlyTaxi.used, taxi.amount)
  const full = eligibility(dashboard({taxi: leader, mine: [{...inbound, amount: 20000, inbound: 20000}]}))
  assert(full.complete && !full.canSelf && !full.canGroup && !full.canOutbound)
  const over = eligibility(dashboard({config: {cap: 5000}, mine: [taxi]}))
  assert.equal(over.used, taxi.amount)
  assert.equal(over.left, 0)
  assert(over.complete && !over.canSelf)
})

test('다른 기기에서 신청한 방향은 임시 저장 금액이나 잘못된 입력값이 있어도 계산에서 제외한다', () => {
  const draft = {inbound: '12,300', outbound: '잘못된 값'}
  for (const claim of [inbound, outbound]) {
    const {canInbound, canOutbound} = eligibility(dashboard({mine: [claim]}))
    const fares = availableFares(draft, canInbound, canOutbound)
    assert.equal(fares.inbound, canInbound ? draft.inbound : '')
    assert.equal(fares.outbound, canOutbound ? draft.outbound : '')
    assert.equal(parseFare(canInbound ? fares.outbound : fares.inbound), 0)
  }
})

test('반려·취소된 개인 신청은 한도를 돌려받아 재학 인증 후 다시 신청할 수 있다', () => {
  for (const state of ['rejected', 'cancelled']) {
    const claim = {state, amount: 20000, verifiedCode: true}
    const result = eligibility(dashboard({taxi: leader, mine: [claim]}))
    assert.equal(result.left, 20000)
    assert.equal(result.canSelf, true)
    assert.equal(eligibility(dashboard({mine: [claim], enrollment: {state: 'none'}})).canSelf, false)
  }
})

test('개인 신청과 조별 정산은 한도를 공유하며 부분 수령액만 차감한다', () => {
  const personal = {state: 'partial', amount: 20000, received: 6500}
  const result = eligibility(dashboard({taxi: leader, mine: [personal]}))
  assert.equal(result.left, 13500)
  assert.equal(result.canSelf, false)
  assert.equal(result.canGroup, true)
  assert.equal(result.complete, false)
  const group = {state: 'pending', amount: 14000, settlement: 'group', verifiedCode: true}
  const both = eligibility(dashboard({taxi: leader, mine: [personal, group]}))
  assert.equal(both.left, 0)
  assert.equal(both.canGroup, false)
  assert.equal(both.complete, true)
})

test('조원이거나 개인 신청액으로 한도를 소진한 경우 추가 정산을 허용하지 않는다', () => {
  const passenger = {verified: true, settlement: {id: 'group', leader: false}}
  assert.equal(eligibility(dashboard({taxi: passenger})).canGroup, false)
  assert.equal(eligibility(dashboard({taxi: leader, mine: [{state: 'pending', amount: 20000}]})).complete, true)
})

const read = text => interpretReceipt(text, 'sample')
test('한 장에서 동일한 결제액이 여러 번 보여도 한 번만 제안한다', () => {
  const receipt = read('결제 완료\n운임 １２，５００원\n합계 12,500원')
  assert.deepEqual(receipt, {hash: 'sample', amounts: [12500], flags: []})
  assert.equal(suggestedFare([receipt]), 12500)
  assert.equal(suggestedFare([receipt, receipt]), 0)
})

test('예상 요금, 결제 취소, 금액 없는 증빙 및 여러 금액은 제안하지 않는다', () => {
  for (const [text, flag] of [['예상 요금 8,500원', 'estimate'], ['영수증 결제 취소 8,500원', 'unpaid'], ['영수증 승인번호 123456', 'unclear'], ['', 'unreadable']]) {
    const item = read(text)
    assert.ok(item.flags.includes(flag), text)
    assert.equal(suggestedFare([item]), 0, text)
  }
  assert.equal(suggestedFare([read('이용 완료\n운임 9,000원\n결제액 8,500원')]), 0)
  assert.equal(suggestedFare([read('영수증 1,100,000원')]), 0)
  assert.equal(suggestedFare([]), 0)
})

test('groups taxi areas by direction without hiding typed names', () => {
  const names = directions.flatMap(d => d.areas)
  assert.equal(new Set(names).size, names.length)
  assert.ok(names.every(name => name.length <= 20))
  for (const d of directions) assert.ok(d.areas.every(name => directionOf(name) === d.name))
  assert.equal(directionOf('서울 동북권'), '서울')
  assert.equal(directionOf('경기 북부'), '경기·인천')
  assert.equal(directionOf('강원 춘천'), otherDirection)
  assert.equal(directionOf(''), '')
  const used = ['서울 동북권', '노원·도봉·강북', '강원 춘천', '']
  assert.deepEqual(areasIn('서울', used), [...directions[0].areas, '서울 동북권'])
  assert.deepEqual(areasIn(otherDirection, used), ['강원 춘천'])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {eligibility, normalizeCode, parseFare, suggestedFare} from '../app/application-flow.ts'
import {interpretReceipt} from '../app/receipt-reader.ts'
import {areasIn, directionOf, directions, otherDirection} from '../app/taxi-areas.ts'

const dashboard = (changes = {}) => ({
  config: {cap: 20000, requireCode: 1},
  enrollment: {state: 'none'},
  taxi: {verified: false, settlement: null},
  mine: [],
  ...changes,
})
const leader = {verified: true, settlement: {id: 'group', leader: true}}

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

test('붙여 넣은 코드의 공백과 하이픈은 제거하고 앞자리 0은 유지한다', () => {
  assert.equal(normalizeCode(' ０ａｂｃ－dEf0 1234\n'), '0ABCDEF01234')
})

test('학적 승인, 행사 설정, 아직 신청에 쓰지 않은 동행 코드만 개인 신청 코드 입력을 면제한다', () => {
  assert.equal(eligibility(dashboard({enrollment: {state: 'pending'}})).needCode, true)
  assert.equal(eligibility(dashboard({enrollment: {state: 'approved'}})).needCode, false)
  assert.equal(eligibility(dashboard({config: {cap: 20000, requireCode: 0}})).needCode, false)
  assert.equal(eligibility(dashboard({taxi: {verified: true}})).needCode, false)
})

test('반려·취소된 개인 신청은 한도를 돌려받지만 기존 현장 코드는 다시 쓸 수 없다', () => {
  for (const state of ['rejected', 'cancelled']) {
    const claim = {state, amount: 20000, verifiedCode: true}
    const result = eligibility(dashboard({taxi: leader, mine: [claim]}))
    assert.equal(result.left, 20000)
    assert.equal(result.canSelf, true)
    assert.equal(result.needCode, true)
    assert.equal(eligibility(dashboard({mine: [{...claim, byMail: true}]})).usedCode, false)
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
  assert.equal(both.usedCode, false)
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

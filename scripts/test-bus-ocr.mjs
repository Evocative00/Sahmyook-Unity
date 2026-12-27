import test from 'node:test'
import assert from 'node:assert/strict'
import {coachReading,possibleCoach,transitReading,scanBus} from '../app/bus-ocr.ts'
import {parseBusText} from '../app/bus-reader.ts'
import {assessBus} from '../app/bus-claim.ts'
import {transportLabels} from '../app/receipt-reader.ts'

const day='2027-01-04'
const coach=text=>parseBusText(text,'coach',day)
const transit=text=>parseBusText(text,'transit',day)
const seat={vehicle:'coach',date:day,time:'',amount:8200}
const rows=[{vehicle:'bus',date:'',time:'',amount:1350},{vehicle:'subway',date:'',time:'',amount:500}]

test('종이표의 일반 버스 표기와 승객용·회수용 표 머리글을 함께 확인한다',()=>{
 const base=coach('버스 승객용 회수용\nDate of departure / Time / Seat No\n2027.01.04\n13:10:35')
 assert.equal(base.vehicle,'coach')
 assert.equal(base.time,'')
 assert.deepEqual(coachReading({...base,time:'14:51'},seat),{...seat,flags:[],nearby:false})
 assert.ok(transit('버스 승객용 회수용\n출발일 시간 좌석').flags.includes('wrong'))
})

test('두 판독 결과의 운임이 다르거나 이용내역에 여러 금액이 있으면 단일 금액으로 보내지 않는다',()=>{
 const base=coach('고속버스 승차권\n출발일 2027.01.04\n금액 3,200원')
 assert.equal(base.amount,3200)
 const mismatch=coachReading(base,seat)
 assert.equal(mismatch.amount,0)
 assert.deepEqual(mismatch.flags,['ambiguous'])
 const result=transitReading(transit('교통카드 지하철 이용 1,550원'),rows.slice(0,1))
 assert.equal(result.bus.amount,0)
 assert.equal(result.rows,undefined)
})

test('추가 인식으로 최초의 취소·예상·정기권·다른 교통수단 경고를 해제하지 않는다',()=>{
 for(const marker of ['승인 취소','운임 조회','미결제','정기권','KTX','택시']){
  const a=coach('고속버스 승차권\n'+marker)
  assert.deepEqual(coachReading(a,seat),a)
  const b=transit('지하철 이용 요금 1,500원\n'+marker)
  assert.deepEqual(transitReading(b,rows),{bus:b})
 }
 assert.deepEqual(transportLabels('택시 이용 상세'),{railDetected:false,wrongMode:true})
 assert.deepEqual(transportLabels(' K T X '),{railDetected:true,wrongMode:false})
})

test('여러 요금 후보는 기기에만 남고 검토 자료에 합계·다른 거래·상대 시각을 넣지 않는다',()=>{
 const base=transit('교통카드 지하철\n잔액 32,900원\n09:41')
 const scan=transitReading(base,rows)
 assert.deepEqual(scan.rows,rows)
 assert.deepEqual(scan.bus,{date:'',time:'',vehicle:'mixed',amount:0,nearby:false,flags:['multiple']})
 const result=assessBus({kind:'transit',direction:'inbound',date:'',time:'',inbound:1350,outbound:0,reading:scan.bus},day)
 assert.equal(result.level,'manual')
 assert.ok(!JSON.stringify(result).includes('500'))
 assert.deepEqual(transitReading(base,[]),{bus:base})
})

test('쿠폰·입금·적립금 및 캐시백은 결제액으로 해석하지 않는다',()=>{
 for(const title of ['이용 쿠폰','충전 금액','입금','이용 적립금','캐시백','포인트','환급금']){
  const base='버스 교통카드 이용 내역\n'
  for(const sep of [' ','\n'])assert.equal(transit(base+title+sep+'10,000원').amount,0,title)
 }
})

test('필수 정보가 비어 있거나 날짜가 다르면 운영진 검토를 유지한다',()=>{
 for(const fields of [seat,{...seat,date:'2025-04-18',time:'09:11'}]){
  const reading=coachReading(coach(''),fields)
  const reviewed=assessBus({kind:'coach',direction:'inbound',date:fields.date,time:'',inbound:8200,outbound:0,reading},day)
  assert.equal(reviewed.level,'manual')
 }
})
test('가려진 버스 표제는 좌석·절취 표시가 있을 때만 다시 읽으며 다른 수단 경고를 보존한다',()=>{
 const generic=coach('버스 승객용 좌석')
 assert.ok(generic.flags.includes('wrong'))
 assert.deepEqual(possibleCoach(generic,'버스 승객용 좌석').flags,['unreadable'])
 for(const title of ['버스','시내버스 승객용 좌석','버스 택시 좌석','교통카드 버스 승객용','KTX 버스 좌석']){
  assert.ok(possibleCoach(generic,title).flags.includes('wrong'))
 }
})
test('별도 줄의 결제 시각과 초 단위 발권 기록을 출발 시각으로 쓰지 않는다',()=>{
 const ticket='고속버스 승차권\n2027.01.04\n요금 8,200원\n'
 for(const line of ['승인일시\n2027.01.05 13:22','2027.01.05 13:22:56','13:22:56','발행일시\n13:22']){
  const read=coach(ticket+line)
  assert.equal(read.time,'',line)
  assert.equal(read.date,day,line)
 }
 assert.equal(coach(ticket+'출발 시간\n오후 1:22').time,'13:22')
})

test('외부 주소를 판독 요청에 넘기지 않는다',async()=>{
 await assert.rejects(scanBus('https://example.invalid/pass.jpg',undefined,'coach',day,new AbortController().signal),/이미지/)
})

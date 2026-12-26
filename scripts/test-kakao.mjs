import assert from 'node:assert/strict'
import test from 'node:test'
import {conflictingPayment,matchesField,readDate,readTimes,payment} from '../app/kakao-parse.ts'
import {evaluateKakao,practiceMark,tripKey} from '../app/kakao-rules.ts'
import {classifyCampus} from '../app/kakao-campus.ts'
import {wonWidth} from '../app/kakao-layout.ts'

const day='2026-12-20'
const outside=classifyCampus('석계역')
const campus=classifyCampus('삼육대학교 에덴관')
const near=classifyCampus('삼육대입구 정류장')
const trip={date:day,start:'16:05',end:'16:31',amount:15100,confirmed:true,origin:outside,destination:campus}
const read=(text,confidence=95)=>({text,confidence})

test('상세 제목과 같은 언어의 운행·결제 항목만 정확히 구분한다',()=>{
  const labels={
    title:['택시 이용 상세','Taxi Usage Details'],ride:['운행정보','Ride information'],
    from:['출발','From'],to:['도착','To'],time:['운행 시간','Time'],taxi:['택시 정보','Taxi Info'],
    fare:['요금 정보','Fare Information'],total:['결제 금액','Payment complete'],paidAt:['결제 일시','Payment Date/Time'],
  }
  for(const [field,[ko,en]] of Object.entries(labels)){
    assert(matchesField(ko,'ko',field))
    assert(matchesField(en.toUpperCase().replaceAll(' ','\n'),'en',field))
    assert(!matchesField(ko,'en',field))
    assert(!matchesField(en,'ko',field))
  }
  assert(!matchesField('To','en','from'))
  assert(!matchesField('10','en','to'))
  assert(!matchesField('Taxi Usage History','en','title'))
  for(const text of ['Payment incomplete','Payment Canceled','Refund completed','Payment failed','Unpaid','Estimated fare','Pending payment','결제취소']){
    assert(!matchesField(text,'en','total'))
    assert(conflictingPayment(text))
  }
  for(const text of ['Meter Fare','Payment Method','Transaction Confirmation','결제 수단']){
    assert(!matchesField(text,'en','total'))
    assert(!conflictingPayment(text))
  }
})

test('학교 영문 주소의 위치로 방향을 판정하고 언어를 바꿔도 같은 이용 기록을 인식한다',()=>{
  const school=classifyCampus('815, Hwarang-ro, Nowon-gu, Seoul')
  for(const direction of ['inbound','outbound']){
    const inbound=direction==='inbound'
    const ride={...trip,origin:inbound?outside:school,destination:inbound?school:outside}
    assert.equal(evaluateKakao(ride,direction,day).state,'pass')
    assert.equal(evaluateKakao(ride,inbound?'outbound':'inbound',day).state,'block')
    assert.equal(tripKey(ride),tripKey(trip))
  }
})

test('결제 금액 한 줄과 숫자만 다시 읽은 두 결과를 교차 확인한다',()=>{
  for(const n of [4800,8700,15100,30190,100000,1000000]){
    const s=n.toLocaleString('ko-KR')
    assert.deepEqual(payment([read(s+' 원')],[read(s),read(String(n))]),{amount:n,confirmed:true})
  }
  for(const s of ['결제금액','0원','1,50원','1.500.000원','-8,000원','15,100원 12,900원','15100','환불 15100원','카드 0000']){
    assert.deepEqual(payment([read(s)],[read('15100'),read('15100')]),{amount:0,confirmed:false})
  }
  assert.deepEqual(payment([read('11,100'),read('11,100원')],[read('11100'),read('11,100')]),{amount:11100,confirmed:true})
  assert.equal(payment([read('11,100원'),read('11,700원')],[read('11100'),read('11,100')]).confirmed,false)
  for(const digits of [[read('15000'),read('15100')],[read('15100',32),read('15100',40)],[read(''),read('15100')]]){
    assert.deepEqual(payment([read('15,100원')],digits),{amount:15100,confirmed:false})
  }
})
test('날짜와 시간은 실제 달력과 24시간 표기만 허용한다',()=>{
  assert.equal(readDate('26. 12. 20'),day)
  assert.equal(readDate('2028-02-29'),'2028-02-29')
  for(const v of ['26.02.29','26.13.1','2026.12.20 16:31','16:31'])assert.equal(readDate(v),'')
  assert.deepEqual(readTimes('23:58 – 0:12'),{start:'23:58',end:'00:12'})
  assert.equal(readTimes('16:05 - 24:07'),null)
})
test('원 글자의 실제 너비와 마지막 숫자 사이의 여백을 우선한다',()=>{
  for(const [height,unit] of [[12,10],[12,13],[31,24],[38,42]]){
    const ink=new Uint8Array(100).fill(1)
    ink[99-unit]=0
    assert.equal(wonWidth(ink,height),unit+1)
  }
  assert.equal(wonWidth(new Uint8Array(100).fill(1),30),29)
})
test('상충하는 결제 표시가 있으면 숫자만 두 번 일치해도 확정하지 않는다',()=>{
  const digits=[read('5300'),read('5,300')]
  for(const line of ['환불 5,300원','-5,300원','5,300원 1,200원','−5,300원','Payment not completed'])
    assert.equal(payment([read('5,300원'),read(line)],digits).confirmed,false,line)
  assert.equal(payment([read('1,000.000원')],[read('1000000'),read('1000000')]).amount,0)
  assert.equal(payment([read('5,300원')],[read('5300'),read(''),read('5300')]).confirmed,true)
  assert.equal(payment([read('5,300원')],[read('5300'),read('5306'),read('5300')]).confirmed,false)
})
test('학교 쪽만 방향별로 판단하고 행사일, 금액과 시간을 대조한다',()=>{
  const state=(over={},dir='inbound',date=day)=>evaluateKakao({...trip,...over},dir,date).state
  assert.equal(state(),'pass')
  assert.equal(state({},'outbound'),'block')
  assert.equal(state({origin:campus,destination:outside},'outbound'),'pass')
  assert.equal(state({destination:near}),'review')
  assert.equal(state({origin:campus}),'review')
  assert.equal(state({confirmed:false}),'review')
  assert.equal(state({paymentTimeMismatch:true}),'review')
  assert.equal(state({destination:outside}),'block')
  assert.equal(state({destination:{state:'unknown'}}),'block')
  for(const override of [{date:'2026-12-21'},{start:'25:12'},{end:''},{amount:0},{amount:Infinity}]){
    assert.equal(state(override),'block')
  }
})
test('연습용 메타데이터는 검증한 항목만 재구성하고 방향 변경으로 같은 이용 내역을 재사용하지 못한다',()=>{
  const payload={...trip,direction:'inbound',eventDate:day}
  const key=tripKey(trip)
  const check=over=>practiceMark({...payload,...over},15100,0)
  assert.deepEqual(check({untrusted:'never persist'}),{practiceTrip:key,checks:[]})
  assert.equal(check({confirmed:false}).checks.length,1)
  assert.equal(tripKey({...trip,origin:campus,destination:outside}),key)
  for(const override of [{direction:'outbound'},{direction:''},{eventDate:['2026-12-20']},{amount:15200},
    {confirmed:'yes'},{destination:null},{destination:{state:'campus',label:'개인 주소'}},{origin:{state:'outside',label:'직접 입력'}}]){
    assert.equal(check(override),null)
  }
  assert.equal(practiceMark(payload,15100,15100),null)
})

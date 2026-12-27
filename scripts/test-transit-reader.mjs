import assert from 'node:assert/strict'
import test from 'node:test'
import {parseTransitRows as parse} from '../app/transit-reader.ts'

const row=(vehicle,amount,date='',time='')=>({vehicle,amount,date,time})

test('transit candidates preserve separate trips and never include balance, deposits or free transfers',()=>{
 assert.deepEqual(parse([
  '잔액 ₩45,000','교통카드 이용 내역','지하철 2026.12.28 09:14 1,850원',
  '시내버스 12월 28일 오전 10:21 0원','자동 충전 +₩12,000',
  '시내버스 12/28 오후 6:03 -₩2,300','하루 합계 버스 4,150원'
 ].join('\n')),[row('subway',1850,'2026-12-28','09:14'),row('bus',2300,'12-28','18:03')])
})

test('secondary labels belong to a single fare in either layout order',()=>{
 const expected=[row('bus',750),row('subway',1650)]
 assert.deepEqual(parse('버스\n750원\n지하철\n1,650원'),expected)
 assert.deepEqual(parse('W750\n버스\n\\1,650\n지하철'),expected)
 assert.deepEqual(parse('서울특별시 +₩12,000\n입금\n방금\n서울특별시 ₩750\n버스\n방금\n서울특별시 ₩1,650\n지하철\n15분 전'),expected)
})

test('time and date only come from absolute, unambiguous nearby labels',()=>{
 assert.deepEqual(parse('버스 1,800원\n2026-02-28 12:02\n지하철 1,900원\n02.28 15:42'),[
  row('bus',1800,'2026-02-28','12:02'),row('subway',1900,'02-28','15:42')
 ])
 assert.deepEqual(parse('버스 1,800원 26.02.29 25:59'),[row('bus',1800)])
 assert.deepEqual(parse('지하철 09:21~09:39 2,150원'),[row('subway',2150)])
 assert.deepEqual(parse('버스 12.28 00:10 250원'),[row('bus',250,'12-28','00:10')])
})

test('refunds, rewards, credits, wrong modes and partial or conflicting fares are never selectable',()=>{
 for(const input of ['지하철 환불 1,500원','지하철 1,500원\n승인취소','버스 +₩2,000','교통카드 적립금 쿠폰 25,000원',
  '버스 충전 10,000원','시외버스 15,000원','고속버스 24,500원','버스 잔액 32,000원','지하철 1,250원 1,300원',
  '버스 11 400원','버스 1O300원','버스 30,00원','버스 13:05','12.28 13:05 1,600원']){
  assert.deepEqual(parse(input),[],input)
 }
})

test('outputs contain no card number, city, merchant or raw OCR',()=>{
 assert.deepEqual(parse('카드 ****-****-****-0000\n화랑대역 6호선 지하철 2,250원'),[row('subway',2250)])
})

test('sparse OCR columns align by position across scales without borrowing neighboring charges',()=>{
 for(const scale of [1,2.25]){
  const words=[
   [260,32,'₩40,000'],[250,80,'+₩5,000'],[255,140,'₩1,650'],[260,199,'₩600'],
   [80,30,'잔액'],[90,81,'입금'],[85,138,'지하철'],[85,159,'01.12 07:58'],[85,201,'버스'],[85,222,'오후 1:20']
  ]
  const tsv=words.map(([x,y,s])=>[5,1,1,1,1,1,x*scale,y*scale,50*scale,14*scale,90,s].join('\t')).join('\n')
  assert.deepEqual(parse('',tsv),[row('subway',1650,'01-12','07:58'),row('bus',600,'','13:20')])
 }
})

test('a small repeated label needs visual agreement and cannot promote a credit or a masked label',()=>{
 const scan=(match,amount='₩2,150',scale=2)=>{
  const tsv=[[80,50,'지하철'],[290,20,'₩1,700'],[80,150,'지하절'],[290,120,amount]]
   .map(([x,y,s])=>[5,1,1,1,1,1,x,y,60,20,80,s].join('\t')).join('\n')
  const canvas={getContext:()=>({getImageData:(x,y,w,h)=>{
   const data=new Uint8ClampedArray(w*h*4)
   for(let i=0;i<w*h;i++){
    if(match==='masked')continue
    if(y===50||match==='same'?i%w<w/2:i/w<h/2)data[i*4]=255
   }
   return {data}
  }})}
  return parse('',tsv,{canvas,scale})
 }
 const first=[row('subway',1700)]
 assert.deepEqual(scan('same'),[...first,row('subway',2150)])
 assert.deepEqual(scan('different'),first)
 assert.deepEqual(scan('masked'),first)
 assert.deepEqual(scan('same','₩2,150',1),first)
 for(const amount of ['+₩2,150','충전 ₩2,150','합계 ₩2,150','취소 ₩2,150','적립 2,150원'])assert.deepEqual(scan('same',amount),first)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {printedCoach,readCoach} from '../app/coach-reader.ts'

const day='2027-01-23'
const header='출발일 시간 좌석 승차홈\nDate of departure Time Seat No. Platform'
const sample='승차권 (승객용)\n요금 12,300원\n'+header+'\n2027.01.23 18:42 21\n승인일 2027.01.10 (09:20:55)'
const full={vehicle:'coach',date:day,time:'18:42',amount:12300}

test('영문과 한글 표 머리글을 인식하고 승인 일시와 구별한다',()=>{
 const second=sample.replace('12,300원','12 . 300').replace('2027.01.23','2027-01-23')
 assert.deepEqual(printedCoach([sample,second]),full)
 assert.deepEqual(printedCoach([sample]),{vehicle:'coach',date:'',time:'',amount:0})
 const footerOnly=sample.replace('2027.01.23 18:42 21','')
 assert.deepEqual(printedCoach([footerOnly,footerOnly],day),{...full,time:''})
 assert.deepEqual(printedCoach([footerOnly,footerOnly],'2027-02-29'),{vehicle:'coach',date:'',time:'',amount:0})
})

test('회수용·승객용에 같은 운임이 찍혀도 한 번만 읽으며 다른 날짜나 금액은 추정하지 않는다',()=>{
 const double=sample.replace('요금 12,300원','회수용 12,300  승객용 12300')
  .replace('Time Seat No.','Time Seat No. Date of departure Time Seat No.')
 assert.deepEqual(printedCoach([double,sample.replace('요금 12,300원','')]),full)
 for(const conflict of [sample.replace('12,300','12,800'),sample.replace('18:42','18:32'),
  sample.replace('2027.01.23','2027.01.24'),sample.replace('12,300원','12,300원 4,000원')]){
  assert.deepEqual(printedCoach([sample,conflict]),{})
 }
 assert.deepEqual(printedCoach([sample,sample],'2027-01-20'),{})
})

test('한쪽 스캔에서 표 제목이 사라져도 두 절취 구역과 출발 행이 일치하면 보완한다',()=>{
 const noHeader='승차권 회수용\n2027.01.23 | 18:42'
 const stubs='승차권 승객용\n12,300 12300\n'+header+' Date of departure Time\n2027.01.23 18:42'
 assert.deepEqual(printedCoach([noHeader,stubs]),full)
 for(const label of ['발행','승인','결제']){
  const payment=noHeader.replace('2027',label+' 2027')
  assert.deepEqual(printedCoach([payment,stubs]),{vehicle:'coach',date:'',time:'',amount:0})
 }
 assert.deepEqual(printedCoach([noHeader,stubs+' 취소']),{})
 assert.deepEqual(printedCoach([noHeader,stubs.replace('12300','12500')]),{...full,amount:0})
})

test('잘라 읽은 금액은 원본의 단일 후보와 일치할 때에만 사용한다',()=>{
 const noPrice=sample.replace('요금 12,300원','요금')
 const missing={...full,amount:0}
 assert.deepEqual(printedCoach([sample,noPrice],day,12300),full)
 assert.deepEqual(printedCoach([sample,noPrice],day,12800),missing)
 assert.deepEqual(printedCoach([noPrice,noPrice],day,12300),missing)
 assert.deepEqual(printedCoach([sample,sample.replace('12,300','13,300')],day,12300),{})
})

test('절취 구역 명칭이 흐리면 고속버스 회사 표기, 같은 운임 2개와 출발 일시 대조를 모두 요구한다',()=>{
 const raw='승차권 좌석\n2027.01.23 | 18:42'
 const row='12,300 12,300\nDate of departure Time Seat No. Date of departure Time Express co.\n2027.01.23 18:42'
 assert.deepEqual(printedCoach([raw,row]),full)
 for(const alternative of [row.replace('Express co.',''),row.replace('12,300 ',''),row.replace('12,300 ','13,300 '),
  row.replace('18:42','17:42'),row.replace('Date of departure ',''),row+' 취소',row+' SRT']){
  assert.ok(!printedCoach([raw,alternative]).amount)
 }
})

test('날짜 칸이 흐리면 먼저 읽은 표의 위치로만 재시도하고 서로 다른 유효 날짜는 직접 검토한다',async t=>{
 t.after(()=>{delete globalThis.document})
 globalThis.document={createElement:()=>({getContext:()=>({drawImage(){}})})}
 const faint=sample.replace('2027.01.23 18:42 21','')
 const scan={data:{text:faint,blocks:[{paragraphs:[{lines:[{text:'Date of departure',words:[
  {text:'Date',bbox:{x0:100,y0:120,y1:140}},{text:'departure',bbox:{x1:280,y1:140}}]}]}]}]}}
 const read=async values=>{
  const inputs=[scan,scan,...values.map(text=>({data:{text}}))]
  const worker={setParameters:async()=>{},recognize:async()=>inputs.shift()}
  const result=await readCoach(worker,{width:1500,height:1100},faint,day)
  assert.equal(inputs.length,0)
  return result
 }
 assert.deepEqual(await read(['',day,day]),{...full,time:''})
 assert.deepEqual(await read([day,'2027-01-24']),{vehicle:'coach',date:'',time:'',amount:0})
})

test('충전·취소·미결제·예상 요금 및 다른 수단은 추가 인식 대상에서 제외한다',async()=>{
 for(const stop of ['충전','잔액','승인 취소','환불','미결제','예상 요금','정기권','승인 거절','KTX','택시','지하철']){
  const text=sample+'\n'+stop
  assert.deepEqual(printedCoach([sample,text]),{})
  assert.deepEqual(await readCoach(null,null,text,day),{})
 }
 assert.deepEqual(printedCoach(['버스 승차권 요금 12,300원']),{})
})

test('이름·연락처·예매번호와 근거 없는 숫자는 결과에 담지 않는다',()=>{
 const raw='예시 가입자\n예매번호 000000000\n'+sample.replace('요금 12,300원','거리 123.000')
 assert.deepEqual(printedCoach([raw,raw]),{...full,amount:0})
})

test('세로로 긴 이미지의 재판독은 원본 비율을 유지하고 400만 화소 이내로 제한한다',async t=>{
 const sizes=[]
 t.after(()=>{delete globalThis.document})
 globalThis.document={createElement:()=>({getContext:()=>({drawImage:(_,x,y,w,h)=>sizes.push([w,h])}),toDataURL:()=>''})}
 const faint=sample.replace('2027.01.23 18:42 21','')
 const worker={setParameters:async()=>{},recognize:async()=>({data:{text:faint}})}
 await readCoach(worker,{width:240,height:2400},faint,day)
 assert.equal(sizes.length,2)
 for(const [w,h] of sizes){
  assert.equal(h,w*10)
  assert.ok(h<=2800&&w*h<=4000000)
 }
})

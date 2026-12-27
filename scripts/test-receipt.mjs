import assert from 'node:assert/strict'
import test from 'node:test'
import {fareHistory,formatFare,parseFare,typedFare} from '../app/application-flow.ts'
import {ktxFare,newKtxDraft,readReceipts,receiptLimit,splitKtxFare} from '../app/receipt-files.ts'

test('금액은 쉼표를 붙여 보여도 같은 값으로 읽는다',()=>{
 for(const [raw,shown] of [['0','0'],['950','950'],['1550','1,550'],['18500','18,500'],['1000000','1,000,000']]){
  assert.equal(formatFare(raw),shown)
  assert.equal(parseFare(shown),Number(raw))
 }
 for(const raw of ['','1.2','-100','1,20'])assert.equal(formatFare(raw),raw)
})

test('입력 중에는 커서가 같은 숫자 뒤에 머문다',()=>{
 assert.deepEqual(typedFare('18500',5,false),{value:'18,500',caret:6})
 assert.deepEqual(typedFare('1,8500',2,false,false,'1,850'),{value:'18,500',caret:1})
 assert.deepEqual(typedFare('1,50',4,false,false,'1,500'),{value:'150',caret:3})
 assert.deepEqual(typedFare('',0,false),{value:'',caret:0})
})

test('붙여넣은 값이 금액으로 읽히지 않으면 다른 금액으로 바꾸지 않는다',()=>{
 assert.equal(typedFare('18,500원',7,true).value,'18,500')
 assert.equal(typedFare('１２３００',5,true).value,'12,300')
 for(const raw of ['1,20','1 500','-100','1,500,000'])assert.equal(typedFare(raw,raw.length,true).value,raw,raw)
 assert.equal(typedFare('',0,true).value,'')
})

test('쉼표 앞에서 Delete를 눌러도 커서가 같은 위치에 갇히지 않는다',()=>{
 assert.deepEqual(typedFare('1234',1,false,true),{value:'1,234',caret:2})
 assert.deepEqual(typedFare('1234',1,false),{value:'1,234',caret:1})
 assert.deepEqual(typedFare('1,2345',6,false,false,'1,234'),{value:'12,345',caret:6})
})

test('직접 입력한 잘못된 쉼표는 임의의 금액으로 바꾸지 않는다',()=>{
 let value=''
 for(const c of '10,50')value=typedFare(value+c,value.length+1,false,false,value).value
 assert.equal(value,'10,50')
 assert.equal(parseFare(value),null)
 assert.equal(typedFare('10,50',5,false).value,'10,50')
 assert.equal(parseFare(typedFare(value+'0',6,false,false,value).value),10500)
})

test('숫자 입력 후 쉼표가 추가되어도 입력 취소와 재실행이 가능하다',()=>{
 const h=fareHistory()
 let value=''
 for(const c of '12345'){
  const next=typedFare(value+c,value.length+1,false,false,value).value
  h.record(value,next,true)
  value=next
 }
 assert.equal(value,'12,345')
 assert.equal(h.restore(value,false),'')
 assert.equal(h.restore('',true),value)
 h.record(value,'1,235',false)
 assert.equal(h.restore('1,235',false),value)
 h.record(value,'9,000',false)
 assert.equal(h.restore('9,000',true),'9,000')
 assert.equal(h.restore('3,000',false),'3,000')
})

const first={name:'one.jpg',size:110,src:'one'}
const second={name:'two.jpg',size:220,src:'two'}
const before=[first,second]
const convert=async file=>{if(!file.src)throw Error('손상된 사진');return file.src}

test('교체가 실패하거나 같은 사진이면 이전 사진과 판독 결과를 유지한다',async()=>{
 for(const bad of [{name:'bad.png'},second]){
  const {next,problems}=await readReceipts(before,[bad],0,convert)
  assert.equal(next,before)
  assert.equal(problems.length,1)
 }
 assert.equal((await readReceipts(before,[first],0,convert)).next,before)
 const other={name:'other.jpg',src:'three',size:500}
 assert.deepEqual((await readReceipts(before,[other],0,convert)).next,[other,second])
 assert.deepEqual(before,[first,second])
})

test('한 장을 열지 못해도 함께 선택한 정상 사진은 유지한다',async()=>{
 const {next,problems}=await readReceipts([],[{name:'broken.png'},second],-1,convert)
 assert.deepEqual(next,[second])
 assert.match(problems[0],/broken.png/)
 assert.equal(receiptLimit(true),1)
 assert.equal(receiptLimit(false),2)
})

test('혼합 신청에서 택시와 일반 영수증을 사진별로 구분하고 교체 시 원래 방향을 유지한다',async()=>{
 const {next:pics}=await readReceipts([first],[second],-1,convert,'outbound')
 assert.equal(pics[0].taxi,undefined)
 assert.deepEqual(pics[1].taxi,{file:second,direction:'outbound'})
 const changed={name:'changed.png',src:'new',size:800}
 const {next}=await readReceipts(pics,[changed],1,convert,'inbound')
 assert.deepEqual(next[1].taxi,{file:changed,direction:'outbound'})
 assert.equal((await readReceipts(pics,[changed],0,convert,'inbound')).next[0].taxi,undefined)
 assert.equal((await readReceipts(pics,[{name:'bad.png'}],1,convert)).next,pics)
})

test('KTX 사진을 바꾸면 방향만 유지하고 역·일시·운임은 새로 입력한다',async()=>{
 const {next}=await readReceipts([],[first],-1,convert,{ktx:'outbound'})
 assert.deepEqual(next[0],{...first,ktx:newKtxDraft('outbound')})
 const completed=[{...next[0],ktx:{...next[0].ktx,station:'용산',date:'2026-12-28',time:'19:15',fare:'38,000'}}]
 assert.equal((await readReceipts(completed,[first],0,convert)).next,completed)
 assert.equal((await readReceipts(completed,[{}],0,convert)).next,completed)
 assert.deepEqual((await readReceipts(completed,[second],0,convert,'inbound')).next,
  [{...second,ktx:newKtxDraft('outbound')}])
 assert.deepEqual((await readReceipts([first],[second],0,convert,{ktx:'inbound'})).next,[second])
})

test('방향별 운임은 KTX만 있으면 해당 방향 합계, 환승이 가능하면 별도 입력액이다',()=>{
 const rail={...first,ktx:{...newKtxDraft('inbound'),fare:'59,800'}}
 const back={...second,ktx:newKtxDraft('outbound')}
 const taxi={...second,taxi:{direction:'inbound',file:second}}
 const taxiBack={...second,taxi:{direction:'outbound',file:second}}
 assert.equal(ktxFare([taxi],'inbound',23000),0)
 assert.equal(ktxFare([{...first,ktx:newKtxDraft('inbound')},back],'inbound',59000),59000)
 assert.equal(ktxFare([rail,back],'outbound',41000),41000)
 assert.equal(splitKtxFare([rail,taxiBack],'inbound'),false)
 // Removing or reversing the transfer must not inflate a fare already entered.
 assert.equal(ktxFare([rail],'inbound',82800),59800)
 assert.equal(ktxFare([rail,taxiBack],'inbound',82800),59800)
 for(const photos of [[rail,taxi],[taxi,rail],[second,rail]]){
  assert.equal(splitKtxFare(photos,'inbound'),true)
  assert.equal(ktxFare(photos,'inbound',82800),59800)
  assert.equal(ktxFare(photos,'outbound',0),0)
 }
 for(const fare of ['','1,20','-1'])assert.equal(ktxFare([{...rail,ktx:{...rail.ktx,fare}},taxi],'inbound',82800),0)
})

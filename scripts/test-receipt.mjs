import assert from 'node:assert/strict'
import test from 'node:test'
import {formatFare,parseFare,submitProblem,typedFare} from '../app/application-flow.ts'
import {faq,receiptQuestion} from '../app/faq.ts'
import {hideInfo,keepInfo,receiptSamples} from '../app/receipt-guide.ts'
import {fileSize,maxPhotoMB,photoProblem,receiptLimit} from '../app/receipt-files.ts'

test('금액은 쉼표를 붙여 보여도 같은 값으로 읽는다',()=>{
 for(const [raw,shown] of [['0','0'],['950','950'],['1550','1,550'],['18500','18,500'],['1000000','1,000,000']]){
  assert.equal(formatFare(raw),shown)
  assert.equal(parseFare(shown),Number(raw))
 }
 for(const raw of ['','1.2','-100','1,20'])assert.equal(formatFare(raw),raw)
})

test('입력 중에는 커서가 같은 숫자 뒤에 머문다',()=>{
 assert.deepEqual(typedFare('18500',5,false),{value:'18,500',caret:6})
 assert.deepEqual(typedFare('1,8500',2,false),{value:'18,500',caret:1})
 assert.deepEqual(typedFare('1,50',4,false),{value:'150',caret:3})
 assert.deepEqual(typedFare('',0,false),{value:'',caret:0})
})

test('붙여넣은 값이 금액으로 읽히지 않으면 다른 금액으로 바꾸지 않는다',()=>{
 assert.equal(typedFare('18,500원',7,true).value,'18,500')
 assert.equal(typedFare('１２３００',5,true).value,'12,300')
 for(const raw of ['1,20','1 500','-100','1,500,000'])assert.equal(typedFare(raw,raw.length,true).value,raw,raw)
 assert.equal(typedFare('',0,true).value,'')
})

test('첨부 오류는 원인에 맞게 안내한다',()=>{
 const file=(name,type,size=1000)=>({name,type,size})
 assert.match(photoProblem('open',file('a.heic','image/heic')),/지원하지 않아요/)
 assert.match(photoProblem('open',file('a.HEIC','')),/지원하지 않아요/)
 assert.match(photoProblem('open',file('a.JPG','')),/손상/)
 assert.match(photoProblem('open',file('a.png','image/png')),/손상/)
 assert.match(photoProblem('large',file('a.png','image/png',15.5*1024*1024)),new RegExp('15.5MB, 한 장당 최대 '+maxPhotoMB+'MB'))
 assert.equal(fileSize(10),'1KB')
 assert.equal(fileSize(58*1024),'58KB')
 assert.equal(fileSize(3.2*1024*1024),'3.2MB')
})

test('제출 실패는 접수 여부가 불확실할 때와 확실할 때를 구분한다',()=>{
 for(const status of [0,500])assert.equal(submitProblem(status).records,true)
 assert.match(submitProblem(-1).title,/인터넷 연결/)
 assert.equal(submitProblem(-1).records,undefined)
 assert.equal(submitProblem(409,'이미 접수된 영수증입니다. 내 신청을 먼저 확인하세요.').duplicate,true)
 assert.equal(submitProblem(409,'이미 신청한 방향이 포함돼 있어요.').duplicate,undefined)
 assert.match(submitProblem(400,'실부담액과 동의 항목을 확인해 주세요.').help,/실부담액/)
 assert.match(submitProblem(503).title,/업로드하지 못했어요/)
})

test('영수증 예시와 이용 안내가 같은 제한과 문구를 쓴다',()=>{
 assert.deepEqual(receiptSamples.map(s=>s.tab),['택시','철도','시외·고속버스','버스·지하철'])
 for(const s of receiptSamples)assert(parseFare(s.amount)>0&&s.hidden.includes('카드번호'),s.id)
 assert.equal(keepInfo.length,4);assert(hideInfo.length>=5)
 const fare=faq({cap:100000,responseMinutes:45}).fare
 assert(fare.some(([title])=>title===receiptQuestion))
 const upload=fare.find(([title])=>title.includes('첨부되지'))[1]
 assert(upload.includes(maxPhotoMB+'MB')&&upload.includes('최대 '+receiptLimit(false)+'장')&&upload.includes(receiptLimit(true)+'장까지'))
})

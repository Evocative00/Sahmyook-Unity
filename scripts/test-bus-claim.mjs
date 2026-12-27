import assert from 'node:assert/strict'
import test from 'node:test'
import {guidedTotals,draftAmounts,changeDirection} from '../app/guided-flow.ts'
import {readReceipts} from '../app/receipt-files.ts'
import {checkClaimReceipts} from '../app/kakao-claim.ts'
import {ktxHold} from '../app/ktx-checkin.ts'

const day='2026-12-28'
const photo={name:'example.jpg',size:123,src:'local-image'}
const metro={mode:'transit',direction:'inbound',fare:'1,750',photo}
const express={mode:'coach',direction:'inbound',fare:'12,300원',departure:{date:day,time:'10:20'},
 photo:{...photo,src:'local-ticket'}}
const reading={date:day,time:'13:05',amount:1750,vehicle:'subway',nearby:true,flags:[]}
const transit={kind:'transit',direction:'inbound',inbound:1750,outbound:0,date:'',time:'',reading}
const coach={kind:'coach',direction:'inbound',inbound:12300,outbound:0,date:day,time:'10:20',
 reading:{date:day,time:'10:20',amount:12300,vehicle:'coach',nearby:false,flags:[]}}
const rail={kind:'ktx',direction:'inbound',station:'서울',date:day,time:'12:10',amount:35000}
const taxi={kind:'kakao',direction:'inbound',trip:{date:day,start:'13:30',end:'13:44',amount:8900,
 confirmed:true,origin:{state:'outside'},destination:{state:'campus',label:'삼육대학교'}}}
const check=(raw,inbound=1750,outbound=0,patch={})=>
 checkClaimReceipts(raw,{inbound,outbound,group:false,eventDate:day,photoCount:raw.length,...patch})
const reviews=(...args)=>{
 const result=check(...args)
 assert.ok(result.items,result.error)
 return result.items.map(item=>item.receipt)
}
const orders=(a,b)=>[[a,b],[b,a]]

test('한 장의 왕복 이용 내역에서 두 금액을 구분하고 지원 한도는 합계에만 적용한다',()=>{
 const round={...metro,returnFare:'１，６５０원'}
 const result=guidedTotals([round],3000)
 assert.deepEqual(result,{inbound:1750,outbound:1650,total:3400,amount:3000,problem:'',
  photos:[{...photo,bus:{kind:'transit',direction:'both',inbound:1750,outbound:1650,date:'',time:''}}]})
 const combined={...result.photos[0].bus,reading:{...reading,amount:3400}}
 const [review]=reviews([combined],1750,1650)
 assert.equal(review.level,'manual')
 assert.match(review.reasons.join(' '),/왕복/)
 for(const [a,b] of [[1700,1700],[1750,0],[1750,1250],[1750,1651]])assert(check([combined],a,b).error)
 assert.deepEqual(draftAmounts([round]),[{mode:'transit',direction:'inbound',fare:'1,750',returnFare:'１，６５０원'}])
 assert.equal(photo.bus,undefined)
})

test('왕복에서 편도 전환 시 선택한 방향의 금액만 남긴다',()=>{
 const both={...metro,returnFare:'1,650'}
 for(const [direction,inbound,outbound] of [['inbound',1750,0],['outbound',0,1650]]){
  const leg=changeDirection(both,direction)
  assert.equal(leg.returnFare,undefined)
  const result=guidedTotals([leg],5000)
  assert.equal(result.problem,'')
  assert.deepEqual([result.inbound,result.outbound],[inbound,outbound])
  assert.equal(result.photos[0].bus.direction,direction)
 }
 assert.equal(changeDirection({...metro,returnFare:''},'outbound').fare,'')
 assert.equal(changeDirection(express,'outbound').departure,undefined)
})

test('동일한 사진은 중복 첨부하지 않고 서로 다른 두 시내교통 요금은 같은 방향으로 합산한다',async()=>{
 const pics=[photo]
 const duplicate=await readReceipts(pics,[{name:'another.jpg',size:123}],-1,async()=>photo.src)
 assert.equal(duplicate.next,pics)
 assert.equal(duplicate.problems.length,1)
 const second={...transit,inbound:1500,reading:{...reading,time:'13:45',vehicle:'bus',amount:1500}}
 assert.deepEqual(reviews([transit,second],3250).map(r=>r.inbound),[1750,1500])
 assert(check([transit,second],1750).error)
})

test('방향이나 사진이 없거나 왕복 중 한 금액이 잘못된 경우 제출하지 않는다',()=>{
 for(const patch of [{direction:null},{photo:undefined},{photo:{...photo,ktx:{}}},{photo:{...photo,taxi:{}}},
  {direction:'outbound',returnFare:'1650'}])assert(guidedTotals([{...metro,...patch}],40000).problem)
 for(const s of ['','0','-10','10.5','1,00','1,000,001']){
  assert(guidedTotals([{...metro,fare:s}],40000).problem,s)
  assert(guidedTotals([{...metro,returnFare:s}],40000).problem,s)
 }
 assert(guidedTotals([{...metro,fare:'999999'},express],40000).problem)
})

test('시외·고속버스와 시내 환승을 같은 방향으로 합산해 사진 순서대로 검토한다',()=>{
 for(const legs of orders(metro,express)){
  const result=guidedTotals(legs,50000)
  assert.equal(result.problem,'')
  assert.deepEqual([result.inbound,result.outbound,result.amount],[14050,0,14050])
  const raw=result.photos.map(p=>({...p.bus,reading:p.bus.kind==='transit'?reading:coach.reading}))
  assert.deepEqual(raw,legs.map(l=>l===metro?transit:coach))
  assert.deepEqual(reviews(raw,14050),raw.map(r=>({...r,level:'ok',reasons:[]})))
  for(const n of [12300,14049,14051])assert(check(raw,n).error)
 }
 const back=guidedTotals([metro,{...express,direction:'outbound'}],50000)
 assert.deepEqual([back.inbound,back.outbound,back.amount],[1750,12300,14050])
 assert.deepEqual(back.photos[1].bus,{kind:'coach',direction:'outbound',inbound:0,outbound:12300,date:day,time:'10:20'})
 assert.deepEqual(draftAmounts([express]),[{mode:'coach',direction:'inbound',fare:'12,300원'}])
})

test('편도 방향, 금액, 사진 수, 단체 정산 및 임의 필드를 검증한다',()=>{
 for(const patch of [{direction:'both'},{direction:'outbound'},{direction:null},{outbound:10},{inbound:0},
  {inbound:-1},{inbound:'1750'},{inbound:1750.5},{inbound:1000001},{date:day},{time:'13:05'},
  {rawText:'private'},{reasons:[]},{level:'ok'},{approved:true}])assert(check([{...transit,...patch}]).error,JSON.stringify(patch))
 assert(check([transit],0,1750).error)
 assert(check([transit],1750,1).error)
 assert(check([transit],1750,0,{photoCount:2}).error)
 assert(check([transit,transit,transit],5250).error)
 assert(check([{...transit,inbound:0,outbound:1750,direction:'outbound'}],0,1750,{group:true}).error)
})

test('시외·고속버스는 출발 일시와 행사 설정을 검증하고 동일 방향 두 장을 거절한다',()=>{
 for(const patch of [{time:''},{time:'24:00'},{date:'2026-02-29'},{date:''},{direction:'both',outbound:500}])
  assert(check([{...coach,...patch}],12300,patch.outbound||0).error,JSON.stringify(patch))
 assert(check([coach],12300,0,{eventDate:'2026-12-29'}).error)
 assert.match(check([coach,coach],24600).error,/한 장/)
 const back={...coach,direction:'outbound',inbound:0,outbound:12300,time:'18:00',reading:{...coach.reading,time:'18:00'}}
 assert.deepEqual(reviews([coach,back],12300,12300).map(r=>r.level),['ok','ok'])
})

test('판독 원문과 정류장·식별 정보는 버리고 잘못된 판독은 직접 검토로 돌린다',()=>{
 const extra={...reading,rawText:'private',station:'private',card:'private',flags:['pass','pass']}
 const [saved]=reviews([{...transit,reading:extra}])
 assert.deepEqual(saved.reading,{...reading,flags:['pass']})
 assert.doesNotMatch(JSON.stringify(saved),/private/)
 for(const patch of [{date:'2026-13-28'},{time:'24:10'},{vehicle:'other'},{nearby:1},{flags:['private']},
  {amount:-1},{amount:'1750'},{amount:123.4},{amount:1000001}]){
  const [result]=reviews([{...transit,reading:{...reading,...patch}}])
  assert.equal(result.level,'manual')
  assert.deepEqual(result.reading,{date:'',time:'',amount:0,vehicle:'',nearby:false,flags:['unreadable']})
 }
 assert.equal(reviews([{...transit,reading:undefined}])[0].level,'manual')
})

test('판독 불일치·취소·충전과 경로·환승 확인 사유를 구분한다',()=>{
 for(const [patch,level] of [
  [{amount:1800},'alert'],[{vehicle:'coach'},'alert'],[{flags:['balance']},'alert'],[{flags:['cancel']},'alert'],
  [{flags:['estimate']},'alert'],[{flags:['pass']},'manual'],[{flags:['multiple']},'manual'],
  [{flags:['ambiguous']},'manual'],[{nearby:false},'manual'],[{date:'2026-12-27'},'manual']
 ]){
  const [result]=reviews([{...transit,reading:{...reading,...patch}}])
  assert.equal(result.level,level)
  assert.ok(result.reasons.length)
  assert.equal(result.inbound,1750)
 }
 const [wrongTime]=reviews([{...coach,time:'10:21'}],12300)
 assert.equal(wrongTime.level,'alert')
 assert.match(wrongTime.reasons.join(' '),/출발 일시/)
})

test('KTX·시내교통 환승과 KTX·고속버스 왕복에서 첨부 순서와 무관하게 금액과 인증 시각을 확인한다',()=>{
 const back={...coach,inbound:0,outbound:12300,direction:'outbound',time:'18:15',reading:{...coach.reading,time:'18:15'}}
 const at=Date.parse(day+'T15:25:00+09:00'),later=Date.parse(day+'T19:00:00+09:00')
 for(const pair of orders(rail,transit)){
  assert.deepEqual(reviews(pair,36750).map(r=>r.kind),pair.map(r=>r.kind))
  assert(check(pair,36749).error)
  assert(check(pair,36751).error)
  assert(check(pair,35000,1750).error)
 }
 for(const pair of orders(rail,back)){
  const tickets=reviews(pair,35000,12300)
  assert.deepEqual(tickets.map(r=>r.kind),pair.map(r=>r.kind))
  assert(ktxHold(tickets,null,at))
  assert(ktxHold(tickets,at,at))
  assert.equal(ktxHold(tickets,at,later),'')
  assert(ktxHold(tickets,later,later))
 }
})

test('버스와 카카오 T를 함께 제출하면 같은 방향의 버스 금액을 뺀 나머지만 택시와 비교한다',()=>{
 for(const bus of [transit,coach]){
  const sum=bus.inbound+taxi.trip.amount
  for(const pair of orders(bus,taxi)){
   const result=reviews(pair,sum)
   assert.deepEqual(result.map(r=>r.kind),pair.map(r=>r.kind))
   assert.deepEqual(result.find(r=>r.kind==='kakao').reasons,[])
   assert.match(reviews(pair,sum+100).find(r=>r.kind==='kakao').reasons.join(' '),/신청 금액/)
   assert(check(pair,bus.inbound).error)
   assert(check(pair,sum,100).error)
  }
 }
 const otherWay={...transit,direction:'outbound',inbound:0,outbound:1750}
 assert.deepEqual(reviews([taxi,otherWay],8900,1750)[0].reasons,[])
})

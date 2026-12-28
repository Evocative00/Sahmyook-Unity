import assert from 'node:assert/strict'
import test from 'node:test'
import {assessKakaoTrip,checkClaimReceipts} from '../app/kakao-claim.ts'
import {ktxAt} from '../app/ktx.ts'

const day='2026-12-28'
const campus={state:'campus',label:'삼육대학교'}
const outside={state:'outside'}
const trip={date:day,start:'17:01',end:'17:26',amount:12000,confirmed:true,origin:outside,destination:campus}
const inbound={kind:'kakao',direction:'inbound',trip}
const outbound={kind:'kakao',direction:'outbound',trip:{...trip,start:'20:03',end:'20:13',origin:campus,destination:outside}}
const other={kind:'other'}
const toSeoul={kind:'ktx',direction:'inbound',station:'서울',date:'2026-12-27',time:'23:59',amount:12000}
const fromSeoul={kind:'ktx',direction:'outbound',station:'용산',date:'2026-12-29',time:'00:00',amount:12000}
const fare={inbound:12000,outbound:0,group:false,photoCount:1,eventDate:day}
const round={photoCount:2,outbound:12000}
const joint={inbound:0,outbound:12000,group:true}
const check=(raw,changes)=>checkClaimReceipts(raw,{...fare,...changes})
const reviews=(raw,changes)=>check(raw,changes).items.map(item=>item.receipt)

test('교내 주차비는 해당 행사에서 개인별 실결제 한 건만 받는다',()=>{
 const parking={kind:'parking',amount:12000},charge={inbound:0,outbound:12000}
 assert.deepEqual(reviews([parking],charge),[parking])
 for(const patch of [{group:true},{eventDate:'2026-12-29'},{inbound:1},{outbound:11999},{photoCount:2}]){
  assert(check([parking],{...charge,...patch}).error)
 }
 for(const amount of [0,-1,1.5,1000001,'12000',null])assert(check([{...parking,amount}],{inbound:0,outbound:amount}).error)
 assert(check([{...parking,vehicle:'unnecessary'}],charge).error)
 for(const otherProof of [parking,other,inbound,fromSeoul]){
  assert(check([parking,otherProof],round).error)
  assert(check([otherProof,parking],round).error)
 }
})

test('KTX는 서울·용산·청량리 도착일 27~28일, 출발일 28~29일을 한국 시간으로 대조한다',()=>{
 for(const station of ['서울','용산','청량리']){
  for(const date of ['2026-12-27',day]){
   const ticket={...toSeoul,date,station}
   assert.deepEqual(reviews([ticket]),[ticket])
  }
  for(const date of [day,'2026-12-29']){
   const ticket={...fromSeoul,date,station}
   assert.deepEqual(reviews([ticket],{inbound:0,outbound:12000}),[ticket])
  }
 }
 assert.equal(ktxAt(toSeoul),Date.UTC(2026,11,27,14,59))
 assert.equal(ktxAt(fromSeoul),Date.UTC(2026,11,28,15,0))
 for(const date of ['2026-12-26','2026-12-29','2027-12-27','2026-12-28T00:00'])assert(check([{...toSeoul,date}]).error)
 for(const date of ['2026-12-27','2026-12-30','2027-12-29'])assert(check([{...fromSeoul,date}],{inbound:0,outbound:12000}).error)
 assert(check([toSeoul],{eventDate:'2026-12-29'}).error)
})

test('KTX 필수 항목과 실부담액은 직접 검증하며 위치 인증값 등 추가 필드는 받지 않는다',()=>{
 for(const patch of [{direction:'return'},{station:'수서'},{station:'광명'},{station:''},{station:['청량리']},{date:null},{time:'24:00'},
  {time:'10:60'},{time:'4:00'},{time:'12:34:56'},{time:1234},{amount:0},{amount:-1},{amount:12.5},{amount:'12000'},
  {amount:1000001},{amount:11999},{amount:12001},{checkinAt:1},{manual:true},{raw:'private'}]){
  assert(check([{...toSeoul,...patch}]).error,JSON.stringify(patch))
 }
 assert(check([fromSeoul],joint).error)
 assert(check([fromSeoul]).error)
 assert(check([toSeoul],{outbound:12000}).error)
 assert(check([toSeoul,toSeoul],{photoCount:2,inbound:24000}).error)
 assert(check([toSeoul,{...other,ktx:toSeoul}],round).error)
})

test('왕복 KTX의 사진 순서와 무관하게 상경편 도착 후에만 귀가편이 출발할 수 있다',()=>{
 const arrive={...toSeoul,station:'청량리',date:day,time:'14:10'}
 const depart={...fromSeoul,date:day,time:'18:30'}
 for(const pair of [[toSeoul,fromSeoul],[depart,arrive],[arrive,outbound],[inbound,depart]]){
  assert.deepEqual(reviews(pair,round).map(r=>r.kind),pair.map(r=>r.kind))
 }
 for(const time of ['14:10','06:59'])assert(check([{...depart,time},arrive],round).error)
 assert(check([{...arrive,amount:10000},depart],round).error)
})

test('KTX와 같은 방향의 교통비는 열차 운임을 빼고 택시 판독액을 대조한다',()=>{
 const shared={photoCount:2,inbound:24000}
 for(const pair of [[toSeoul,inbound],[inbound,toSeoul]]){
  const result=reviews(pair,shared)
  assert.deepEqual(result.find(r=>r.kind==='kakao').reasons,[])
  assert.deepEqual(result.find(r=>r.kind==='ktx'),toSeoul)
  assert(check(pair,{photoCount:2}).error)
  assert(check(pair,{...shared,outbound:12000}).error)
 }
 assert.deepEqual(reviews([fromSeoul,outbound],{...shared,inbound:0,outbound:24000})[1].reasons,[])
 assert.match(reviews([inbound,toSeoul],{...shared,inbound:25000})[0].reasons.join(' '),/신청 금액/)
 assert.deepEqual(reviews([other,toSeoul],shared),[other,toSeoul])
 assert.deepEqual(reviews([toSeoul,other],round),[toSeoul,other])
})

test('사진 수만큼 영수증 종류를 명시해야 하며 다른 이름과 임의 필드는 받지 않는다',()=>{
 for(const raw of [undefined,{},[],[null],[{kind:'taxi'}],[{kind:'Kakao'}],[{...other,direction:'inbound'}],
  [{kind:'kakao',direction:'inbound'}],[{...inbound,manual:false}],[{...inbound,direction:'return'}],
  [{...inbound,trip:'untrusted'}],[{...inbound,reasons:[]}],[inbound,other]])assert(check(raw).error)
 assert(check([other,other,other],{photoCount:3}).error)
 assert.deepEqual(reviews([other]),[other])
 assert.deepEqual(reviews([other],{outbound:1500}),[other])
})

test('판독 일치 시 방향과 사유 목록만 제공하고 원시 OCR과 주소는 전달하지 않는다',()=>{
 const privateTrip={...trip,raw:'sensitive',origin:{...outside,address:'sensitive'},proof:'sensitive'}
 const result=check([{...inbound,trip:privateTrip}])
 assert.deepEqual(result.items[0].receipt,{kind:'kakao',direction:'inbound',reasons:[]})
 assert.equal(result.items[0].comparison,day+'/17:01/17:26/12000')
 assert(!JSON.stringify(result).includes('sensitive'))
 assert(!JSON.stringify(result.items[0].receipt).includes(day))
})

test('왕복·일반 교통 혼합은 사진 순서를 지키고 카카오 T 한 장으로 반대 방향을 대신할 수 없다',()=>{
 for(const pair of [[inbound,outbound],[inbound,other],[other,outbound],[other,other]]){
  const result=reviews(pair,round)
  assert.deepEqual(result.map(r=>r.kind),pair.map(r=>r.kind))
  assert(result.every(r=>r.kind==='other'||!r.reasons.length))
 }
 assert(check([inbound],{outbound:11000}).error)
 assert(check([outbound]).error)
 assert(check([inbound,inbound],round).error)
 assert(check([outbound,outbound],round).error)
})

test('택시 두 번 환승하면 동일 방향의 두 장을 허용하고 합계를 직접 대조한다',()=>{
 const items=reviews([inbound,{...inbound,trip:{...trip,start:'17:30',end:'17:40'}}],{photoCount:2,inbound:24000})
 for(const r of items)assert.match(r.reasons.join(' '),/같은 방향의 택시 두 건/)
})

test('조별 정산은 오는 길과 귀갓길 각각 해당 방향 카카오 T 한 장만 받는다',()=>{
 for(const [bill,photo,opposite] of [[joint,outbound,inbound],[{group:true},inbound,outbound]]){
  for(const item of [opposite,other,toSeoul])assert(check([item],bill).error)
  assert(check([photo,other],{...bill,photoCount:2}).error)
  assert(check([photo],{...bill,inbound:12000,outbound:12000}).error)
  assert.deepEqual(reviews([photo],bill),[{kind:'kakao',direction:photo.direction,reasons:[]}])
  assert.match(reviews([{kind:'kakao',direction:photo.direction,manual:true}],bill)[0].reasons.join(' '),/판독 불가/)
 }
})

test('수동 검토 요청은 판독 일치 여부와 무관하게 남긴다',()=>{
 for(const item of [{kind:'kakao',direction:'inbound',manual:true},{...inbound,manual:true}]){
  assert.match(reviews([item])[0].reasons.join(' '),/판독 불가/)
 }
})

test('서버 설정 행사일·금액과 방향별 학교 위치를 다시 대조하며 잘못된 판독은 원본 검토로 보낸다',()=>{
 for(const [change,expected] of [
  [{date:'2026-12-29',eventDate:'2026-12-29'},/행사일/],
  [{date:'2026-02-29'},/날짜/],[{start:'24:00'},/시간/],
  [{amount:11900},/신청 금액/],[{confirmed:false},/불확실/],
  [{paymentTimeMismatch:true},/결제 시각/],
  [{destination:outside,origin:campus},/도착지/],[{origin:campus},/모두 교내/],
  [{destination:{state:'near'}},/학교 인근/],[{destination:{state:'unknown'}},/학교 위치/],
  [{destination:{state:'campus',label:'비공개 주소'}},/판독 불가/],
  [{amount:'12000'},/판독 불가/],[{origin:null},/판독 불가/]
 ]){
  const [r]=reviews([{...inbound,trip:{...trip,...change}}])
  assert.match(r.reasons.join(' '),expected)
  assert(!JSON.stringify(r).includes('비공개 주소'))
 }
 assert.match(assessKakaoTrip(trip,'outbound',day,12000).reasons.join(' '),/출발지/)
 assert.match(assessKakaoTrip(trip,'inbound','2026-12-29',12000).reasons.join(' '),/행사일/)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import {assessKakaoTrip,checkClaimReceipts} from '../app/kakao-claim.ts'

const day='2026-12-28'
const campus={state:'campus',label:'삼육대학교'}
const outside={state:'outside'}
const trip={date:day,start:'17:01',end:'17:26',amount:12000,confirmed:true,origin:outside,destination:campus}
const inbound={kind:'kakao',direction:'inbound',trip}
const outbound={kind:'kakao',direction:'outbound',trip:{...trip,start:'20:03',end:'20:13',origin:campus,destination:outside}}
const other={kind:'other'}
const fare={inbound:12000,outbound:0,group:false,photoCount:1,eventDate:day}
const round={photoCount:2,outbound:12000}
const joint={inbound:0,outbound:12000,group:true}
const check=(raw,changes)=>checkClaimReceipts(raw,{...fare,...changes})
const reviews=(raw,changes)=>check(raw,changes).items.map(item=>item.receipt)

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

test('공동 정산은 귀갓길 카카오 T 한 장만 받는다',()=>{
 for(const item of [inbound,other])assert(check([item],joint).error)
 assert(check([outbound,other],{...joint,photoCount:2}).error)
 assert(check([outbound],{...joint,inbound:1}).error)
 assert.deepEqual(reviews([outbound],joint),[{kind:'kakao',direction:'outbound',reasons:[]}])
 assert.match(reviews([{kind:'kakao',direction:'outbound',manual:true}],joint)[0].reasons.join(' '),/판독 불가/)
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

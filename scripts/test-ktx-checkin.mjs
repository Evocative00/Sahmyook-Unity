import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gestureExample} from '../app/ktx-gesture.ts'
import {inWindow,checkinHold,ktxHours,ktxWindow,ktxGestures,ktxDuration,missionExpiry,photoInviteDeadline,requiresCheckin} from '../app/ktx-checkin.ts'
import {missionPhoto,reviewQueue} from '../app/mission-photo.ts'
import {liveCameraFrame,missionFrame} from '../app/ktx-camera.ts'
import {assemblyHours,assemblyPhase,assemblyStart,assemblyEnd,noticeHidden,noticeHideMs,noticeKey} from '../app/assembly-time.ts'

const now=Date.parse('2026-12-28T15:12:10+09:00')
const formerCutoff=Date.parse('2026-12-29T03:00:00+09:00')
test('총회 당일 단계에서는 23시에 슬로건으로 전환하고 자정과 다음 날 새벽 3시 이후에도 유지한다',()=>{
 const day=Date.parse('2026-12-27T15:00Z')
 assert.equal(assemblyHours,'14:00~23:00')
 assert.equal(assemblyStart,Date.parse('2026-12-28T05:00Z'))
 assert.equal(assemblyPhase(day-1),null)
 assert.equal(assemblyPhase(day),'upcoming')
 assert.equal(assemblyPhase(ktxWindow.start),'upcoming')
 assert.equal(assemblyPhase(assemblyStart-1),'upcoming')
 assert.equal(assemblyPhase(assemblyStart),'started')
 assert.equal(assemblyEnd,Date.parse('2026-12-28T23:00:00+09:00'))
 assert.equal(assemblyPhase(assemblyEnd-1),'started')
 assert.equal(assemblyPhase(assemblyEnd),'extended')
 assert(inWindow(assemblyEnd))
 assert.equal(assemblyPhase(day+86_400_000),'extended')
 assert.equal(assemblyPhase(formerCutoff-1),'extended')
 assert.equal(assemblyPhase(formerCutoff),'extended')
 assert.equal(assemblyPhase(formerCutoff+86_400_000),'extended')
})
test('일정 공지를 숨겨도 새 슬로건은 열리고 슬로건을 숨긴 때부터 24시간만 유지한다',()=>{
 const oldKey='samyook.assembly.2026-12-28.until'
 const values=new Map([[oldKey,String(assemblyEnd-1+86_400_000)]])
 const storage={getItem:key=>values.get(key)??null}
 assert.equal(noticeKey('schedule'),oldKey)
 assert.notEqual(noticeKey('slogan'),oldKey)
 assert.equal(noticeHideMs,86_400_000)
 assert(noticeHidden(assemblyEnd-1,'schedule',storage))
 assert(!noticeHidden(assemblyEnd,'slogan',storage))
 const click=Date.parse('2026-12-29T01:30:00+09:00')
 assert(!noticeHidden(click,'slogan',storage))
 values.set(noticeKey('slogan'),String(click+noticeHideMs))
 assert(noticeHidden(formerCutoff,'slogan',storage))
 assert(noticeHidden(click+noticeHideMs-1,'slogan',storage))
 assert(!noticeHidden(click+noticeHideMs,'slogan',storage))
})
test('키를 분리하기 전 슬로건에서 이미 선택한 숨김은 원래 만료 시각까지 존중한다',()=>{
 for(const click of [assemblyEnd,Date.parse('2026-12-29T01:30:00+09:00')]){
  const storage={getItem:key=>key===noticeKey('schedule')?String(click+noticeHideMs):null}
  assert(noticeHidden(click,'slogan',storage))
  assert(noticeHidden(click+noticeHideMs-1,'slogan',storage))
  assert(!noticeHidden(click+noticeHideMs,'slogan',storage))
 }
})
test('귀가 동행과 후원·정산은 같은 총회 종료 안내와 24시간 숨김을 공유한다',()=>{
 const end=formerCutoff
 assert.equal(assemblyPhase(end-1,'return'),'finished')
 assert.equal(assemblyPhase(end,'return'),'finished')
 assert.equal(assemblyPhase(end,'settle'),'finished')
 assert.equal(assemblyPhase(end+noticeHideMs,'settle'),'finished')
 assert.equal(assemblyPhase(end,'event'),'extended')
 const values=new Map(['schedule','slogan'].map(key=>[noticeKey(key),String(end+noticeHideMs)]))
 const storage={getItem:key=>values.get(key)??null}
 assert(!noticeHidden(end,'finished',storage))
 values.set(noticeKey('finished'),String(end+noticeHideMs))
 assert(noticeHidden(end+noticeHideMs-1,'finished',storage))
 assert(!noticeHidden(end+noticeHideMs,'finished',storage))
})
test('이번 행사 신규 신청에서 카카오 T만 첨부한 경우에만 현장 인증을 면제한다',()=>{
 const event='2026-12-28',taxi={kind:'kakao'}
 for(const receipts of [[taxi],[taxi,taxi]])assert.equal(requiresCheckin(event,receipts),false)
 for(const kind of ['other','transit','coach','ktx']){
  const proof={kind}
  for(const receipts of [[proof],[taxi,proof],[proof,taxi],[proof,{kind:'other'}]]){
   assert.equal(requiresCheckin(event,receipts),true)
   for(const date of ['','2026-12-27','2027-12-28'])assert.equal(requiresCheckin(date,receipts),false)
  }
 }
})
test('택시 외 교통비는 승인된 사진의 유효한 제출 시각이 필요하며 새벽 3시 이후에도 검토할 수 있다',()=>{
 assert.match(checkinHold(null,now),/한 번/)
 assert.equal(checkinHold(null,formerCutoff),checkinHold(null,now))
 for(const invalid of [ktxWindow.start-1,now+1,now-.5])assert(checkinHold(invalid,now))
 assert.equal(checkinHold(now,now),'')
 assert.equal(checkinHold(ktxWindow.start,formerCutoff+1),'')
})
test('현장 미션은 한국 시간 13시부터 별도 시간 마감 없이 발급하며 각 미션은 5분 뒤 만료된다',()=>{
 const {start}=ktxWindow
 assert.equal(ktxHours,'12월 28일 13:00부터 운영진이 마감할 때까지')
 assert.equal(start,Date.parse('2026-12-28T04:00Z'))
 const oldEnd=Date.parse('2026-12-28T20:00:00+09:00')
 const midnight=Date.parse('2026-12-29T00:00:00+09:00')
 const priorCutoff=Date.parse('2026-12-29T01:06:00+09:00')
 for(const t of [start,oldEnd,assemblyEnd,midnight-1,midnight,priorCutoff,formerCutoff-1,formerCutoff,formerCutoff+1,formerCutoff+86_400_000])assert.equal(inWindow(t),true)
 assert.equal(inWindow(start-1),false)
 assert.equal(ktxDuration,300000)
 assert.equal(missionExpiry(start),start+300000)
 assert.equal(missionExpiry(oldEnd-60000),oldEnd+240000)
 assert.equal(missionExpiry(midnight-60000),midnight+240000)
 assert.equal(missionExpiry(priorCutoff-60000),priorCutoff+240000)
 assert.equal(missionExpiry(formerCutoff-500),formerCutoff+299500)
 assert.equal(checkinHold(formerCutoff-1,formerCutoff+1),'')
 assert.equal(checkinHold(formerCutoff+1,formerCutoff+2),'')
 assert.equal(new Set(ktxGestures).size,5)
})
test('현장 사진 안내는 재발급할 수 있으면 유지하고 마지막 미션은 만료 후 숨긴다',()=>{
 const mission={state:'issued',submitted:null,expires:formerCutoff+120000,attempts:2}
 assert.equal(photoInviteDeadline(mission),Number.POSITIVE_INFINITY)
 assert.equal(photoInviteDeadline({...mission,attempts:3}),mission.expires)
 assert.equal(photoInviteDeadline({...mission,state:'pending',submitted:formerCutoff}),0)
})
test('기존에 발급한 미션 번호에도 같은 손동작을 안내한다',()=>{
 const poses=[/엄지.*따봉/,/브이/,/세 개/,/주먹/,/손바닥/]
 assert.equal(ktxGestures.length,poses.length)
 poses.forEach((pose,i)=>assert.match(ktxGestures[i],pose))
})
test('학생 미션의 손동작 예시와 운영진 검토 항목은 같은 저장 번호를 사용한다',()=>{
 const expected=[['thumb','따봉'],['v','브이(V)'],['three','손가락 세 개'],['fist','주먹'],['palm','손바닥']]
 assert.equal(ktxGestures.length,expected.length)
 const drawings=new Set()
 expected.forEach(([name,pose],index)=>{
  const example=gestureExample(index)
  assert.equal(example.label,ktxGestures[index])
  assert.equal(example.pose,pose)
  assert.equal(example.src,'/checkin-'+name+'.svg')
  const svg=readFileSync(new URL('../public'+example.src,import.meta.url),'utf8')
  assert.match(svg,/<svg\b/)
  drawings.add(svg)
 })
 assert.equal(drawings.size,expected.length)
 assert.equal(gestureExample(-1),null)
 assert.equal(gestureExample(5),null)
})
test('촬영 중인 카메라의 재생 가능한 화면만 사용하고 중단·일시 정지·다른 영상은 거부한다',()=>{
 const track={readyState:'live',muted:false,enabled:true}
 const stream={active:true,getVideoTracks:()=>[track]}
 const video={srcObject:stream,readyState:2,paused:false,ended:false,videoWidth:960,videoHeight:1280}
 assert.equal(liveCameraFrame(video,stream),true)
 for(const change of [{paused:true},{ended:true},{readyState:1},{videoWidth:0},{videoHeight:0},{srcObject:null},{srcObject:{...stream}}]){
  assert.throws(()=>missionFrame({...video,...change},stream),/frame unavailable/)
 }
 assert.equal(liveCameraFrame(video,null),false)
 for(const change of [{active:false},{getVideoTracks:()=>[]},...[
   {muted:true},{enabled:false},{readyState:'ended'}
 ].map(patch=>({getVideoTracks:()=>[{...track,...patch}]}))]){
  const source={...stream,...change}
  assert.throws(()=>missionFrame({...video,srcObject:source},source),/frame unavailable/)
 }
})
test('미션 사진만 크기 및 형식을 재검사해 손상된 파일과 과대 요청을 거부',()=>{
 for(const value of [null,undefined,'data:image/png;base64,qwertyui','data:image/jpeg;base64,'+'A'.repeat(1_300_000),
  ...['ffd8ffda0008000000000000ff00ffd9','ffd8ffe1ffff1234ffd9','ffd8ffc0000b080001000101000000ffd9'].map(hex=>'data:image/jpeg;base64,'+Buffer.from(hex,'hex').toString('base64'))])
  assert.equal(missionPhoto(value),null)
})
test('유사 이미지 5비트까지는 운영진에게 표시하고 본인과 승인 완료 항목은 대기열에서 제외',()=>{
 const row={state:'pending',gesture:2,rev:2,id:'one',submitted:now,hash:'0000000000000000'}
 const rows=[row,{...row,state:'approved',id:'two',hash:'800000000000000f'},{...row,id:'three',hash:'c00000000000000f'}]
 const [a,b]=reviewQueue(rows)
 assert.deepEqual(a,{id:'one',rev:2,gesture:2,submitted:now,similar:1})
 assert.equal(b.similar,1)
 assert.deepEqual(reviewQueue(rows,'three'),[b])
 assert.deepEqual(reviewQueue(rows,'two'),[])
})

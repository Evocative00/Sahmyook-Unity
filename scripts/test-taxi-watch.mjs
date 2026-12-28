import assert from 'node:assert/strict'
import {test} from 'node:test'
import {activeWatches,canWatch,restoreWatches,sameWatch,vacancies,watchDeadline} from '../app/taxi-watch.ts'
import {currentLogin,rememberLogin,forgetLogin,taxiWatchKey} from '../app/student-session.ts'

const at=hm=>Date.parse('2026-12-29T'+hm+':00+09:00')
const w={direction:'outbound',destination:'강남역',from:at('02:30'),to:at('03:10')}
const trip={id:'ab',direction:w.direction,destination:w.destination,departure:w.to,state:'open',
 opensAt:at('00:00'),closesAt:at('03:00'),rooms:[{team:2,size:1}]}
const early=at('02:10')
const state={slots:[trip],verified:true}
const d={mail:{verified:true,school:true},enrollment:{state:'approved'},taxi:state}

test('희망 역·방향·시간과 일치하는 실제 동행방만 알림, 겹치는 조건은 한 번만 표시',()=>{
 const rooms=(slot,now=early,read=[])=>vacancies([w,{...w,from:w.to}], [slot],now,read)
 const [one]=rooms(trip)
 assert.equal(one.id,'ab:2')
 assert.equal(rooms(trip).length,1)
 assert.equal(one.read,false)
 assert.equal(rooms(trip,early,[one.id])[0].read,true)
 assert.equal(rooms({...trip,rooms:[{team:2,size:3},{team:3,size:1}]},early,[one.id]).filter(r=>!r.read).length,1)
 for(const diff of [
  {rooms:undefined},{rooms:[]},{rooms:[{team:1,size:0},{team:2,size:4}]},{state:'paused'},
  {direction:'inbound'},{destination:'강남대역'},{departure:w.from-1},{departure:w.to+1},
  {opensAt:early+1},{closesAt:early}
 ])assert.deepEqual(rooms({...trip,...diff}),[])
 assert.equal(rooms({...trip,departure:w.from}).length,1)
 assert.equal(rooms(trip,trip.closesAt-1).length,1)
 assert.deepEqual(rooms(trip,trip.closesAt),[])
 assert.equal(rooms({...trip,meeting:'secret',sign:'private'})[0].meeting,undefined)
 assert.equal(sameWatch(w,{...w}),true)
 assert.equal(sameWatch(w,{...w,from:w.to}),false)
})

test('마감·참여·정산 시 같은 방향 알림만 종료하며 다른 방향과 일시중지는 보존',()=>{
 const other={...w,direction:'inbound'}
 const all=[w,other]
 for(const seats of [{current:trip},{currents:[trip]},{settlement:trip},{settlements:[trip]}]){
  assert.deepEqual(activeWatches(all,{...state,...seats},early),[other])
 }
 assert.deepEqual(activeWatches(all,{slots:[]},early),all)
 assert.equal(watchDeadline(w,[]),at('03:00'))
 assert.deepEqual(activeWatches(all,state,at('03:00')),[])
 const custom={slots:[{...trip,closesAt:at('02:45')}]}
 assert.deepEqual(activeWatches(all,custom,at('02:45')),[other])
 assert.equal(canWatch(d),true)
 for(const diff of [{admin:true},{mail:{verified:true,school:false}},{enrollment:{state:'alumni'}},{taxi:{verified:false}}]){
  assert.equal(canWatch({...d,...diff}),false)
 }
})

test('새로고침은 알림을 보존하고 세션·행사 변경, 잘못된 형식, 로그아웃은 알림을 비운다',()=>{
 const expires=at('03:30'),day='2026-12-28'
 const raw=JSON.stringify({expires,day,items:[w,{...w,from:w.to+1},null],read:['ab:2']})
 assert.deepEqual(restoreWatches(raw,expires,day),{items:[w],read:['ab:2']})
 for(const params of [[raw,expires+1,day],[raw,expires,'2026-12-29'],['{',expires,day],[null,expires,day]]){
  assert.deepEqual(restoreWatches(...params),{items:[],read:[]})
 }
 const items=new Map()
 const old=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage')
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
  setItem:(k,v)=>items.set(k,v),getItem:k=>items.get(k),removeItem:k=>items.delete(k)
 }})
 try{
  items.set(taxiWatchKey,raw)
  const login={session:'a'.repeat(64),masked:'masked',expiresAt:expires}
  rememberLogin(login)
  assert.equal(items.has(taxiWatchKey),false)
  assert.deepEqual(currentLogin(),login)
  items.set(taxiWatchKey,raw)
  forgetLogin()
  assert.equal(items.has(taxiWatchKey),false)
  assert.equal(currentLogin(),null)
 }finally{if(old)Object.defineProperty(globalThis,'sessionStorage',old);else delete globalThis.sessionStorage}
})

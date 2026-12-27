// In-memory D1 only. Move the local departures through the assembly window.
const assert = require('node:assert/strict')
module.exports = async ({db,send,dispatch,org,admin}) => {
 const a='seat3', b='seat4', c='seat5'
 const inbound={direction:'inbound',destination:'동행역',meeting:'모임 전용 표지',departure:'2090-03-13T14:00'}
 const outbound={...inbound,direction:'outbound',meeting:'학교 집결 표지'}
 const batch=(trips,status=200)=>send(admin,'taxiBatch',{trips,checked:true},status)
 await send(a,'taxiBatch',{trips:[inbound],checked:true},403)
 await batch([inbound,{...outbound,meeting:''}],400)
 await batch([inbound,outbound])
 await batch([{...inbound,destination:'중복회차'},inbound],409)
 const slots=(await org()).taxi.slots
 assert(!slots.some(t=>t.destination==='중복회차'))
 const trips=slots.filter(t=>t.destination===inbound.destination)
 assert.equal(trips.length,2)
 assert(trips.every(t=>t.selfService&&t.state==='paused'))
 assert(!(await send(a)).taxi.slots.some(t=>t.destination===inbound.destination))
 const ticket=async(w,id)=>(await send(w)).taxi.currents.find(t=>t.id===id)
 const slot=async(w,id)=>(await send(w)).taxi.slots.find(t=>t.id===id)
 const create=trip=>({trip,mode:'create',consent:true,sharing:true})
 const join=(trip,team)=>({trip,mode:'join',team,consent:true,sharing:true})
 // Keep the same Korean wall times in a future year so this Worker test can
 // run after the event. Only the nine in-memory departures move with the clock.
 {
  const at=time=>'2090-12-28T'+time
  const kst=value=>Date.parse(value+':00+09:00')
  const stations=['태릉입구역','별내역','석계역']
  const plan=[
   ['inbound','09:00','12:50','13:00'],
   ['outbound','18:00','21:50','22:00'],
   ['outbound','18:00','23:05','23:15']
  ].flatMap(([direction,start,end,time])=>stations.map(destination=>({
   direction,destination,meeting:'비공개 집결 장소',opensAt:at(start),closesAt:at(end),departure:at(time)
  })))
  await batch(plan)
  const scheduled=(await org()).taxi.slots.filter(t=>stations.includes(t.destination))
  assert.equal(scheduled.length,9)
  const listed=async who=>(await send(who)).taxi.slots.filter(t=>scheduled.some(s=>s.id===t.id))
  assert.deepEqual(await listed(a),[])
  for(const row of plan){
   const t=scheduled.find(s=>s.destination===row.destination&&s.direction===row.direction&&s.departure===kst(row.departure))
   assert(t?.selfService&&t.state==='paused')
   assert.equal(t.opensAt,kst(row.opensAt))
   assert.equal(t.closesAt,kst(row.closesAt))
   await send(admin,'taxiState',{trip:t.id,previous:'paused',state:'open',checked:true})
  }
  const advance=async(time,visible,admitting)=>{
   const shift=(await org()).serverNow-kst(at(time))
   await db.batch(scheduled.map(s=>db.prepare('UPDATE trips SET opensAt=?,closesAt=?,departure=? WHERE id=?')
    .bind(s.opensAt+shift,s.closesAt+shift,s.departure+shift,s.id)))
   const guest=await listed(''),student=await listed(c)
   assert.equal(guest.length,visible)
   assert(guest.every(s=>!s.meeting&&!s.sign&&s.rooms===undefined))
   assert.equal(student.length,visible)
   assert.equal(student.filter(s=>s.rooms!==undefined).length,admitting)
  }
  await advance('08:59',9,0)
  for(const t of scheduled)await send(a,'taxiJoin',create(t.id),409)
  for(const [time,start,end,visible,active,remaining] of [
   ['13:00','09:01','12:51',9,3,0],
   ['22:00','18:01','21:51',6,6,3],
   ['23:15','23:01','23:06',3,3,0]
  ]){
   await advance(start,visible,active)
   const trip=scheduled.find(t=>t.departure===kst(at(time))).id
   await send(a,'taxiJoin',create(trip))
   const {team}=await ticket(a,trip)
   await send(b,'taxiJoin',join(trip,team))
   assert.deepEqual((await slot(c,trip)).rooms,[{team,size:2}])
   await advance(end,visible,remaining)
   assert.equal((await slot(c,trip)).rooms,undefined)
   await send(c,'taxiJoin',join(trip,team),409)
   await send(c,'taxiJoin',create(trip),409)
   assert.equal((await ticket(b,trip)).meeting,'비공개 집결 장소')
   await send(admin,'taxiState',{trip,previous:'open',state:'ended'})
  }
  for(const t of (await org()).taxi.slots.filter(t=>scheduled.some(s=>s.id===t.id)))
   await send(admin,'taxiState',{trip:t.id,previous:'open',state:'ended'})
  assert.deepEqual(await listed(a),[])
  console.log('Nine scheduled self-service departures, Korean time windows, room admission and privacy passed')
 }
 // Two students can create separate rooms in the very same departure.
 // Neither a stale selection nor a race for the last seat may pick another room.
 await batch([{...inbound,destination:'재편역'}])
 {
  const trip=(await org()).taxi.slots.find(t=>t.destination==='재편역').id
  const reopen=()=>send(admin,'taxiState',{trip,previous:'paused',state:'open',checked:true})
  await send(a,'taxiJoin',create(trip),409)
  await reopen()
  await send(a,'taxiJoin',{...create(trip),consent:false},400)
  await send(a,'taxiJoin',{...create(trip),sharing:false},409)
  await send(a,'taxiJoin',{trip,consent:true,sharing:true},409)
  const starters=['seat0','seat1']
  await Promise.all(starters.map(w=>send(w,'taxiJoin',create(trip))))
  const created=await Promise.all(starters.map(async w=>({w,...await ticket(w,trip)})))
  const [alone,old]=created.sort((x,y)=>x.team-y.team)
  assert(alone.team>0&&old.team>alone.team)
  const rooms=async()=> (await slot(c,trip)).rooms
  assert.deepEqual(await rooms(),[{team:alone.team,size:1},{team:old.team,size:1}])
  await send(old.w,'taxiLeave',{trip,stamp:old.stamp})
  assert.deepEqual(await rooms(),[{team:alone.team,size:1}])
  await send(c,'taxiJoin',join(trip,old.team),409)
  await send(old.w,'taxiJoin',create(trip))
  const target=(await ticket(old.w,trip)).team
  assert(target>old.team)
  for(const invalid of [
   join(trip,old.team),join(trip,0),join(trip,undefined),join(trip,String(target)),
   {...create(trip),team:target},{...join(trip,target),mode:'automatic'}
  ])await send(c,'taxiJoin',invalid,409)
  assert.equal(await ticket(c,trip),undefined)
  await send(admin,'taxiState',{trip,previous:'open',state:'paused'})
  assert.equal(await slot(c,trip),undefined)
  await send(c,'taxiJoin',join(trip,target),409)
  await send(c,'taxiJoin',create(trip),409)
  await reopen()
  await send('seat2','taxiJoin',join(trip,target))
  await send(a,'taxiJoin',join(trip,target))
  await send(a,'taxiJoin',join(trip,alone.team),409)
  await send(a,'taxiJoin',create(trip),409)
  const view=await slot(c,trip)
  assert.deepEqual(view.rooms,[{team:alone.team,size:1},{team:target,size:3}])
  assert(!view.meeting&&!view.sign)
  for(const who of ['','grad','alt']){
   const publicView=await slot(who,trip)
   assert.equal(publicView.rooms,undefined)
   assert.equal(publicView.roomList,undefined)
  }
  const racers=[b,c]
  const statuses=await Promise.all(racers.map(async w=>{
   const res=await dispatch(w,'taxiJoin',join(trip,target))
   await res.json()
   return res.status
  }))
  assert.deepEqual([...statuses].sort(),[200,409])
  const rejected=racers[statuses.indexOf(409)]
  assert.equal(await ticket(rejected,trip),undefined)
  await send(rejected,'taxiJoin',join(trip,target),409)
  assert.deepEqual((await slot(rejected,trip)).rooms,[{team:alone.team,size:1}])
  const members=[old.w,'seat2',a,racers[statuses.indexOf(200)]]
  const full=await Promise.all(members.map(async w=>({w,...await ticket(w,trip)})))
  assert(full.every(t=>t.size===4&&t.team===target))
  assert.equal(new Set(full[0].roster.map(m=>m.alias)).size,4)
  const [first,second,third,fourth]=full.sort((a,b)=>a.roster.findIndex(m=>m.me)-b.roster.findIndex(m=>m.me))
  await send(first.w,'taxiLeave',{trip,stamp:first.stamp})
  assert.deepEqual((await slot(rejected,trip)).rooms,[{team:alone.team,size:1},{team:target,size:3}])
  assert.equal((await ticket(second.w,trip)).roster.find(m=>m.me).alias,second.roster.find(m=>m.me).alias)
  await db.prepare('UPDATE trips SET departure=? WHERE id=?').bind(Date.now()-6*60000,trip).run()
  const move=t=>({trip,team:alone.team,stamp:t.stamp,consent:true})
  await send(second.w,'taxiMove',move(second))
  await send(third.w,'taxiMove',move(third),409)
  assert.equal((await ticket(alone.w,trip)).size,2)
  assert.equal((await ticket(fourth.w,trip)).size,2)
  await send(admin,'taxiState',{trip,previous:'open',state:'ended'})
  console.log('Voluntary rooms, stale choices, privacy, concurrent creation, last-seat race and manual regrouping passed')
 }
 for(const {id:trip} of trips.sort((x,y)=>x.direction.localeCompare(y.direction))){
  const open={trip,previous:'paused',state:'open'}
  await send(admin,'taxiState',open,409)
  await send(admin,'taxiState',{...open,checked:true})
  await send('grad','taxiJoin',create(trip),403)
  await send(a,'taxiJoin',create(trip))
  const {team}=await ticket(a,trip)
  await send(b,'taxiJoin',{...join(trip,team),sharing:false},409)
  await send(b,'taxiJoin',join(trip,team))
  await send(a,'taxiJoin',join(trip,team),409)
  assert.deepEqual((await slot(c,trip)).rooms,[{team,size:2}])
  const stranger=(await send('')).taxi.slots.find(t=>t.id===trip)
  assert(stranger&&!stranger.meeting&&!stranger.sign&&stranger.occupancy===2)
 }
 assert.equal((await send(a)).taxi.currents.length,2)
 for(const {id:trip,direction} of trips){
  const get=(w=a)=>ticket(w,trip)
  const when=minutes=>db.prepare('UPDATE trips SET departure=? WHERE id=?').bind(Date.now()+minutes*60000,trip).run()
  const seat=async(w,action,body={},status=200)=>{
   const {stamp,round}=await get(w)
   return send(w,action,{trip,stamp,round,...body},status)
  }
  const signal=(w,signal,status)=>seat(w,'taxiSignal',{signal},status)
  const setLead=(status)=>seat(a,'taxiLead',{leader:true},status)
  const pin=(status)=>seat(a,'taxiPin',{},status)
  const yes=(w,n,status)=>seat(w,'taxiAgree',{consent:true,pin:n},status)
  const confirm=async (who,status=200)=>{
   const {stamp,round,team,size,settlementId}=await get(a)
   return send(who,'taxiConfirm',{trip,stamp,round,team,size,settlementId,consent:true},status)
  }
  await signal(a,'here',409)
  await signal(a,'ready')
  await signal(a,'free text',400)
  await setLead(409)
  await when(5)
  await signal(a,'here')
  await setLead()
  await pin(409)
  await signal(b,'calling',409)
  await signal(b,'here')
  await signal(a,'calling')
  await seat(b,'taxiPin',{},409)
  await pin()
  const first=await get()
  assert.match(first.pin,/^\d{4}$/)
  const peer=await get(b)
  assert(!peer.pin&&peer.pinUntil&&peer.roster.length===2)
  assert(!JSON.stringify(peer.roster).match(/student|stamp|account|code|pin/i))
  assert(!JSON.stringify((await org()).taxi).includes('"pin":'))
  await yes(a,first.pin)
  await confirm(a,409)
  for(let i=0;i<5;i++)await yes(b,'0000',409)
  await yes(b,first.pin,409)
  await pin()
  assert(!(await get()).roster.some(p=>p.approved))
  const t=await get()
  await yes(a,t.pin)
  await yes(b,t.pin)
  await seat(b,'taxiAgree',{consent:false})
  await confirm(a,409)
  await yes(b,t.pin)
  await db.prepare('UPDATE taxi_settlements SET pinUntil=1 WHERE trip=?').bind(trip).run()
  await confirm(a,409)
  if(direction==='inbound'){
   await send(c,'taxiJoin',join(trip,t.team))
   assert(!(await get()).roster.some(p=>p.approved))
   await signal(c,'late')
   await when(-6)
   assert.equal((await get()).removable,0)
   await seat(a,'taxiRelease',{consent:true},409)
   await when(-11)
   const {removalKey,removable}=await get()
   assert.equal(removable,1)
   await seat(a,'taxiRelease',{removalKey:'stale',consent:true},409)
   await seat(a,'taxiRelease',{removalKey,consent:true})
   assert(!await get(c))
   await seat(b,'taxiAlert',{reason:'unsafe'})
   await seat(b,'taxiAlert',{reason:'unsafe'},409)
   const alert=(await org()).taxi.alerts.find(x=>x.trip===trip)
   assert(alert&&alert.reason==='unsafe'&&!(await send(a)).taxi.alerts)
   await send(b,'taxiAlertRead',{id:alert.id},403)
   await send(admin,'taxiAlertRead',{id:alert.id})
  }
  await pin()
  const n=(await get()).pin
  await Promise.all([yes(a,n),yes(b,n)])
  await confirm(admin,409)
  await confirm(b,409)
  await confirm(a)
  assert((await get()).confirmed)
  await seat(b,'taxiLeave',{},409)
  if(direction==='outbound'){
   assert.deepEqual((await slot(c,trip)).rooms,[])
   await send(c,'taxiJoin',join(trip,(await get()).team),409)
   assert.equal(await get(c),undefined)
  }
  await send(admin,'taxiState',{trip,previous:'open',state:'ended'})
 }
 for(const who of [a,b]){
  const taxi=(await send(who)).taxi
  assert.equal(taxi.currents.length,0)
  assert.deepEqual(taxi.settlements.map(t=>t.direction).sort(),['inbound','outbound'])
  assert(taxi.settlements.every(t=>t.size===2&&t.leader===(who===a)))
 }
 console.log('Round-trip self-service meetings, draft batches, no-show grace, private PIN, individual consent, alerts and both settlements passed')
}

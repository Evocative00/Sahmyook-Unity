// In-memory D1 only. Move the local departures through the assembly window.
const assert = require('node:assert/strict')
module.exports = async ({db,send,org,admin}) => {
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
 // Concurrent reservations must never overfill the first team. The other
 // student's alias survives a departure, and regrouping is voluntary.
 await batch([{...inbound,destination:'재편역'}])
 {
  const trip=(await org()).taxi.slots.find(t=>t.destination==='재편역').id
  await send(admin,'taxiState',{trip,previous:'paused',state:'open',checked:true})
  const students=['seat0','seat1','seat2',a,b]
  await Promise.all(students.map(w=>send(w,'taxiJoin',{trip,consent:true,sharing:true})))
  const all=await Promise.all(students.map(async w=>({w,...await ticket(w,trip)})))
  const full=all.filter(t=>t.size===4),alone=all.find(t=>t.size===1)
  assert(full.length===4&&alone)
  assert.equal(new Set(full[0].roster.map(m=>m.alias)).size,4)
  const [first,second,third,fourth]=full.sort((a,b)=>a.roster.findIndex(m=>m.me)-b.roster.findIndex(m=>m.me))
  await send(first.w,'taxiLeave',{trip,stamp:first.stamp})
  assert.equal((await ticket(second.w,trip)).roster.find(m=>m.me).alias,second.roster.find(m=>m.me).alias)
  await db.prepare('UPDATE trips SET departure=? WHERE id=?').bind(Date.now()-6*60000,trip).run()
  const move=t=>({trip,team:alone.team,stamp:t.stamp,consent:true})
  await send(second.w,'taxiMove',move(second))
  await send(third.w,'taxiMove',move(third),409)
  assert.equal((await ticket(alone.w,trip)).size,2)
  assert.equal((await ticket(fourth.w,trip)).size,2)
  await send(admin,'taxiState',{trip,previous:'open',state:'ended'})
 }
 for(const {id:trip,direction} of trips.sort((x,y)=>x.direction.localeCompare(y.direction))){
  const open={trip,previous:'paused',state:'open'}
  await send(admin,'taxiState',open,409)
  await send(admin,'taxiState',{...open,checked:true})
  const join=(w,status)=>send(w,'taxiJoin',{trip,consent:true,sharing:true},status)
  await send(a,'taxiJoin',{trip,consent:true},409)
  await join('grad',403)
  await join(a)
  await join(b)
  await join(a,409)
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
   await send(c,'taxiJoin',{trip,consent:true,sharing:true})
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

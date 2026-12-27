import type {TaxiRoom,TripSlot} from './data'

export const cutoff=(t:TripSlot)=>t.closesAt??t.departure
export function phase(t:TripSlot,now:number){
 if(cutoff(t)<=now||t.departure<=now)return '모집 마감'
 if(t.state==='paused')return '모집 닫힘'
 return t.opensAt&&now<t.opensAt?'모집 예정':'모집 중'
}

export type RoomChoice={trip:string}&({mode:'create'}|{mode:'join';team:number})
const roomRank=(room?:TaxiRoom)=>room?(room.size===1?0:4-room.size):4

// A suggestion is display-only. Keep the API snapshot intact and never default
// to a different room when an explicitly selected one disappears.
export function rankDepartures(slots:TripSlot[],now:number){
 return slots.map(slot=>{
  const status=phase(slot,now)
  const rooms=status==='모집 중'?(slot.rooms??[]).filter(r=>r.size>0&&r.size<4)
   .sort((a,b)=>roomRank(a)-roomRank(b)||a.team-b.team):[]
  const priority=status==='모집 중'?(rooms.length?0:1):status==='모집 예정'?2:3
  return {slot,status,rooms,priority}
 }).sort((a,b)=>a.priority-b.priority||a.slot.departure-b.slot.departure||
  roomRank(a.rooms[0])-roomRank(b.rooms[0])||a.slot.destination.localeCompare(b.slot.destination,'ko'))
}

export function availableChoice(slots:TripSlot[],choice:RoomChoice,now:number){
 const slot=slots.find(s=>s.id===choice.trip)
 if(!slot||phase(slot,now)!=='모집 중')return
 if(choice.mode==='create')return {slot,size:0}
 const room=slot.rooms?.find(r=>r.team===choice.team&&r.size>0&&r.size<4)
 if(room)return {slot,size:room.size}
}

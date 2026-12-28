import type {TaxiDirection,TaxiRoom,TripSlot} from './data'

export const cutoff=(t:TripSlot)=>t.closesAt??t.departure
export function phase(t:TripSlot,now:number){
 if(cutoff(t)<=now||t.departure<=now)return '모집 마감'
 if(t.state==='paused')return '모집 닫힘'
 return t.opensAt&&now<t.opensAt?'모집 예정':'모집 중'
}

export type RoomChoice={trip:string}&({mode:'create'}|{mode:'join';team:number})
export const bookingLead=10*60_000
export const seoulDate=(at:number)=>new Date(at+9*3600_000).toISOString().slice(0,10)
export const hhmm=(at:number)=>new Date(at+9*3600_000).toISOString().slice(11,16)
// Times offered to students. The server accepts any minute, so this only keeps the choice short.
const step=5*60_000
export function fiveMinutes(from:number,to:number){
 const times:number[]=[]
 for(let at=Math.ceil(from/step)*step;at<=to;at+=step)times.push(at)
 return times
}
export const studentTime=(t:TripSlot)=>t.id.length===25&&t.id[12]==='_'
const rolling=(t:TripSlot)=>t.id[0]==='R'
export function flexible(t:TripSlot){
 if(!t.selfService||!(t.id.length===12||studentTime(t))||!t.opensAt||t.closesAt!==t.departure-bookingLead)return false
 // Only a rolling window and its children may open before their departure date.
 if(seoulDate(t.opensAt)===seoulDate(t.departure))return true
 if(!rolling(t)||hhmm(t.opensAt)!=='23:45')return false
 return studentTime(t)?seoulDate(t.opensAt+15*60_000)===seoulDate(t.departure):t.closesAt===t.opensAt+86400000
}

export function earliestDeparture(t:TripSlot,now:number){
 const midnight=Date.parse(seoulDate(t.departure)+'T00:00:00+09:00')
 return Math.max(midnight,(Math.floor((now+bookingLead)/60000)+1)*60000)
}

export function allDayWindow(t:TripSlot){
 return !studentTime(t)&&flexible(t)&&(rolling(t)||hhmm(t.opensAt!)==='00:00'&&hhmm(t.departure)==='23:55')
}

export function suggestedDeparture(t:TripSlot,now:number){
 if(!allDayWindow(t))return t.departure
 const near=Math.ceil((now+15*60_000)/step)*step
 return Math.min(t.departure,Math.max(earliestDeparture(t,now),near))
}

export function stationDepartures(slots:TripSlot[],direction:TaxiDirection,place:string,now:number){
 const here=slots.filter(s=>s.direction===direction&&s.destination===place&&phase(s,now)==='모집 중')
  .sort((a,b)=>a.departure-b.departure)
 const base=here.find(s=>flexible(s)&&!studentTime(s))
 return {here,base,initial:here.length?hhmm(suggestedDeparture(base??here[0],now)):''}
}

// A station can have several published times. Only use open departures with
// the same route, opening time and Korean date as the student's selection.
export function timeChoices(slots:TripSlot[],base:TripSlot,now:number,value:string){
 const day=seoulDate(base.departure)
 const matches=slots.filter(s=>s.direction===base.direction&&s.destination===base.destination&&
  s.opensAt===base.opensAt&&flexible(s)&&seoulDate(s.departure)===day&&phase(s,now)==='모집 중')
 const presets=matches.filter(s=>!studentTime(s)).sort((a,b)=>a.departure-b.departure)
 const earliest=earliestDeparture(base,now)
 const latest=presets.at(-1)?.departure
 const departure=/^([01]\d|2[0-3]):[0-5]\d$/.test(value)?Date.parse(day+'T'+value+':00+09:00'):NaN
 const existing=matches.find(s=>s.departure===departure)
 const source=departure>=earliest?presets.find(s=>existing?s.id===existing.id.slice(0,12):s.departure>=departure):undefined
 return {presets,earliest,latest,departure,existing,source,now}
}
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

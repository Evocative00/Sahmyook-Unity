import type {Dashboard,TaxiDirection,TaxiState,TripSlot} from './data'
import {bookingLead,cutoff,phase} from './taxi-rooms.ts'

export type TaxiWatch={direction:TaxiDirection;destination:string;from:number;to:number}
export type Vacancy={id:string;direction:TaxiDirection;destination:string;trip:string;team:number;departure:number;size:number;read:boolean}

export function sameWatch(a:TaxiWatch,b:TaxiWatch){
 return a.direction===b.direction&&a.destination===b.destination&&a.from===b.from&&a.to===b.to
}

export function canWatch(d:Dashboard){
 return !d.admin&&d.mail.verified&&d.mail.school===true&&d.enrollment.state==='approved'&&d.taxi.verified
}

export function watchDeadline(w:TaxiWatch,slots:TripSlot[]){
 const last=slots.find(s=>s.direction===w.direction&&s.destination===w.destination&&s.departure===w.to)
 return last?Math.min(cutoff(last),w.to):w.to-bookingLead
}

// Stop only the booked direction. A temporary pause hides rooms without erasing a preference.
export function activeWatches(items:TaxiWatch[],taxi:TaxiState,now:number){
 const taken=new Set([...(taxi.currents??(taxi.current?[taxi.current]:[])),
  ...(taxi.settlements??(taxi.settlement?[taxi.settlement]:[]))].map(t=>t.direction))
 return items.filter(w=>!taken.has(w.direction)&&watchDeadline(w,taxi.slots)>now)
}

// A published departure is not a room. Read only the same vacancies that the
// room list offers to verified students. Overlapping watches yield a single alert.
export function vacancies(items:TaxiWatch[],slots:TripSlot[],now:number,read:string[]):Vacancy[]{
 const result:Vacancy[]=[]
 if(!items.length)return result
 for(const slot of slots){
  if(slot.state!=='open'||phase(slot,now)!=='모집 중'||!slot.rooms?.length)continue
  const {destination,direction,departure}=slot
  if(!items.some(w=>w.direction===direction&&w.destination===destination&&w.from<=departure&&departure<=w.to))continue
  for(const {team,size} of slot.rooms){
   if(size<1||size>=4)continue
   const id=slot.id+':'+team
   result.push({id,trip:slot.id,team,size,destination,direction,departure,read:read.includes(id)})
  }
 }
 return result.sort((a,b)=>a.departure-b.departure||a.team-b.team)
}

export function restoreWatches(raw:string|null,expires:number,day:string):{items:TaxiWatch[];read:string[]}{
 const empty={items:[],read:[]}
 try{
  const saved=JSON.parse(raw||'null')
  if(!saved||saved.expires!==expires||saved.day!==day||!Array.isArray(saved.items)||!Array.isArray(saved.read))return empty
  const items:TaxiWatch[]=saved.items.filter((w:TaxiWatch)=>w&&['inbound','outbound'].includes(w.direction)&&
    typeof w.destination==='string'&&w.destination.length>0&&w.destination.length<=40&&
    Number.isSafeInteger(w.from)&&Number.isSafeInteger(w.to)&&w.from<=w.to&&w.to-w.from<86400000)
  return {items,read:saved.read.filter((id:unknown)=>typeof id==='string')}
 }catch{return empty}
}

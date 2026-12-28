import type {TaxiDirection,TripSlot} from './data'
import {earliestDeparture,fiveMinutes,flexible,studentTime} from './taxi-rooms.ts'
import {stationRoute} from './taxi-station-choices.ts'

// Use the same windows as recruitment. Only a flexible parent can supply
// earlier departures. Keep actual departures even if off the five-minute grid.
export function watchTimes(slots:TripSlot[],leg:TaxiDirection,destination:string,now:number){
 const {here}=stationRoute(slots,leg,destination,now)
 const times=new Set(here.map(s=>s.departure))
 const latest=here.filter(s=>flexible(s)&&!studentTime(s)).at(-1)
 if(latest)for(const t of fiveMinutes(earliestDeparture(latest,now),latest.departure))times.add(t)
 return [...times].sort((a,b)=>a-b)
}

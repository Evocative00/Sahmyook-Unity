import type {TaxiDirection} from './data'

export type Draft={direction:TaxiDirection;destination:string;region:string;meeting:string;departure:string;opensAt:string;closesAt:string}
const routes=[
 ['태릉입구역','노원·도봉·강북'],['별내역','남양주·구리'],['석계역','노원·도봉·강북']
]
export const stations=[...routes,['별내별가람역','남양주·구리']]
export const departures={inbound:['13:00'],outbound:['22:00','23:15']}
export const starts={inbound:'09:00',outbound:'18:00'}
export const ms=(s:string)=>Date.parse(s+':00+09:00')

// datetime-local represents Korean wall time, regardless of the operator's timezone.
export function tenBefore(departure:string){
 const at=Date.parse(departure+':00Z')
 return Number.isFinite(at)?new Date(at-10*60_000).toISOString().slice(0,16):''
}
function draft(date:string,time:string,direction:TaxiDirection,station:string[]):Draft{
 const [destination,region]=station
 const at=(hm:string)=>date?date+'T'+hm:''
 const departure=at(time)
 return {direction,destination,region,meeting:'',departure,opensAt:at(starts[direction]),closesAt:tenBefore(departure)}
}
export function recommended(date:string){
 return (['inbound','outbound'] as const).flatMap(d=>
  departures[d].flatMap(time=>routes.map(s=>draft(date,time,d,s))))
}
export function nextDraft(date:string,now:number){
 const rows=recommended(date)
 const next=rows.find(r=>ms(r.closesAt)>now)??rows[0]
 return {...next,region:'',destination:''}
}
export function changeDirection(t:Draft,direction:TaxiDirection):Draft{
 if(direction===t.direction)return t
 const day=t.departure.slice(0,10),time=t.departure.slice(11)
 const defaults=departures[direction]
 const departure=departures[t.direction].includes(time)?day+'T'+defaults[defaults.length-1]:t.departure
 const opensAt=t.opensAt===day+'T'+starts[t.direction]?day+'T'+starts[direction]:t.opensAt
 return {...t,direction,meeting:'',departure,opensAt,closesAt:t.closesAt===tenBefore(t.departure)?tenBefore(departure):t.closesAt}
}

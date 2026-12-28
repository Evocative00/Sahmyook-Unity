import type {TaxiDirection,TripSlot} from './data'
import {flexible,phase,stationDepartures,studentTime} from './taxi-rooms.ts'
import {findStation,metroStations,networkAnchor,type Station} from './taxi-stations.ts'

export const catalogTime=(slot:TripSlot)=>studentTime(slot)&&slot.id[13]==='S'

function sources(slots:TripSlot[],leg:TaxiDirection,now:number){
 return slots.filter(s=>s.direction===leg&&s.destination===networkAnchor&&s.reservedStations&&
  !studentTime(s)&&flexible(s)&&phase(s,now)==='모집 중')
}

export function stationOptions(slots:TripSlot[],leg:TaxiDirection,now:number){
 const anchors=sources(slots,leg,now)
 const choices=new Map<string,Station>()
 for(const s of slots){
  if(s.direction===leg&&phase(s,now)==='모집 중'){
   choices.set(s.destination,findStation(s.destination)??{name:s.destination,lines:[],district:s.region||'',region:s.region||''})
  }
 }
 if(anchors.length)for(const s of metroStations){
  if(!choices.has(s.name)&&anchors.some(a=>!a.reservedStations!.includes(s.name)))choices.set(s.name,s)
 }
 return [...choices.values()]
}

// Only project the selected station, never duplicate room lists from the base route.
// Real child departures go first so a vacancy at the exact final minute wins.
export function stationRoute(slots:TripSlot[],leg:TaxiDirection,name:string,now:number){
 const station=findStation(name)
 const real=stationDepartures(slots,leg,name,now)
 const windows=station&&!real.base?sources(slots,leg,now).filter(s=>!s.reservedStations!.includes(name)):[]
 if(!station||!windows.length)return {...real,network:false}
 const presets=windows.map(({id,direction,departure,opensAt,closesAt,selfService,state})=>({
  id,direction,departure,opensAt,closesAt,selfService,state,destination:name,region:station.region
 }))
 return {...stationDepartures([...real.here,...presets],leg,name,now),network:true}
}

// The room list also accepts departure times. Only carry place terms into the picker.
export const stationQuery=(query:string)=>query.replace(/(?:오전|오후)?\s*\d{1,2}(?::\d{2}|시(?:\s*\d{1,2}분)?)/g,' ').trim()
const tidy=(s:string)=>s.toLowerCase().replace(/[\s·()∙.-]/g,'')
const initials=(s:string)=>s.replace(/[가-힣]/g,c=>'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'[Math.floor((c.charCodeAt(0)-44032)/588)])
const normalized=(line:string)=>tidy(line).replace(/^인천지하철/,'인천')
const searchIndex=new WeakMap<Station,string[]>()
function words(s:Station){
 const cached=searchIndex.get(s)
 if(cached)return cached
 const district=s.region==='인천'?'인천'+s.district:s.district
 const result=[s.name,initials(s.name),district,...s.lines,...(s.aliases||'').split(' ')].map(tidy)
 searchIndex.set(s,result)
 return result
}
export function stationMatches(s:Station,query:string){
 const terms=query.trim().split(/\s+/).map(normalized).filter(Boolean)
 const parts=words(s)
 return terms.every(term=>parts.some(part=>part.includes(term)))||parts.some(part=>part.includes(terms.join('')))
}

const nearby=['태릉입구역','석계역','별내역','화랑대역','공릉역','별내별가람역','갈매역','봉화산역','노원역','상봉역','청량리역','서울역']
export function searchStations(choices:Station[],query:string,line=''){
 const key=tidy(query)
 function rank(s:Station){
  const name=tidy(s.name),short=tidy(s.name.split('(')[0]).replace(/역$/,'')
  if(key)return name===key||short===key?0:name.startsWith(key)||initials(name).startsWith(key)?1:2
  const i=nearby.indexOf(s.name)
  return i<0?nearby.length:i
 }
 return choices.filter(s=>(!line||s.lines.includes(line))&&(!key||stationMatches(s,query)))
  .sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name,'ko'))
}

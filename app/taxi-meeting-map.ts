import type {MyTrip} from './data'
import {findStation} from './taxi-stations.ts'

// Build public place searches from allowlisted data only. The operator's
// free-form meeting text, team identifiers and user coordinates stay private.
function place(query:string){
 return {query,url:'https://map.kakao.com/link/search/'+encodeURIComponent(query)}
}
const gate='삼육대학교 정문'
const hall='삼육대학교 선교70주년기념관'
export function meetingMap(t:Pick<MyTrip,'direction'|'destination'|'meeting'>){
 if(t.direction==='outbound'){
  const atHall=t.meeting.includes('선교70주년기념관')
  const primary=atHall?hall:t.meeting.includes('후문')?'삼육대학교 후문':t.meeting.includes('동문')?'삼육대학교 동문':
   t.meeting.includes('정문')?gate:'삼육대학교'
  const fallback=primary===gate?hall:gate
  return {primary:place(primary),alternate:place(fallback),label:fallback+(fallback===hall?' 정문 앞':' 안쪽 보행로'),station:false}
 }
 const station=findStation(t.destination)
 if(!station)return
 const name=station.name.includes('(')?station.district+' '+station.name.replace(/[()]/g,' ').trim():station.name
 const exit=t.meeting.match(/(?:^|[^\d-])([1-9]\d?(?:-[1-9])?)\s*번\s*출구/)?.[1]
 const fallback=exit?.split('-')[0]==='1'?'2':'1'
 const alternate=name+' '+fallback+'번 출구'
 return {primary:place(exit?name+' '+exit+'번 출구':name),alternate:place(alternate),label:alternate+' 바깥 역명 표지 앞',station:true}
}

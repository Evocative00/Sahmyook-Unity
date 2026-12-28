import {stationData} from './taxi-station-data.ts'

// A flexible departure here provides a window in the same direction for stations
// without their own operator timetable. Its meeting point is used only from school.
export const networkAnchor='태릉입구역'
export const networkMeeting=(name:string)=>name+' 1번 출구 바깥 역명 표지 앞 (출구 번호가 없으면 정문 앞)'

export type Station={name:string;region:string;district:string;lines:string[];aliases?:string}
export const metroStations:Station[]=stationData.map(([name,region,district,lines,aliases])=>({name,region,district,lines,aliases}))
const exact=new Map(metroStations.map(s=>[s.name,s]))
// Search is permissive on the client. Only exact catalog labels are accepted on write.
export const findStation=(name:string)=>exact.get(name)

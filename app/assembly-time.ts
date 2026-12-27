import {ktxEvent} from './ktx.ts'
import {checkinClosesAt,ktxWindow} from './ktx-checkin.ts'

const opensAt='15:00'
const midnight=Date.parse(ktxEvent+'T00:00:00+09:00')
export const assemblyStart=Date.parse(ktxEvent+'T'+opensAt+':00+09:00')
export const assemblyHours=opensAt+'~'+checkinClosesAt

// Announce the event on its Seoul calendar day, including the hours before it starts.
export function assemblyPhase(now:number){
 if(!(now>=midnight&&now<ktxWindow.end))return null
 return now<assemblyStart?'upcoming':'started'
}

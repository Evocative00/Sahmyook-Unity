import {ktxEvent} from './ktx.ts'

const opensAt='14:00',closesAt='23:00'
const midnight=Date.parse(ktxEvent+'T00:00:00+09:00')
export const assemblyStart=Date.parse(ktxEvent+'T'+opensAt+':00+09:00')
export const assemblyEnd=Date.parse(ktxEvent+'T'+closesAt+':00+09:00')
export const assemblyHours=opensAt+'~'+closesAt

// Announce the event on its Seoul calendar day, including the hours before it starts.
export function assemblyPhase(now:number){
 if(!(now>=midnight&&now<assemblyEnd))return null
 return now<assemblyStart?'upcoming':'started'
}

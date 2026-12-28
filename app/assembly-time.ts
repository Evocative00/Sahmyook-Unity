import {ktxEvent} from './ktx.ts'

const opensAt='14:00',closesAt='23:00'
const midnight=Date.parse(ktxEvent+'T00:00:00+09:00')
export const assemblyStart=Date.parse(ktxEvent+'T'+opensAt+':00+09:00')
export const assemblyEnd=Date.parse(ktxEvent+'T'+closesAt+':00+09:00')
export const assemblyHours=opensAt+'~'+closesAt

// Home mounts the notice only for this event in the operator's 'event' stage.
// The scheduled end switches the artwork, not the stage or the taxi schedule.
export function assemblyPhase(now:number){
 if(!(now>=midnight))return null
 if(now>=assemblyEnd)return 'extended'
 return now<assemblyStart?'upcoming':'started'
}

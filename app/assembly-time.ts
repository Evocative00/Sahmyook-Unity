import {ktxEvent} from './ktx.ts'

const opensAt='14:00',closesAt='23:00'
const midnight=Date.parse(ktxEvent+'T00:00:00+09:00')
export const assemblyStart=Date.parse(ktxEvent+'T'+opensAt+':00+09:00')
export const assemblyEnd=Date.parse(ktxEvent+'T'+closesAt+':00+09:00')
export const assemblyHours=opensAt+'~'+closesAt

export const noticeHideMs=24*60*60*1000
export const noticeKey=(slogan:boolean)=>'samyook.assembly.'+ktxEvent+(slogan?'.slogan':'')+'.until'

export function noticeHidden(now:number,slogan:boolean,storage:Pick<Storage,'getItem'>){
 const until=Number(storage.getItem(noticeKey(slogan)))
 if(until>now)return true
 if(!slogan)return false
 // The first slogan release shared the old key. Only the slogan could be
 // dismissed from 23:00 on. Preserve those choices until their original expiry.
 const sharedUntil=Number(storage.getItem(noticeKey(false)))
 return sharedUntil>now&&sharedUntil-noticeHideMs>=assemblyEnd
}

// Home mounts the notice only for this event in the operator's 'event' stage.
// The scheduled end switches the artwork, not the stage or the taxi schedule.
export function assemblyPhase(now:number){
 if(!(now>=midnight))return null
 if(now>=assemblyEnd)return 'extended'
 return now<assemblyStart?'upcoming':'started'
}

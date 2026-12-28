import {ktxEvent} from './ktx.ts'

const opensAt='14:00',closesAt='23:00'
const midnight=Date.parse(ktxEvent+'T00:00:00+09:00')
export const assemblyStart=Date.parse(ktxEvent+'T'+opensAt+':00+09:00')
export const assemblyEnd=Date.parse(ktxEvent+'T'+closesAt+':00+09:00')
export const assemblyHours=opensAt+'~'+closesAt

export const noticeHideMs=24*60*60*1000
type Edition='schedule'|'slogan'|'finished'
export const noticeKey=(edition:Edition)=>'samyook.assembly.'+ktxEvent+(edition==='schedule'?'':'.'+edition)+'.until'

export function noticeHidden(now:number,edition:Edition,storage:Pick<Storage,'getItem'>){
 const until=Number(storage.getItem(noticeKey(edition)))
 if(until>now)return true
 if(edition!=='slogan')return false
 // The first slogan release shared the old key. Only the slogan could be
 // dismissed from 23:00 on. Preserve those choices until their original expiry.
 const sharedUntil=Number(storage.getItem(noticeKey('schedule')))
 return sharedUntil>now&&sharedUntil-noticeHideMs>=assemblyEnd
}

// Only the operator's move to the return stage announces the end of the assembly.
export function assemblyPhase(now:number,stage:'event'|'return'='event'){
 if(!(now>=midnight))return null
 if(stage==='return')return 'finished'
 if(now>=assemblyEnd)return 'extended'
 return now<assemblyStart?'upcoming':'started'
}

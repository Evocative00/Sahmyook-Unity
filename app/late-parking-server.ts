import type {Config} from './data'
import {ktxEvent} from './ktx'

// requests.code is unique and survives rejection and cancellation. Only the
// server assigns this code, so the single slot cannot be reused on another tab.
export const lateParkingCode='mail:late-parking:'+ktxEvent

// Optional private Worker binding. Missing or malformed grants fail closed.
// Neither the opaque student ID nor the binding is sent to the browser.
export function parkingDeadline(raw:string|undefined,student:string|null,config:Config,now:number){
 if(!raw||!student?.startsWith('student:')||config.date!==ktxEvent||
    config.accepting!==0||config.stage!=='settle'||config.funding!==1)return
 try{
  const grant=JSON.parse(raw)
  if(grant?.event!==ktxEvent||grant.student!==student||!Number.isSafeInteger(grant.startsAt))return
  const until=grant.startsAt+24*60*60*1000
  if(Number.isSafeInteger(until)&&now>=grant.startsAt&&now<until)return until
 }catch{
  return
 }
}

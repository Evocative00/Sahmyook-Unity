import type {MailState} from '../data'
import type {PilotRequest} from './mail-request'

// Status is advisory. Never check password resets, including the dummy challenges
// returned for unknown accounts. Keep all credentials and addresses off this route.
export function watchMailDelivery(pilot:MailState['pilot'],type:PilotRequest['requestType'],
  challengeId:string,expires:number,onFailure:(blocked:boolean)=>void){
 if(pilot!=='school'||type!=='VERIFY_EMAIL'||!challengeId)return
 const start=Date.now(),deadline=Math.min(start+300_000,expires)
 const checks=[4,12,25,40,55,95,155,215,275]
 let live=true,timer:ReturnType<typeof setTimeout>,inflight:AbortController|undefined
 function schedule(){
  // Skip missed checks when a sleeping device wakes up.
  const now=Date.now()
  const next=checks.find(seconds=>start+seconds*1000>now)
  if(next&&start+next*1000<deadline)timer=setTimeout(check,start+next*1000-now)
 }
 async function check(){
  if(!live||Date.now()>=deadline)return
  const controller=new AbortController()
  inflight=controller
  const timeout=setTimeout(()=>controller.abort(),5000)
  let failure:{failed?:unknown;blocked?:unknown}|null=null
  try{
   const response=await fetch('/api/auth-mail/status',{
    method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({challengeId}),signal:controller.signal
   })
   if(response.ok)failure=await response.json()
  }catch{/* The number and link options remain available without delivery status. */}
  finally{clearTimeout(timeout)}
  if(!live||Date.now()>=deadline)return
  if(failure?.failed===true&&!controller.signal.aborted)onFailure(failure.blocked===true)
  else schedule()
 }
 schedule()
 return ()=>{live=false;clearTimeout(timer);inflight?.abort()}
}

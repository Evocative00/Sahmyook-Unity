import {env} from 'cloudflare:workers'
import {acceptEvent} from '../../../auth/delivery-server'
import {eventOutcome,signedByResend} from '../../../auth/delivery-event'
import {rawMailBody} from '../../../auth/mail-body'

export const dynamic='force-dynamic'
const reply=(status:number)=>new Response(null,{status,headers:{'Cache-Control':'private, no-store'}})

export async function POST(request:Request){
 const secret=env.RESEND_WEBHOOK_SECRET
 if(!secret||env.SCHOOL_MAIL_MODE!=='school')return reply(503)
 const raw=await rawMailBody(request,32*1024).catch(()=>null)
 if(!raw||!signedByResend(request.headers,raw,secret))return reply(401)
 let event
 try{event=JSON.parse(new TextDecoder().decode(raw))}catch{return reply(400)}
 if(!event||typeof event.type!=='string')return reply(400)
 const state=eventOutcome(event)
 if(state===null)return reply(200)
 const id=event.data?.email_id
 if(typeof id!=='string'||!/^[\w-]{1,128}$/.test(id))return reply(400)
 try{await acceptEvent(id,state,event.data.to)}catch{return reply(503)}
 return reply(200)
}

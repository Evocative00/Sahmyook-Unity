import {env} from 'cloudflare:workers'
import {deliveryFailure} from '../../../auth/delivery-server'
import {rawMailBody} from '../../../auth/mail-body'
import {publicSiteUrl} from '../../../site.mjs'

export const dynamic='force-dynamic'
const reply=(failed=false,status=200,blocked=false)=>Response.json(blocked?{failed,blocked}:{failed},
 {status,headers:{'Cache-Control':'private, no-store'}})

export async function POST(request:Request){
 const url=new URL(request.url)
 const local=url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)
 if((!local&&url.origin!==new URL(publicSiteUrl).origin)||request.headers.get('origin')!==url.origin||
    (request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin'))return reply(false,403)
 if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply(false,400)
 const raw=await rawMailBody(request,128).catch(()=>null)
 if(!raw)return reply(false,400)
 let data
 try{data=JSON.parse(new TextDecoder().decode(raw))}catch{return reply(false,400)}
 const id=data?.challengeId
 if(typeof id!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)||Object.keys(data).length!==1)return reply(false,400)
 if(env.SCHOOL_MAIL_MODE!=='school'||!env.RESEND_WEBHOOK_SECRET)return reply()
 const result=await deliveryFailure(id).catch(()=>null)
 return reply(result?.failed,200,result?.blocked)
}

import {handlePilot} from '../../auth/pilot-server'
import {shieldReady} from '../../auth/limits-server'
import {emailActionProject,schoolCodes} from '../../mail-server'
import {publicSiteUrl} from '../../site.mjs'

export const dynamic='force-dynamic'
export const POST=(request:Request)=>handlePilot(request,false)
// Safe to probe during deploy. Never invoke the main dashboard's settlement code.
export async function GET(request:Request){
 const p=await emailActionProject()
 const school=p&&schoolCodes(p.project)&&new URL(request.url).origin===new URL(publicSiteUrl).origin
 const headers=new Headers({'Cache-Control':'private, no-store'})
 if(school&&shieldReady())headers.set('X-Mail-Protection','adaptive-v1')
 return Response.json({delivery:school?'school':'firebase'},{headers})
}

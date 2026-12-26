import handler from 'vinext/server/fetch-handler'
import {maintainProofs} from '../app/proof-cleanup'
import {pruneDeliveryHistory} from '../app/auth/delivery-server'
import {ownerSession} from '../app/owner-server'

// These are static, empty page templates, never responses from users. The
// production build supplies them from the private Worker module graph.
type AdminPages=Readonly<Record<'login'|'console'|'consoleWithPractice'|'practiceLogin'|'practice',string>>
async function adminPage(request:Request,env:Cloudflare.Env,pages:AdminPages){
  if(request.method!=='GET'&&request.method!=='HEAD')return
  const path=new URL(request.url).pathname
  if(path!=='/admin'&&path!=='/admin/practice')return
  const practice=path==='/admin/practice'
  if(practice&&!env.PRACTICE_DB)return
  const h=request.headers
  if(h.has('rsc')||h.has('next-action')||h.has('next-router-prefetch')||
     h.has('next-router-state-tree')||h.get('accept')?.includes('text/x-component'))return
  // Check the current session, including expiry and revocation, before
  // selecting a template. The APIs check authorization independently.
  const signedIn=await ownerSession(h)
  const html=practice?(signedIn?pages.practice:pages.practiceLogin)
    :!signedIn?pages.login:env.PRACTICE_DB?pages.consoleWithPractice:pages.console
  return new Response(request.method==='HEAD'?null:html,{headers:{
    'Content-Type':'text/html; charset=utf-8','X-Admin-Shell':'1',
    'Vary':'Cookie, RSC, Next-Router-State-Tree, Next-Router-Prefetch, Accept'
  }})
}

// In development the localhost-only Sites middleware injects a mock identity.
// A standalone build has no trusted identity proxy. Never accept identity
// headers from the internet. Only enable the production path behind Sites.
export default {
  async scheduled(controller:ScheduledController){
    if(controller.cron!=='17 * * * *')return
    await pruneDeliveryHistory(controller.scheduledTime).catch(()=>{})
    try{await maintainProofs(controller.scheduledTime)}
    catch{throw Error('Private proof cleanup incomplete')}
  },
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext, pages?:AdminPages) {
    if (!import.meta.env.DEV && env.TRUST_SITES_AUTH !== '1') {
      const clean = new Headers(request.headers)
      for (const key of [...clean.keys()]) {
        if (key.startsWith('oai-authenticated-user-')) clean.delete(key)
      }
      request = new Request(request, { headers: clean })
      const shell=pages&&await adminPage(request,env,pages)
      const res = shell??await handler.fetch(request, env, ctx)
      const response = new Response(res.body, res)
      const headers = response.headers
      headers.set('X-Frame-Options', 'DENY')
      if(!headers.has('Content-Security-Policy'))
        headers.set('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'self'; object-src 'none'")
      headers.set('Referrer-Policy', 'no-referrer')
      headers.set('X-Content-Type-Options', 'nosniff')
      headers.set('Cache-Control', 'private, no-store')
      return response
    }
    return handler.fetch(request, env, ctx)
  },
}

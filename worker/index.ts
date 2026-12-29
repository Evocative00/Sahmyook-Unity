import handler from 'vinext/server/fetch-handler'
import {maintainProofs} from '../app/proof-cleanup'
import {pruneDeliveryHistory} from '../app/auth/delivery-server'
import {ownerSession} from '../app/owner-server'

// These are static, empty page templates, never responses from users. The
// production build supplies them from the private Worker module graph.
type Pages=Readonly<Record<'home'|'login'|'console'|'consoleWithPractice'|'practiceLogin'|'practice',string>>
async function standaloneRoute(request:Request,env:Cloudflare.Env,pages:Pages){
  const h=request.headers
  if(h.has('rsc')||h.has('next-action')||h.has('next-router-prefetch')||
     h.has('next-router-state-tree')||h.get('accept')?.includes('text/x-component'))return
  const path=new URL(request.url).pathname
  // These exact routes consume only the sanitized Request and Worker bindings.
  // Reuse the same handlers (including their validation and cache invalidation)
  // without starting the React router. Never retry a partially handled write.
  if(path==='/api'||path.startsWith('/api/auth-mail')){
    try{
      switch(request.method+' '+path){
        case 'GET /api': return await (await import('../app/api/route')).GET(request)
        case 'POST /api': return await (await import('../app/api/route')).POST(request)
        case 'GET /api/auth-mail': return await (await import('../app/api/auth-mail/route')).GET(request)
        case 'POST /api/auth-mail': return await (await import('../app/api/auth-mail/route')).POST(request)
        case 'POST /api/auth-mail/confirm': return await (await import('../app/api/auth-mail/confirm/route')).POST(request)
        case 'POST /api/auth-mail/status': return await (await import('../app/api/auth-mail/status/route')).POST(request)
        case 'POST /api/auth-mail/webhook': return await (await import('../app/api/auth-mail/webhook/route')).POST(request)
      }
    }catch{
      return Response.json({error:'처리 결과를 확인하지 못했습니다. 다시 시도하기 전에 내역을 확인해 주세요.'},{status:500})
    }
    return
  }
  if(request.method!=='GET'&&request.method!=='HEAD')return
  const home=path==='/'
  if(!home&&path!=='/admin'&&path!=='/admin/practice')return
  const practice=path==='/admin/practice'
  if(practice&&!env.PRACTICE_DB)return
  // Check the current session, including expiry and revocation, before
  // selecting a template. The APIs check authorization independently.
  const signedIn=!home&&await ownerSession(h)
  const html=home?pages.home:practice?(signedIn?pages.practice:pages.practiceLogin)
    :!signedIn?pages.login:env.PRACTICE_DB?pages.consoleWithPractice:pages.console
  return new Response(request.method==='HEAD'?null:html,{headers:{
    'Content-Type':'text/html; charset=utf-8',[home?'X-Public-Shell':'X-Admin-Shell']:'1',
    'Vary':'Cookie, RSC, Next-Router-State-Tree, Next-Router-Prefetch, Accept'
  }})
}

// In development the localhost-only Sites middleware injects a mock identity.
// A standalone build has no trusted identity proxy. Never accept identity
// headers from the internet. Only enable the production path behind Sites.
export default {
  async scheduled(controller:ScheduledController){
    if(controller.cron==='*/5 * * * *'){
      const {checkOperations}=await import('../app/api/handlers')
      return checkOperations(Date.now())
    }
    if(controller.cron==='* * * * *'){
      const {settleTransfers}=await import('../app/transfer-server')
      const {settleDeadlines}=await import('../app/match-server')
      const {queueRematchNotices}=await import('../app/rematch-notice-server')
      const {expirePayouts,prunePayoutLimits}=await import('../app/payout-server')
      const {settleReceipts}=await import('../app/receipt-followup-server')
      const {sendReceiptReminders,sendRegistrationNotices}=await import('../app/match-mail-server')
      const {publicFunding}=await import('../app/public-funding')
      const now=Date.now()
      const followUp=async()=>{
        if(await settleReceipts(now))publicFunding.clear()
        // An optional email failure must not roll back a notice or close.
        await sendReceiptReminders(now).catch(()=>{})
      }
      const [deadlines,,expired]=await Promise.all([settleDeadlines(),settleTransfers(5),expirePayouts(),prunePayoutLimits(),followUp()])
      if(deadlines||expired)publicFunding.clear()
      await queueRematchNotices()
      await sendRegistrationNotices(Date.now()).catch(()=>{})
      return
    }
    if(controller.cron!=='17 * * * *')return
    await pruneDeliveryHistory(controller.scheduledTime).catch(()=>{})
    const [proofs,taxi]=await Promise.allSettled([
      maintainProofs(controller.scheduledTime),
      import('../app/taxi-daily-server').then(m=>m.renewTaxiDays(controller.scheduledTime))
    ])
    if(proofs.status==='rejected')throw Error('Private proof cleanup incomplete')
    if(taxi.status==='rejected')throw Error('Taxi schedule renewal incomplete')
  },
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext, pages?:Pages) {
    if (!import.meta.env.DEV && env.TRUST_SITES_AUTH !== '1') {
      const clean = new Headers(request.headers)
      for (const key of [...clean.keys()]) {
        if (key.startsWith('oai-authenticated-user-')) clean.delete(key)
      }
      request = new Request(request, { headers: clean })
      const direct=pages&&await standaloneRoute(request,env,pages)
      const res = direct??await handler.fetch(request, env, ctx)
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

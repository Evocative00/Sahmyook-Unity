import {env} from 'cloudflare:workers'
import {addressId} from '../mail-server'
import {randomCode,sendNumber,issueAction,type Kind} from './deliver-mail'
import {googleMailToken,mailCredential} from './google-mail'
import {recordDelivery,codeLifetime as lifetime} from './delivery-server'

const maxGuesses=5
const query=(sql:string,...args:unknown[])=>env.DB!.prepare(sql).bind(...args)
type Purpose={project:string;kind:Kind;email:string;uid:string}

async function fingerprints(ctx:Purpose,id:string,code:string){
 const {kind,project,email,uid}=ctx
 // Domain-separated HMACs. An exported D1 database alone cannot check PIN guesses.
 const address=await addressId(JSON.stringify(['mail-code-address',project,kind,email]))
 const student=await addressId(JSON.stringify(['mail-code-owner',address,uid]))
 const digest=await addressId(JSON.stringify(['mail-code-value',student,id,code]))
 return {address,student,digest}
}

export async function startNumber(ctx:Purpose,id:string){
 const code=randomCode()
 const {address,student,digest}=await fingerprints(ctx,id,code)
 const now=Date.now()
 // Supersede the old number before entering the provider. A slow earlier response
 // cannot reactivate an obsolete challenge because activation uses the unique id.
 await env.DB!.batch([
  query('DELETE FROM mail_challenges WHERE created<=? OR address=?',now-lifetime,address),
  query('INSERT INTO mail_challenges(id,address,student,digest,created,attempts,sent) VALUES(?,?,?,?,?,0,0)',
    id,address,student,digest,now)
 ])
 const result=await sendNumber(ctx.kind,ctx.email,env.RESEND_API_KEY!,code)
 // Delivery feedback is advisory. A tracking failure cannot invalidate a code or cause a resend.
 if(env.SCHOOL_MAIL_MODE==='school')await recordDelivery(ctx.kind,id,now,result,ctx.email).catch(()=>{})
 if(typeof result!=='object'||!('messageId' in result)){
  await query('DELETE FROM mail_challenges WHERE id=?',id).run()
  return typeof result==='object'?result:null
 }
 const sent=await query('UPDATE mail_challenges SET sent=1 WHERE id=? AND created>?',id,Date.now()-lifetime).run()
 return sent.meta.changes===1?{expiresAt:now+lifetime}:null
}

export async function consumeNumber(ctx:Purpose,id:string,code:string){
 const {address,student,digest}=await fingerprints(ctx,id,code)
 const cutoff=Date.now()-lifetime
 // D1 batch is atomic. A matching guess deletes the row, otherwise exactly
 // one failed attempt is recorded. Only a winning request can contact Google.
 const [used]=await env.DB!.batch([
  query('DELETE FROM mail_challenges WHERE id=? AND address=? AND student=? AND sent=1 AND created>? AND attempts<? AND digest=?',
   id,address,student,cutoff,maxGuesses,digest),
  query('UPDATE mail_challenges SET attempts=attempts+1 WHERE id=? AND address=? AND student=? AND sent=1 AND attempts<?',
   id,address,student,maxGuesses),
  query('DELETE FROM mail_challenges WHERE id=? AND (attempts>=? OR created<=?)',id,maxGuesses,cutoff)
 ])
 return used.meta.changes===1
}

// No new password is sent through our server. Firebase only creates an action
// after the email challenge is consumed successfully, never during test delivery.
export async function fulfillNumber(ctx:Purpose,apiKey:string){
 const credential=env.SCHOOL_MAIL_MODE==='school'?mailCredential(ctx.project,env.FIREBASE_MAIL_SERVICE):null
 const refresh=credential?(stale?:string)=>googleMailToken(credential,stale):undefined
 const googleToken=refresh?await refresh():env.FIREBASE_ACCESS_TOKEN!
 const action=await issueAction({...ctx,googleToken},refresh)
 if(!action||action.absent)return null
 const {oobCode}=action
 const apply=async(method:'resetPassword'|'update')=>{
  const r=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:'+method+'?key='+encodeURIComponent(apiKey),{
    method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify({oobCode})
  })
  if(!r.ok)return null
  const result=await r.json() as {email?:string;requestType?:string;localId?:string;emailVerified?:boolean;tenantId?:string}
  if(result.tenantId||result.email?.toLowerCase()!==ctx.email)return null
  return result
 }
 // Supplying only oobCode here checks its purpose and email without applying it.
 const check=await apply('resetPassword')
 if(check?.requestType!==ctx.kind)return null
 if(ctx.kind==='PASSWORD_RESET')return {oobCode}
 const user=await apply('update')
 // mailConfirm re-reads the verified account before granting a session.
 return user?.localId===ctx.uid && user.emailVerified!==false ? {} : null
}

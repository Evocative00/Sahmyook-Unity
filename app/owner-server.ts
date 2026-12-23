import {env} from 'cloudflare:workers'
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto'

export const standalone=()=>!import.meta.env.DEV&&env.TRUST_SITES_AUTH!=='1'
const cookieName='__Host-syu-owner'
const ttl=6*60*60
const format=/^[a-f0-9]{64}$/
const ready=()=>!!env.DB&&format.test(env.OWNER_KEY_HASH||'')
const digest=(text:string)=>createHash('sha256').update(text).digest('hex')
const cookie=(token:string)=>cookieName+'='+token+'; Max-Age='+(token?ttl:0)+'; Path=/; Secure; HttpOnly; SameSite=Strict'
// Changing the sole owner's deployment key invalidates all existing sessions.
const sessionId=(token:string)=>digest('owner-session-v1:'+env.OWNER_KEY_HASH+':'+token)
function current(headers:Pick<Headers,'get'>){
 const token=headers.get('cookie')?.split(';').map(part=>part.trim()).find(part=>part.startsWith(cookieName+'='))?.slice(cookieName.length+1)
 return token&&format.test(token)?sessionId(token):null
}
export async function ownerSession(headers:Pick<Headers,'get'>){
 const id=current(headers)
 if(!standalone()||!ready()||!id)return false
 return !!await env.DB!.prepare('SELECT 1 FROM owner_sessions WHERE id=? AND expires>?').bind(id,Date.now()).first()
}
function reply(status:number,error='',token?:string){
 const headers=new Headers({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
 if(token!==undefined)headers.set('Set-Cookie',cookie(token))
 if(status===429)headers.set('Retry-After','60')
 return Response.json(error?{error}:{ok:true},{status,headers})
}
export async function ownerAction(req:Request){
 const h=req.headers,url=new URL(req.url)
 if(!standalone()||url.protocol!=='https:'||h.get('origin')!==url.origin||h.get('x-ride')!=='1'||
    (h.has('sec-fetch-site')&&h.get('sec-fetch-site')!=='same-origin')||
    h.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')
  return reply(403,'운영자 로그인 페이지에서 다시 시도해 주세요.')
 if(!ready())return reply(503,'운영자 인증이 준비되지 않았습니다.')
 if(Number(h.get('content-length'))>1024)return reply(413,'입력값을 확인해 주세요.')
 const body=await req.json().catch(()=>null) as {action?:string;key?:string}|null
 const db=env.DB!,old=current(h)
 if(body?.action==='logout'){
  if(old)await db.prepare('DELETE FROM owner_sessions WHERE id=?').bind(old).run()
  return reply(200,'','')
 }
 if(body?.action!=='login')return reply(400,'요청을 확인해 주세요.')
 if(env.OWNER_LOGIN_LIMIT){
  const result=await env.OWNER_LOGIN_LIMIT.limit({key:'owner:'+ (h.get('cf-connecting-ip')||'local')})
  if(!result.success)return reply(429,'시도 횟수가 많습니다. 1분 뒤에 다시 시도해 주세요.')
 }
 const key=body.key
 if(typeof key!=='string'||!format.test(key)||
    !timingSafeEqual(Buffer.from(digest(key),'hex'),Buffer.from(env.OWNER_KEY_HASH!,'hex')))
  return reply(401,'운영자 키를 확인해 주세요.')
 const token=randomBytes(32).toString('hex'), now=Date.now()
 await db.batch([
  db.prepare('DELETE FROM owner_sessions WHERE expires<=? OR id=?').bind(now,old||''),
  db.prepare('INSERT INTO owner_sessions(id,expires) VALUES(?,?)').bind(sessionId(token),now+ttl*1000)
 ])
 return reply(200,'',token)
}

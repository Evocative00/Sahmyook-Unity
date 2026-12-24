import {env,withEnv} from 'cloudflare:workers'
import {createHmac} from 'node:crypto'
import {ownerSession,standalone} from '../../owner-server'
import {performAction,readDashboard} from '../handlers'
import {validRole,practiceReply,practiceReady} from '../practice-server'

export const dynamic='force-dynamic'
const unavailable=()=>practiceReply({error:'연습 환경을 확인할 수 없습니다. 운영 화면에서 다시 시도해 주세요.'},503)

async function handle(req:Request){
 try{
  const url=new URL(req.url),h=req.headers
  if(!standalone()||!await ownerSession(h))return practiceReply({error:'운영자 로그인이 필요합니다.'},401)
  if((h.has('sec-fetch-site')&&!['same-origin','none'].includes(h.get('sec-fetch-site')!))||
   (req.method==='POST'&&h.get('origin')!==url.origin))return practiceReply({error:'운영자 연습 화면에서 다시 시도해 주세요.'},403)
  const role=url.searchParams.get('role')
  if(!validRole(role)||url.searchParams.getAll('role').length!==1)return practiceReply({error:'연습 역할을 선택해 주세요.'},400)
  if(url.searchParams.has('evidence')||(url.searchParams.has('proof')&&role!=='admin'))
   return practiceReply({error:'연습용 영수증만 운영자 역할에서 확인할 수 있습니다.'},403)
  const db=env.PRACTICE_DB
  if(!db||db===env.DB||!env.PAYMENT_KEY||await env.DB!.prepare("SELECT 1 FROM sqlite_schema WHERE name='practice_instance'").first())return unavailable()
  // withEnv scopes all nested database calls to this request. Intentionally
  // omit real login, email, R2 and notification credentials from the scope.
  const PAYMENT_KEY=createHmac('sha256',env.PAYMENT_KEY).update('practice-only-v1').digest('hex')
  return await (withEnv({DB:db,FREE_PROOFS:'1',PAYMENT_KEY},async()=>{
   if(env.PRACTICE_DB||env.OWNER_KEY_HASH||!await env.DB!.prepare('SELECT 1 FROM practice_instance WHERE id=1').first())return unavailable()
   if(req.method==='POST')return performAction(req,role)
   if(!await practiceReady())return practiceReply({ready:false})
   return readDashboard(req,role)
  }) as Promise<Response>)
 }catch{return unavailable()}
}
export function GET(req:Request){return handle(req)}
export function POST(req:Request){return handle(req)}

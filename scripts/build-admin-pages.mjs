// Render the exact Vinext HTML and hydration payload once per build. Only
// owner_sessions exists in this isolated test DB. No production bindings,
// student data, public HTML assets or browser sessions are used.
import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
import {readFileSync,readdirSync,writeFileSync,copyFileSync,constants} from 'node:fs'
import {join,resolve} from 'node:path'
import {Miniflare} from 'miniflare'

const dist=resolve('dist/server')
const entry=join(dist,'index.js')
const cfg=JSON.parse(readFileSync(join(dist,'wrangler.json'),'utf8'))
assert(cfg.no_bundle&&cfg.main==='index.js')
const files=readdirSync(dist,{recursive:true}).filter(f=>f!=='index.js'&&f.endsWith('.js'))
const modules=['index.js',...files].map(file=>({type:'ESModule',path:join(dist,file)}))
const origin='https://admin-render.invalid'
const pages={}

async function render(withPractice){
  const key=randomBytes(32).toString('hex')
  const hash=createHash('sha256').update(key).digest('hex')
  let outbound=0
  const mf=new Miniflare({
    compatibilityDate:cfg.compatibility_date,compatibilityFlags:cfg.compatibility_flags,
    modulesRoot:dist,modules,cf:false,d1Databases:withPractice?['DB','PRACTICE_DB']:['DB'],
    d1Persist:false,bindings:{OWNER_KEY_HASH:hash},
    outboundService:()=>{outbound++;throw Error('No outbound calls during admin rendering')}
  })
  try{
    const db=await mf.getD1Database('DB')
    for(const sql of readFileSync('drizzle/0013_owner_sessions.sql','utf8').split('--> statement-breakpoint')){
      if(sql.trim())await db.prepare(sql.trim()).run()
    }
    const login=await mf.dispatchFetch(origin+'/owner',{
      method:'POST',headers:{origin,'content-type':'application/json','x-ride':'1'},
      body:JSON.stringify({action:'login',key})
    })
    assert.equal(login.status,200)
    await login.arrayBuffer()
    const cookie=login.headers.get('set-cookie')?.split(';')[0]
    assert(cookie)
    const session=await db.prepare('SELECT id FROM owner_sessions').first('id')
    assert(session)
    async function html(route,marker){
      const res=await mf.dispatchFetch(origin+route,{redirect:'manual',
        headers:marker==='login'||marker==='home'?{}:{cookie}})
      assert.equal(res.status,200)
      assert(!res.headers.has('set-cookie')&&!res.headers.has('x-admin-shell'))
      const view=await res.text()
      if(marker==='home')assert(view.includes('public-header')&&view.includes('삼육동행'))
      for(const name of ['login','console','practice'])
        assert.equal(view.includes('data-owner-'+name+'="true"'),marker===name,route+' '+name)
      for(const value of [key,hash,cookie.split('=')[1],session,origin])
        assert(!view.includes(value),'Unexpected request or session data in admin HTML')
      assert(view.includes('/_next/static/')&&view.includes('</html>'))
      return view
    }
    if(withPractice){
      pages.consoleWithPractice=await html('/admin','console')
      pages.practiceLogin=await html('/admin/practice','login')
      pages.practice=await html('/admin/practice','practice')
    }else{
      pages.home=await html('/','home')
      pages.login=await html('/admin','login')
      pages.console=await html('/admin','console')
    }
    assert.equal(outbound,0)
  }finally{await mf.dispose()}
}

await render(false)
await render(true)
// Keep all generated module paths relative to the original entry. Do not
// rewrite compiled JS, change the assets directory or add production secrets.
copyFileSync(entry,join(dist,'vinext-worker.js'),constants.COPYFILE_EXCL)
writeFileSync(entry,`import worker from './vinext-worker.js'
export * from './vinext-worker.js'
const pages=Object.freeze(${JSON.stringify(pages)})
export default {...worker,fetch(request,env,ctx){return worker.fetch(request,env,ctx,pages)}}
`)
console.log('홈·운영자 로그인·관리·연습 화면 사전 렌더링 완료')

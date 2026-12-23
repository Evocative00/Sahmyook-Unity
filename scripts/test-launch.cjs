// Local-only configuration checks on the compiled Worker. No .dev.vars or real users.
const { Miniflare } = require('miniflare')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { randomBytes } = require('node:crypto')

const root = path.resolve(__dirname, '..')
const dist = path.join(root,'dist/server')
const cfg = require(path.join(dist,'wrangler.json'))
const files = fs.readdirSync(dist, {recursive:true}).filter(file=>file!=='index.js' && file.endsWith('.js'))
const email = 'owner@example.test'
const owner = {'x-ride-console':'1','oai-authenticated-user-id':'test','oai-authenticated-user-email':email}
const guest = {'x-ride-receipt':randomBytes(20).toString('hex')}
const config = { name:'연습', date:'2090-03-13', place:'강당', contact:'모의 연락처', cap:30000, stage:'pre', requireCode:1, accepting:0, funding:1, rev:0 }
let external=0
async function verify(trusted, payment){
  const mf = new Miniflare({
    compatibilityDate:cfg.compatibility_date, compatibilityFlags:cfg.compatibility_flags,
    modulesRoot:dist, modules:['index.js',...files].map(f=>({type:'ESModule',path:path.join(dist,f)})),
    d1Databases:['DB'], r2Buckets:['BUCKET'], d1Persist:false, r2Persist:false,
    bindings:{ADMIN_EMAIL:email,...(trusted?{TRUST_SITES_AUTH:'1'}:{}),...(payment?{PAYMENT_KEY:payment}:{})},
    outboundService:()=>{external++;throw Error('No external calls expected')}
  })
  try{
    const db = await mf.getD1Database('DB')
    const migrations=path.join(root,'drizzle')
    for(const file of fs.readdirSync(migrations).filter(x=>x.endsWith('.sql')).sort()){
      for(const stmt of fs.readFileSync(path.join(migrations,file),'utf8').split('--> statement-breakpoint')){
        if(stmt.trim())await db.prepare(stmt.trim()).run()
      }
    }
    async function api(headers,body,status=200){
      const res = await mf.dispatchFetch('http://localhost/api',{
        headers:{...headers,'content-type':'application/json','x-ride':'1'},
        ...(body?{method:'POST',body:JSON.stringify(body)}:{})
      })
      const data = await res.json()
      assert.equal(res.status,status,data.error||'Unexpected status')
      assert.match(res.headers.get('cache-control')||'',/no-store/)
      return data
    }
    for(const headers of [{},guest]){
      const publicView = await api(headers)
      assert.equal(publicView.admin,false)
      assert.equal(publicView.paymentReady,undefined)
      assert.equal(publicView.reconciliationLog,undefined)
      assert.deepEqual(publicView.queue,[])
    }
    const admin = await api(owner)
    assert.equal(admin.admin,trusted)
    if(!trusted){
      assert.equal(admin.paymentReady,undefined)
      await api(owner,{...config,action:'save'},403)
      console.log('독립 빌드에서 모의 운영자 인증 비활성 확인')
      return
    }
    assert.equal(admin.paymentReady,false)
    await api(owner,{...config,action:'save'},503)
    assert.equal((await api(owner)).config.funding,0)
    await api(owner,{...config,action:'save',funding:0,requireCode:0})
    assert.equal((await api(guest)).config.requireCode,1)
    assert.equal(await db.prepare('SELECT requireCode FROM settings WHERE id=1').first('requireCode'),1)
    // Simulate a configuration losing its binding while already open.
    await db.prepare('UPDATE settings SET funding=1 WHERE id=1').run()
    await api(guest,{action:'match',consent:true,max:5000,sender:'연습',configRev:1},503)
    await api(owner,{...config,action:'save',funding:0,rev:1})
    assert.equal((await api(owner)).config.funding,0)
    assert.equal(await db.prepare('SELECT COUNT(*) n FROM parts').first('n'),0)
    console.log((payment?'형식 오류':'설정 누락')+' 시 신규 오픈·연결 거부, 기존 접수 닫기 허용')
  }finally{await mf.dispose()}
}
async function main(){
  await verify(false,randomBytes(32).toString('hex'))
  await verify(true)
  await verify(true,'mock-invalid')
  assert.equal(external,0)
}
main().catch(error=>{console.error(error);process.exitCode=1})

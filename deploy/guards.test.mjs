import test from 'node:test'
import assert from 'node:assert/strict'
import {active,buildIdentity,checkBindings,checkSchema,mailBindings,practiceDatabase,worker} from './guards.mjs'
import {promote} from './promote.mjs'
import {checkPreview} from './health.mjs'

test('only the pre-deploy check can accept the old share and preview URLs',()=>{
  const old='https://samyook-donghaeng.joony1024.workers.dev/'
  const current='https://sudonghaeng.kr/'
  const page=(url,image=url)=>'<meta property="og:url" content="'+url+'"/><meta property="og:image" content="'+image+'suya.png"/>'
  checkPreview(page(old),{allowPrevious:true})
  checkPreview(page(current),{allowPrevious:true})
  checkPreview(page(current))
  assert.throws(()=>checkPreview(page(old)))
  assert.throws(()=>checkPreview(page(current,old)))
  assert.throws(()=>checkPreview(page(current)+page(old)))
  assert.throws(()=>checkPreview(page('https://example.org/'),{allowPrevious:true}))
})

function simulate(){
  let state={version:'old',deployment:1}
  const changes=[]
  const activate=version=>{
    changes.push(version)
    state={version,deployment:state.deployment+1}
  }
  return {previous:state,current:()=>state,candidate:'new',activate,changes,wait:async()=>{}}
}

test('a timeout after promotion still triggers the service check',async()=>{
  const run=simulate()
  let checked=false
  await promote({...run,activate:id=>{run.activate(id);throw Error('timeout')},probe:()=>{checked=true}})
  assert(checked)
  assert.deepEqual(run.changes,['new'])
})

test('repeated failed checks restore the previous version and fail the build',async()=>{
  const run=simulate()
  await assert.rejects(promote({...run,probe:()=>{throw Error('unhealthy')}}),/unhealthy/)
  assert.deepEqual(run.changes,['new','old'])
})

test('an intervening release must never be rolled back',async()=>{
  const run=simulate()
  await assert.rejects(promote({...run,probe:()=>{run.activate('other');throw Error('unhealthy')}}))
  assert.deepEqual(run.changes,['new','other'])
})

test('an outdated build cannot replace a newer deployment',async()=>{
  const run=simulate()
  run.activate('hotfix')
  await assert.rejects(promote(run))
  assert.deepEqual(run.changes,['hotfix'])
})

test('only main from Workers Builds can publish',()=>{
  const env={WORKERS_CI:'1',WORKERS_CI_BRANCH:'main',WORKERS_CI_BUILD_UUID:'build',WORKERS_CI_COMMIT_SHA:'a'.repeat(40)}
  assert.deepEqual(buildIdentity(env),{sha:env.WORKERS_CI_COMMIT_SHA,build:'build'})
  for(const changed of [{WORKERS_CI:'0'},{WORKERS_CI_BRANCH:'feat/test'},{WORKERS_CI_BUILD_UUID:''},
    {WORKERS_CI_COMMIT_SHA:'main'},{WRANGLER_CI_OVERRIDE_NAME:worker+'-preview'}]){
    assert.throws(()=>buildIdentity({...env,...changed}))
  }
})

test('the migration set and schema must be explicitly reviewed',()=>{
  checkSchema()
  assert.throws(()=>checkSchema('changed'))
})

test('school mail deploys with an intact secret set or without any production mail bindings',()=>{
  const names=['FIREBASE_MAIL_SERVICE','RESEND_API_KEY','SCHOOL_MAIL_MODE']
  const bindings=names.map(name=>({name,type:'secret_text'}))
  assert.deepEqual(mailBindings([]),[])
  assert.deepEqual(mailBindings(bindings),names)
  const keys=['TURNSTILE_SECRET_KEY','TURNSTILE_SITE_KEY'].map(name=>({name,type:'secret_text'}))
  assert.deepEqual(mailBindings([...bindings,...keys]),[...names,...keys.map(k=>k.name)])
  assert.throws(()=>mailBindings([...bindings,keys[0]]))
  assert.throws(()=>mailBindings([...bindings,keys[0],{...keys[1],type:'plain_text'}]))
  assert.throws(()=>mailBindings(keys))
  assert.throws(()=>mailBindings(bindings.slice(0,2)))
  assert.throws(()=>mailBindings([bindings[0],bindings[0],bindings[2]]))
  bindings[0].type='plain_text'
  assert.throws(()=>mailBindings(bindings))
})

test('the private practice binding is required, pinned and separate',()=>{
  const wrong={name:'PRACTICE_DB',type:'d1',id:'wrong'}
  for(const bindings of [[],[wrong],[wrong,wrong],[{...wrong,type:'plain_text'}]]){
    assert.throws(()=>practiceDatabase(bindings),/연습 D1/)
  }
})

test('the latest deployment must have exactly one active version',()=>{
  const older={created_on:'2026-01-01',id:'old',versions:[{version_id:'a',percentage:100}]}
  const current={created_on:'2026-01-02',id:'new',versions:[{version_id:'b',percentage:100}]}
  assert.deepEqual(active([older,current]),{deployment:'new',version:'b'})
  assert.throws(()=>active([]))
  assert.throws(()=>active([{...current,versions:[{percentage:50},{percentage:50}]}]))
})

test('unexpected bindings, missing secrets or a different database block release',()=>{
  const bindings=['FIREBASE_PROJECT_ID','FIREBASE_WEB_KEY','MAIL_KEY','OWNER_KEY_HASH','PAYMENT_KEY']
    .map(name=>({name,type:'secret_text'}))
  bindings.push({name:'FREE_PROOFS'},{name:'OWNER_LOGIN_LIMIT'},{name:'DB',type:'d1',id:'local'})
  assert.throws(()=>checkBindings({bindings}),/D1/)
  assert.throws(()=>checkBindings({bindings:[...bindings,{name:'BUCKET'}]}),/바인딩/)
  bindings[0].type='plain_text'
  assert.throws(()=>checkBindings({bindings}),/FIREBASE_PROJECT_ID/)
})

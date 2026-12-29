import test from 'node:test'
import assert from 'node:assert/strict'
import {active,buildIdentity,checkBindings,checkSchema,mailBindings,practiceDatabase,proofBindings,publicUrl,worker} from './guards.mjs'
import {promote} from './promote.mjs'
import {checkPreview} from './health.mjs'
import {checkStage} from '../scripts/deploy-version.mjs'
import {proofConfig} from '../scripts/worker-stage.mjs'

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
  const webhook={name:'RESEND_WEBHOOK_SECRET',type:'secret_text'}
  assert.deepEqual(mailBindings([...bindings,webhook]),[...names,webhook.name].sort())
  assert.throws(()=>mailBindings([webhook]))
  assert.throws(()=>mailBindings([...bindings,{...webhook,type:'plain_text'}]))
  assert.throws(()=>mailBindings([...bindings,webhook,webhook]))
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

const privateBucket={name:'BUCKET',type:'r2_bucket',bucket_name:'sudonghaeng-private-proofs'}
const fallback={name:'FREE_PROOFS',type:'plain_text',text:'1'}
const transition={currentVersion:'bd873ce6-97a7-403a-a93d-f1993b990e3a'}

test('only the reviewed active version can lack the private bucket',()=>{
  proofBindings([fallback],transition)
  proofBindings([fallback,privateBucket])
  proofBindings([fallback,privateBucket],{currentVersion:'next'})
  assert.throws(()=>proofBindings([fallback]),/R2/)
  assert.throws(()=>proofBindings([fallback],{currentVersion:'another'}),/R2/)
  assert.throws(()=>proofBindings([fallback],{beforeUpgrade:true}),/R2/)
  for(const bad of [[],[fallback,fallback],[{...fallback,text:'0'}],[{...fallback,type:'secret_text'}]]){
    assert.throws(()=>proofBindings([privateBucket,...bad]),/증빙/)
    assert.throws(()=>proofBindings(bad,transition),/증빙/)
  }
})

test('reject alternate or extra R2 targets, even during the first rollout',()=>{
  for(const changed of [{name:'OTHER'},{type:'plain_text'},{bucket_name:'sahmyook-local-files'},
    {bucket_name:'another-private-bucket'},{bucket_name:''},{jurisdiction:'eu'},{raw:true},
    {endpoint:'https://example.org/'},{custom_endpoint:'https://example.org/'},{preview_bucket_name:'preview'}]){
    const bindings=[fallback,{...privateBucket,...changed}]
    assert.throws(()=>proofBindings(bindings),/R2/)
    assert.throws(()=>proofBindings(bindings,transition),/R2/)
  }
  for(const name of ['BUCKET','OTHER']){
    assert.throws(()=>proofBindings([fallback,privateBucket,{...privateBucket,name}]),/R2/)
  }
})

test('staging pins production storage and cron while keeping other Workers isolated',()=>{
  const isolated=new URL('https://other.example.org/')
  assert.deepEqual(proofConfig('other',isolated),{vars:{FREE_PROOFS:'1'}})
  assert.throws(()=>proofConfig('other',publicUrl))
  assert.throws(()=>proofConfig(worker,isolated))
  const proofs=proofConfig(worker,publicUrl)
  const bucket={binding:'BUCKET',bucket_name:'sudonghaeng-private-proofs'}
  assert.deepEqual(proofs,{vars:{FREE_PROOFS:'1'},r2_buckets:[bucket],tail_consumers:[{service:'samyook-donghaeng-monitor'}],triggers:{crons:['17 * * * *','*/5 * * * *','* * * * *']}})
  const staged={...proofs,name:worker,preview_urls:false,workers_dev:true,
    compatibility_date:'2026-05-15',compatibility_flags:['nodejs_compat'],
    ratelimits:[{name:'OWNER_LOGIN_LIMIT',namespace_id:'83117',simple:{limit:8,period:60}}],
    d1_databases:[{binding:'DB',database_id:'db'},{binding:'PRACTICE_DB',database_id:'practice'}]}
  checkStage(staged,'db','practice')
  for(const changed of [{r2_buckets:undefined},{r2_buckets:[]},{r2_buckets:[bucket,bucket]},
    {r2_buckets:[{...bucket,endpoint:'https://example.org/'}]},{vars:{FREE_PROOFS:'1',R2_ENDPOINT:'bad'}},
    {vars:{}},{triggers:{}},{tail_consumers:[]},{tail_consumers:[{service:'other'}]},{preview_urls:true},{workers_dev:false},{compatibility_flags:[]},
    {ratelimits:[]},{d1_databases:[staged.d1_databases[0]]}]){
    assert.throws(()=>checkStage({...staged,...changed},'db','practice'))
  }
})

test('unexpected bindings, missing secrets or a different database block release',()=>{
  const bindings=['FIREBASE_PROJECT_ID','FIREBASE_WEB_KEY','MAIL_KEY','OWNER_KEY_HASH','PAYMENT_KEY']
    .map(name=>({name,type:'secret_text'}))
  bindings.push(fallback,{name:'OWNER_LOGIN_LIMIT'},{name:'DB',type:'d1',id:'local'})
  assert.throws(()=>checkBindings({bindings}),/R2/)
  assert.throws(()=>checkBindings({bindings},transition),/D1/)
  bindings.push(privateBucket)
  assert.throws(()=>checkBindings({bindings}),/D1/)
  const parking={name:'LATE_PARKING_GRANT',type:'secret_text'}
  assert.throws(()=>checkBindings({bindings:[...bindings,parking]}),/D1/)
  assert.throws(()=>checkBindings({bindings:[...bindings,{...parking,type:'plain_text'}]}),/LATE_PARKING_GRANT/)
  assert.throws(()=>checkBindings({bindings:[...bindings,parking,parking]}),/바인딩/)
  assert.throws(()=>checkBindings({bindings:[...bindings,{name:'BUCKET'}]}),/바인딩/)
  assert.throws(()=>checkBindings({bindings:[...bindings,{name:'R2_ENDPOINT',type:'plain_text'}]}),/바인딩/)
  bindings[0].type='plain_text'
  assert.throws(()=>checkBindings({bindings}),/FIREBASE_PROJECT_ID/)
})

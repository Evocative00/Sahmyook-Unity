import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {stageWorker} from './worker-stage.mjs'
import {active,checkBindings,checkRuntime,mailBindings,practiceDatabase,proofBucket,publicUrl,worker} from '../deploy/guards.mjs'
import {homeAssets,smoke} from '../deploy/health.mjs'
import {promote} from '../deploy/promote.mjs'

const read=path=>JSON.parse(readFileSync(path,'utf8'))
const settings='deploy/wrangler.json'

export function checkStage(staged,db,practiceId){
  assert.equal(staged.name,worker)
  checkRuntime(staged)
  const [primary,practice]=staged.d1_databases
  assert(staged.d1_databases.length===2 && primary.binding==='DB' && primary.database_id===db &&
    practice.binding==='PRACTICE_DB' && practice.database_id===practiceId,'배포 D1 대상 불일치')
  assert.deepEqual(staged.r2_buckets,[{binding:'BUCKET',bucket_name:proofBucket}])
  assert.deepEqual(staged.vars,{FREE_PROOFS:'1'})
  assert.deepEqual(staged.triggers,{crons:['17 * * * *','*/5 * * * *','* * * * *']})
  assert.deepEqual(staged.tail_consumers,[{service:'samyook-donghaeng-monitor'}])
  assert.equal(staged.workers_dev,true)
  assert.equal(staged.preview_urls,false)
  assert.deepEqual(staged.ratelimits,[{name:'OWNER_LOGIN_LIMIT',namespace_id:'83117',simple:{limit:8,period:60}}])
}

// Workers Builds and manual production releases both inspect the candidate
// before switching traffic. Only manual releases can apply D1 migrations.
export async function prepareProduction({live,env=process.env,local}){
  assert.equal(read(settings).name,worker)
  function wrangler(config,...args){
    return execFileSync(process.execPath,['node_modules/wrangler/bin/wrangler.js',...args,'--config',config],{
      encoding:'utf8',stdio:['ignore','pipe','inherit'],env:{...env,NO_COLOR:'1',WRANGLER_SEND_METRICS:'false'}
    })
  }
  const info=(...args)=>JSON.parse(wrangler(settings,...args,'--json'))
  const current=()=>active(info('deployments','list'))
  function inspect(id){
    const version=info('versions','view',id)
    assert.equal(version.id,id)
    return version.resources
  }

  const previous=current()
  const resources=inspect(previous.version)
  const db=checkBindings(resources,{currentVersion:previous.version})
  const practiceId=practiceDatabase(resources.bindings)
  if(local)assert(local.id===db && local.practiceId===practiceId,'수동 배포 D1 대상 불일치')
  const mail=mailBindings(resources.bindings)
  if(live && mail.includes('SCHOOL_MAIL_MODE')){
    assert(mail.includes('TURNSTILE_SECRET_KEY'),'학교 메일 보호 키 두 개를 먼저 연결하세요.')
  }
  const expected=homeAssets()
  const config=stageWorker({worker,url:publicUrl,name:'samyook-donghaeng-free',id:db,practiceId,
    forbidden:[db,practiceId,env.CLOUDFLARE_API_TOKEN,env.CF_API_TOKEN,...(local?.forbidden||[])].filter(Boolean)})
  checkStage(read(config),db,practiceId)
  // A Workers Scripts token must never look up or auto-create an R2 bucket.
  wrangler(config,'deploy','--no-experimental-provision','--dry-run')
  await smoke()
  console.log('운영 설정, D1·R2 대상, 빌드 및 현재 서비스 확인 완료. 기존 버전',previous.version)

  async function publish(message,beforePromotion){
    assert(live,'점검 전용 실행에서는 업로드할 수 없습니다.')
    checkStage(read(config),db,practiceId)
    const uploaded=wrangler(config,'versions','upload','--no-experimental-provision','--message',message)
    const candidate=uploaded.match(/Worker Version ID:\s*([a-f0-9-]{36})/i)?.[1]
    assert(candidate && candidate!==previous.version,'업로드한 새 버전을 확인할 수 없습니다.')
    const next=inspect(candidate)
    assert.equal(checkBindings(next),db)
    assert.deepEqual(mailBindings(next.bindings),mail,'메일 시크릿 상속 확인 실패')
    const hasGrant=resources=>resources.bindings.some(b=>b.name==='LATE_PARKING_GRANT')
    assert.equal(hasGrant(next),hasGrant(resources),'주차비 예외 접수 설정이 바뀌었습니다.')
    beforePromotion()
    await promote({previous,candidate,current,probe:()=>smoke(expected),
      activate:id=>wrangler(config,'versions','deploy',id+'@100%','--yes','--message',
        id===candidate?message:'Restore after failed health check for '+message)
    })
  }
  return {config,publish}
}

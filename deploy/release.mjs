import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {stageWorker} from '../scripts/worker-stage.mjs'
import {active,buildIdentity,checkBindings,checkHead,checkSchema,mailBindings,practiceDatabase,publicUrl,worker} from './guards.mjs'
import {homeAssets,smoke} from './health.mjs'
import {promote} from './promote.mjs'

const live=process.argv[2]==='--publish'
assert(process.argv.length===3 && (live || process.argv[2]==='--check'),'--check 또는 --publish 필요')
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const settings='deploy/wrangler.json'
assert.equal(read(settings).name,worker)
checkSchema()
const identity=live ? buildIdentity() : null
if(live){
  assert.deepEqual(read('work/tested.json'),identity,'동일한 빌드의 테스트 통과 기록이 필요합니다.')
  checkHead(identity.sha)
}

function wrangler(config,...args){
  return execFileSync(process.execPath,['node_modules/wrangler/bin/wrangler.js',...args,'--config',config],{
    encoding:'utf8',stdio:['ignore','pipe','inherit'],env:{...process.env,NO_COLOR:'1',WRANGLER_SEND_METRICS:'false'}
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
// The first rollout takes the new binding from an inactive version. Builds
// have Workers Scripts permissions only. No D1 access or DB IDs in Git.
const beforeUpgrade=previous.version==='0da4c528-d646-4090-805f-938128895ce9'
const db=checkBindings(resources,{beforeUpgrade})
const source=beforeUpgrade?inspect('9b4d7843-c0b2-4b5b-a4b6-4b27cdf52aa4'):resources
assert.equal(checkBindings(source),db)
const practiceId=practiceDatabase(source.bindings)
if(live && mailBindings(resources.bindings).includes('SCHOOL_MAIL_MODE')){
  assert(mailBindings(resources.bindings).includes('TURNSTILE_SECRET_KEY'),'학교 메일 보호 키 두 개를 먼저 연결하세요.')
}
const expected=homeAssets()
const config=stageWorker({worker,url:publicUrl,name:'samyook-donghaeng-free',id:db,practiceId,
  forbidden:[db,practiceId,process.env.CLOUDFLARE_API_TOKEN,process.env.CF_API_TOKEN].filter(Boolean)})
const staged=read(config)
assert.deepEqual(staged.d1_databases.map(d=>[d.binding,d.database_id]),[['DB',db],['PRACTICE_DB',practiceId]])
checkBindings({...source,script_runtime:staged})
wrangler(config,'deploy','--dry-run')
await smoke()
console.log('운영 설정, D1 대상, 빌드 및 현재 서비스 확인 완료. 기존 버전',previous.version)
if(!live) process.exit(0)

// Upload alone does not route traffic. Verify inherited secrets before activation.
const message='main '+identity.sha
const uploaded=wrangler(config,'versions','upload','--message',message)
const candidate=uploaded.match(/Worker Version ID:\s*([a-f0-9-]{36})/i)?.[1]
assert(candidate && candidate!==previous.version,'업로드한 새 버전을 확인할 수 없습니다.')
const next=inspect(candidate)
assert.equal(checkBindings(next),db)
assert.deepEqual(mailBindings(next.bindings),mailBindings(resources.bindings),'메일 시크릿 상속 확인 실패')
checkHead(identity.sha)
await promote({previous,candidate,current,probe:()=>smoke(expected),
  activate:id=>wrangler(config,'versions','deploy',id+'@100%','--yes','--message',
    id===candidate?message:'Restore after failed health check for '+identity.sha)
})

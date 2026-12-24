import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readdirSync, readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {publicSiteUrl} from '../app/site.mjs'

export const worker='samyook-donghaeng'
export const workerUrl=new URL('https://'+worker+'.joony1024.workers.dev/')
export const publicUrl=new URL(publicSiteUrl)
export const digest=value=>createHash('sha256').update(value).digest('hex')

export function schemaHash(){
  const files=['db/schema.ts',...readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort().map(x=>'drizzle/'+x)]
  return digest(JSON.stringify(files.map(file=>[file,readFileSync(file,'utf8').replaceAll('\r\n','\n')])))
}

// Update only after the corresponding production D1 migration has been verified.
export function checkSchema(hash=schemaHash()){
  assert.equal(hash,'760eecac2581e51a1d70ac7ff23bd94a7004876554d284858f2cbe640ac5cb71','D1 변경을 먼저 검토하고 운영 적용 여부를 확인하세요.')
}

export function buildIdentity(env=process.env){
  const {WORKERS_CI,WORKERS_CI_COMMIT_SHA:sha,WORKERS_CI_BRANCH,WORKERS_CI_BUILD_UUID:build}=env
  assert(WORKERS_CI==='1' && WORKERS_CI_BRANCH==='main' && build && /^[a-f0-9]{40}$/.test(sha),
    'Cloudflare Workers Builds의 main 빌드만 허용합니다.')
  assert(!env.WRANGLER_CI_OVERRIDE_NAME || env.WRANGLER_CI_OVERRIDE_NAME===worker,'Worker 이름 불일치')
  return {sha,build}
}

export function checkHead(sha){
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8',timeout:30000,env:{...process.env,GIT_TERMINAL_PROMPT:'0'}}).trim()
  assert.equal(git('rev-parse','HEAD'),sha,'체크아웃한 커밋이 다릅니다.')
  const latest=git('ls-remote','--exit-code','https://github.com/Evocative00/Sahmyook-Unity.git','refs/heads/main')
  assert.equal(latest.split(/\s/)[0],sha,'main에 더 최신 변경이 있습니다.')
}

export function mailBindings(bindings){
  const optional=['FIREBASE_MAIL_SERVICE','RESEND_API_KEY','SCHOOL_MAIL_MODE']
  const found=bindings.filter(b=>optional.includes(b.name))
  assert(found.length===0 || (found.length===optional.length&&optional.every(name=>found.some(b=>b.name===name&&b.type==='secret_text'))),
    '인증번호 전용 비밀 설정을 확인하세요.')
  const shield=['TURNSTILE_SECRET_KEY','TURNSTILE_SITE_KEY']
  const keys=bindings.filter(b=>shield.includes(b.name))
  assert(keys.length===0 || (found.length===optional.length && keys.length===2 &&
    shield.every(name=>keys.some(b=>b.name===name && b.type==='secret_text'))),'Turnstile 비밀 설정을 확인하세요.')
  return [...found,...keys].map(b=>b.name).sort()
}

export function practiceDatabase(bindings){
  const practice=bindings.filter(b=>b.name==='PRACTICE_DB')
  assert(practice.length===1 && practice[0].type==='d1' && typeof practice[0].id==='string' &&
    digest(practice[0].id)==='949dddaacc5e7722f8dbcf4fd5a30e9dfdc0ca1be26107fba770fbcaba97cbc7','연습 D1 불일치')
  return practice[0].id
}

export function checkBindings({bindings,script_runtime:runtime},{beforeUpgrade=false}={}){
  const required=['FIREBASE_PROJECT_ID','FIREBASE_WEB_KEY','OWNER_KEY_HASH','MAIL_KEY','PAYMENT_KEY']
  required.push(...mailBindings(bindings))
  const byName=Object.fromEntries(bindings.map(b=>[b.name,b]))
  const hasPractice=bindings.some(b=>b.name==='PRACTICE_DB')
  assert.equal(bindings.length,required.length+3+Number(hasPractice),'운영 바인딩 변경을 검토하세요.')
  for(const key of required) assert.equal(byName[key]?.type,'secret_text',key+' 누락')
  const {DB,FREE_PROOFS,OWNER_LOGIN_LIMIT:limit}=byName
  assert(DB?.type==='d1' && digest(DB.id)==='35d1d33b9c292cd12b6ed2ffb630cefd896e519a3fcf1e373f127e2c8f136f4c','운영 D1 불일치')
  if(hasPractice||!beforeUpgrade)assert.notEqual(practiceDatabase(bindings),DB.id)
  assert(FREE_PROOFS?.type==='plain_text' && FREE_PROOFS.text==='1','증빙 저장 설정 불일치')
  assert(limit?.type==='ratelimit' && limit.namespace_id==='83117' && limit.simple.limit===8 && limit.simple.period===60,'로그인 제한 불일치')
  assert.equal(runtime.compatibility_date,'2026-05-15')
  assert.deepEqual(runtime.compatibility_flags,['nodejs_compat'])
  return DB.id
}

export function active(list){
  const [current]=list.toSorted((a,b)=>Date.parse(b.created_on)-Date.parse(a.created_on))
  assert(current?.id && current.versions.length===1 && current.versions[0].percentage===100,'운영 버전을 하나로 확정할 수 없습니다.')
  return {deployment:current.id,version:current.versions[0].version_id}
}

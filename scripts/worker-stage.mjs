import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {proofBucket,publicUrl,worker as production} from '../deploy/guards.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const fail=message=>{throw Error(message)}

// Never inherit Vite's local R2 name, a preview bucket, or endpoint overrides.
export function proofConfig(worker,url){
 const vars={FREE_PROOFS:'1'}
 if((worker===production)!==(url.href===publicUrl.href))fail('운영 Worker와 공유 주소가 일치하지 않습니다.')
 if(worker!==production)return {vars}
 return {vars,r2_buckets:[{binding:'BUCKET',bucket_name:proofBucket}],
   tail_consumers:[{service:'samyook-donghaeng-monitor'}],triggers:{crons:['17 * * * *','*/5 * * * *','* * * * *']}}
}

export function stageWorker({worker,url,name,id,practiceId,forbidden}){
 if(practiceId===id || (worker===production&&!practiceId))fail('운영 DB와 연습 DB를 분리하세요.')
 const proofs=proofConfig(worker,url)
 const server=path.join(root,'dist/server'),client=path.join(root,'dist/client')
 const built=JSON.parse(fs.readFileSync(path.join(server,'wrangler.json'),'utf8'))
 if(!built.no_bundle||built.main!=='index.js')fail('빌드 출력 구조를 검토하세요.')
 // Only copy ES modules to an isolated Worker directory. Never upload the
 // .dev.vars copied by Vite or use the development bindings from its config.
 const posix=f=>f.split(path.sep).join('/')
 const target=path.join(root,'work')
 fs.mkdirSync(target,{recursive:true})
 const stage=fs.mkdtempSync(path.join(target,'worker-'))
 const privatePattern=/(^|\/)(\.dev\.vars|\.env|\.git|\.wrangler|\.secrets)([./]|$)|\.(key|pem|map|sqlite|db)$/i
 for(const dir of [server,client]){
  let correctLink=false
  for(const relative of fs.readdirSync(dir,{recursive:true})){
   const src=path.join(dir,relative)
   if(fs.lstatSync(src).isSymbolicLink())fail('빌드에 심볼릭 링크가 있습니다.')
   if(dir===client&&privatePattern.test(posix(relative)))fail('정적 파일의 비공개 경로를 확인하세요.')
   if(!fs.statSync(src).isFile())continue
   if(dir===server&&!relative.endsWith('.js'))continue
   const buf=fs.readFileSync(src)
   if(forbidden.some(s=>buf.includes(s)))fail('배포 파일에 비밀값이 포함되어 있습니다.')
   if(buf.includes(url.href))correctLink=true
   if(dir===server){
    const dest=path.join(stage,relative)
    fs.mkdirSync(path.dirname(dest),{recursive:true})
    fs.copyFileSync(src,dest)
   }
  }
  if(!correctLink)fail('독립 사이트 공유 주소가 빌드에 적용되지 않았습니다.')
 }
 const config=path.join(stage,'wrangler.json')
 fs.writeFileSync(config,JSON.stringify({
  name:worker,main:built.main,no_bundle:true,rules:built.rules,compatibility_date:built.compatibility_date,
  compatibility_flags:built.compatibility_flags,workers_dev:true,preview_urls:false,
  assets:{directory:posix(path.relative(stage,client))},...proofs,
  ratelimits:[{name:'OWNER_LOGIN_LIMIT',namespace_id:'83117',simple:{limit:8,period:60}}],
  d1_databases:[{binding:'DB',database_name:name,database_id:id,migrations_dir:posix(path.relative(stage,path.join(root,'drizzle')))},
    ...(practiceId?[{binding:'PRACTICE_DB',database_name:'samyook-donghaeng-practice',database_id:practiceId}]:[])]
 },null,2))
 return config
}

import {stageWorker} from './worker-stage.mjs'
import {checkSchema,publicUrl,workerUrl,worker as production} from '../deploy/guards.mjs'
import {prepareProduction} from './deploy-version.mjs'
// Dedicated Cloudflare Worker. No Sites identity, local R2 or development variables.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {randomBytes, createHash} from 'node:crypto'

const root=fileURLToPath(new URL('../',import.meta.url))
const folder=path.resolve(process.env.SYU_PRIVATE_DIR || path.join(root,'../cloudflare-private'))
const action=process.argv[2]
const read=f=>fs.readFileSync(path.join(folder,f),'utf8').trim()
const fail=message=>{throw Error(message)}
const outside=path.relative(fs.realpathSync(root),fs.realpathSync(folder))
if(!outside.startsWith('..'+path.sep)&&!path.isAbsolute(outside))fail('운영 파일은 저장소 바깥에 보관하세요.')
if(!['init','prepare','deploy','rotate'].includes(action))fail('init / prepare / deploy / rotate 중 하나를 선택하세요.')
const origin=new URL(read('origin.txt'))
const worker=origin.hostname.match(/^([a-z0-9-]+)\.[a-z0-9-]+\.workers\.dev$/)?.[1]
if(!worker||origin.protocol!=='https:'||origin.href!==origin.origin+'/')fail('origin.txt의 workers.dev 주소를 확인하세요.')
if(process.env.WRANGLER_CI_OVERRIDE_NAME && process.env.WRANGLER_CI_OVERRIDE_NAME!==worker)fail('Worker 이름 불일치')
if(worker===production && origin.href!==workerUrl.href)fail('운영 Worker 주소를 확인하세요.')
const initial=process.argv.includes('--first')
if(worker===production && action==='deploy' && initial)fail('운영 Worker는 최초 배포 대상이 아닙니다.')
const url=origin.href===workerUrl.href ? publicUrl : origin
const id=read('db-id.txt')
if(!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(id)||id.startsWith('00000000-'))fail('원격 D1 ID가 필요합니다.')
const name='samyook-donghaeng-free'
const secrets=path.join(folder,'worker-secrets.json')
const owner=path.join(folder,'owner-key.txt')
const hex=()=>randomBytes(32).toString('hex')
const digest=key=>createHash('sha256').update(key).digest('hex')
const writeNew=(file,value)=>fs.writeFileSync(file,value,{mode:0o600,flag:'wx'})
const web=fs.existsSync(path.join(folder,'firebase-web.json'))?JSON.parse(read('firebase-web.json')):{}
if(Object.keys(web).length&&(!/^AIza[\w-]{35}$/.test(web.FIREBASE_WEB_KEY)||!/^[a-z0-9-]+$/.test(web.FIREBASE_PROJECT_ID)))fail('Firebase 웹 설정을 확인하세요.')
if(action==='init'){
 if(fs.existsSync(secrets)||fs.existsSync(owner))fail('기존 키를 보존합니다. 초기화는 한 번만 가능합니다.')
 const key=hex()
 writeNew(owner,key+'\n')
 writeNew(secrets,JSON.stringify({OWNER_KEY_HASH:digest(key),MAIL_KEY:hex(),PAYMENT_KEY:hex(),
  FIREBASE_PROJECT_ID:web.FIREBASE_PROJECT_ID,FIREBASE_WEB_KEY:web.FIREBASE_WEB_KEY}))
 console.log('로컬 운영자 키와 별도의 서버용 비밀값을 만들었습니다. 원격 변경은 없습니다.')
 process.exit(0)
}

const env={...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_LOG_PATH:folder+path.sep+'logs'+path.sep,
 VITE_SITE_URL:url.href}
const run=(file,args,input)=>{
 const r=spawnSync(process.execPath,[file,...args],{cwd:root,env,stdio:['pipe','inherit','inherit'],input})
 if(r.status!==0)fail('단계 실패. 출력된 오류를 확인하세요.')
}
const wrangler=(...args)=>run('node_modules/wrangler/bin/wrangler.js',args)
const values=JSON.parse(read('worker-secrets.json'))
if(!Object.keys(values).every(k=>['OWNER_KEY_HASH','MAIL_KEY','PAYMENT_KEY','FIREBASE_PROJECT_ID','FIREBASE_WEB_KEY'].includes(k))||
   !['OWNER_KEY_HASH','MAIL_KEY','PAYMENT_KEY'].every(k=>/^[a-f0-9]{64}$/.test(values[k])))fail('서버용 비밀값을 확인하세요.')
if(action==='rotate'){
 // Only change the login credential. Never rotate encryption or address keys here.
 const key=hex(),next=path.join(folder,'next-owner-key.txt')
 writeNew(next,key+'\n')
 run('node_modules/wrangler/bin/wrangler.js',['secret','put','OWNER_KEY_HASH','--name',worker],digest(key))
 fs.writeFileSync(secrets,JSON.stringify({...values,OWNER_KEY_HASH:digest(key)}),{mode:0o600})
 fs.renameSync(next,owner)
 console.log('운영자 키를 교체하고 기존 세션을 무효화했습니다.')
 process.exit(0)
}
if(digest(read('owner-key.txt'))!==values.OWNER_KEY_HASH)fail('운영자 키 불일치')
if(!process.env.npm_execpath)fail('npm run cloudflare:prepare 또는 npm run cloudflare:deploy 로 실행하세요.')
if(worker===production)checkSchema()
run(process.env.npm_execpath,['run','build'])
const practiceId=fs.existsSync(path.join(folder,'practice-db-id.txt'))?read('practice-db-id.txt'):undefined
const local={worker,url,name,id,practiceId,
 forbidden:[read('owner-key.txt'),values.OWNER_KEY_HASH,values.MAIL_KEY,values.PAYMENT_KEY,id,practiceId].filter(Boolean)}
const release=worker===production && action==='deploy' ? await prepareProduction({live:true,env,local}) : null
const config=release?.config ?? stageWorker(local)
const flags=['--config',config]
if(!release)wrangler('deploy',...flags,'--no-experimental-provision','--dry-run')
if(action==='deploy'){
 // Preserve remote secrets across routine deployments. The first deployment
 // of a new Worker is the only one that should seed its server-side keys.
 if(!initial){
  const list=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','secret','list',...flags,'--format','json'],{cwd:root,env,encoding:'utf8'})
  if(list.status!==0)fail('기존 Worker의 비밀 설정을 확인할 수 없습니다. 새 Worker의 첫 배포에만 --first를 사용하세요.')
  const names=JSON.parse(list.stdout).map(x=>x.name)
  if(!['OWNER_KEY_HASH','MAIL_KEY','PAYMENT_KEY'].every(key=>names.includes(key)))fail('기존 비밀 설정이 누락됐습니다. 배포를 중단합니다.')
 }
 wrangler('d1','migrations','apply','DB','--remote',...flags)
 if(release)await release.publish('Manual production release',checkSchema)
 else wrangler('deploy',...flags,'--no-experimental-provision',...(initial?['--secrets-file',secrets]:[]))
}

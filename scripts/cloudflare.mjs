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
const url=new URL(read('origin.txt'))
const worker=url.hostname.match(/^([a-z0-9-]+)\.[a-z0-9-]+\.workers\.dev$/)?.[1]
if(!worker||url.protocol!=='https:'||url.href!==url.origin+'/')fail('origin.txt의 workers.dev 주소를 확인하세요.')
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
run(process.env.npm_execpath,['run','build'])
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
  if([read('owner-key.txt'),values.OWNER_KEY_HASH,values.MAIL_KEY,values.PAYMENT_KEY].some(s=>buf.includes(s)))fail('배포 파일에 비밀값이 포함되어 있습니다.')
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
 assets:{directory:posix(path.relative(stage,client))},vars:{FREE_PROOFS:'1'},
 ratelimits:[{name:'OWNER_LOGIN_LIMIT',namespace_id:'83117',simple:{limit:8,period:60}}],
 d1_databases:[{binding:'DB',database_name:name,database_id:id,migrations_dir:posix(path.relative(stage,path.join(root,'drizzle')))}]
},null,2))
const flags=['--config',config]
wrangler('deploy',...flags,'--dry-run')
if(action==='deploy'){
 // Preserve remote secrets across routine deployments. The first deployment
 // of a new Worker is the only one that should seed its server-side keys.
 const initial=process.argv.includes('--first')
 if(!initial){
  const list=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','secret','list',...flags,'--format','json'],{cwd:root,env,encoding:'utf8'})
  if(list.status!==0)fail('기존 Worker의 비밀 설정을 확인할 수 없습니다. 새 Worker의 첫 배포에만 --first를 사용하세요.')
  const names=JSON.parse(list.stdout).map(x=>x.name)
  if(!['OWNER_KEY_HASH','MAIL_KEY','PAYMENT_KEY'].every(key=>names.includes(key)))fail('기존 비밀 설정이 누락됐습니다. 배포를 중단합니다.')
 }
 wrangler('d1','migrations','apply','DB','--remote',...flags)
 wrangler('deploy',...flags,...(initial?['--secrets-file',secrets]:[]))
}

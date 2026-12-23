import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {buildIdentity,checkSchema,publicUrl} from './guards.mjs'

const identity=buildIdentity()
mkdirSync('work',{recursive:true})
rmSync('work/tested.json',{force:true})
checkSchema()
// Run npm and the test Worker without inheriting deploy credentials.
const env={...process.env,VITE_SITE_URL:publicUrl.href,NEXT_TELEMETRY_DISABLED:'1',WRANGLER_SEND_METRICS:'false'}
for(const key of Object.keys(env)){
  if(/^(CLOUDFLARE_|CF_|WRANGLER_CI_|WORKERS_CI|GITHUB_)/.test(key)) delete env[key]
}
const run=(command,...args)=>execFileSync(command,args,{env,stdio:'inherit'})
run('node','--test','deploy/guards.test.mjs')
run('npm','ci','--include=dev','--include=optional')
run('npm','run','test:rehearsal')
writeFileSync('work/tested.json',JSON.stringify(identity),{flag:'wx'})

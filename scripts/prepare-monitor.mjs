// Stage the private monitor separately. No Worker secrets, routes or practice DB.
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {digest} from '../deploy/guards.mjs'
import assert from 'node:assert/strict'
const folder=process.env.SYU_PRIVATE_DIR||'../cloudflare-private'
const id=readFileSync(resolve(folder,'db-id.txt'),'utf8').trim()
assert.equal(digest(id),'35d1d33b9c292cd12b6ed2ffb630cefd896e519a3fcf1e373f127e2c8f136f4c','운영 DB 대상 불일치')
mkdirSync('work',{recursive:true})
writeFileSync('work/monitor.json',JSON.stringify({
 name:'samyook-donghaeng-monitor',main:'../worker/monitor.ts',
 compatibility_date:'2026-05-15',workers_dev:false,preview_urls:false,
 observability:{enabled:false},d1_databases:[{binding:'DB',database_name:'samyook-donghaeng-free',database_id:id}]
}))
console.log('비공개 감지 Worker 설정 준비 완료')

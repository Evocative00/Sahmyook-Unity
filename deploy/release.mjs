import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildIdentity,checkHead,checkSchema} from './guards.mjs'
import {prepareProduction} from '../scripts/deploy-version.mjs'

const live=process.argv[2]==='--publish'
assert(process.argv.length===3 && (live || process.argv[2]==='--check'),'--check 또는 --publish 필요')
const read=path=>JSON.parse(readFileSync(path,'utf8'))
checkSchema()
const identity=live ? buildIdentity() : null
if(live){
  assert.deepEqual(read('work/tested.json'),identity,'동일한 빌드의 테스트 통과 기록이 필요합니다.')
  checkHead(identity.sha)
}

const release=await prepareProduction({live})
if(live)await release.publish('main '+identity.sha,()=>checkHead(identity.sha))

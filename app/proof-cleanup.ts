import {env} from 'cloudflare:workers'
import {deleteProofs} from './proof-store'

const q=(sql:string,...args:unknown[])=>env.DB!.prepare(sql).bind(...args)
type Receipt={id:string;proof:string}
type Evidence={id:string;image:string}
type Folder='enrollment/'|'proof/'|'mission/'

// Never treat a generic bucket key or an unsupported file type as an upload.
const generated=/^(?:enrollment|proof|mission)\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpg|png)$/
function photoKey(key:string,prefix:Folder){
 return key.startsWith(prefix)&&generated.test(key)&&(prefix==='enrollment/'||key.endsWith('.jpg'))
}
function validPath(path:unknown,prefix:Folder){
 return typeof path==='string'&&(path.startsWith('d1/'+prefix)||photoKey(path,prefix))
}

// Keys are unique to a submission. A completed review cannot return to
// pending, and a rejected submission can be replaced only after cleanup.
export async function clearEvidence({id,image}:Evidence){
 if(!validPath(image,'enrollment/'))throw Error('Invalid evidence path')
 await deleteProofs([image],q("UPDATE enrollments SET image=NULL WHERE id=? AND image=? AND state<>'pending'",id,image))
}
export async function clearMission({id,image}:Evidence){
 if(!validPath(image,'mission/'))throw Error('Invalid mission image path')
 await deleteProofs([image],q("UPDATE ktx_missions SET image=NULL WHERE id=? AND image=? AND state IN ('approved','rejected')",id,image))
}
export async function clearReceipt({id,proof}:Receipt){
 const paths:unknown=JSON.parse(proof)
 if(!Array.isArray(paths)||paths.length>2||!paths.every(p=>validPath(p,'proof/')))throw Error('Invalid receipt list')
 await deleteProofs(paths,q("UPDATE requests SET proof=NULL WHERE id=? AND proof=? AND state<>'pending'",id,proof))
}

// The original reference is the durable retry queue. Limit R2 and D1 calls
// per invocation. One unavailable object must not starve other records.
export async function retryReviewed(){
 const [evidence,receipts,missions]=await env.DB!.batch([
  q("SELECT id,image FROM enrollments WHERE state<>'pending' AND image IS NOT NULL ORDER BY random() LIMIT 5"),
  q("SELECT id,proof FROM requests WHERE state<>'pending' AND proof IS NOT NULL ORDER BY random() LIMIT 5"),
  q("SELECT id,image FROM ktx_missions WHERE state IN ('approved','rejected') AND image IS NOT NULL ORDER BY random() LIMIT 5")
 ])
 for(const r of evidence.results)await clearEvidence(r as Evidence).catch(()=>{})
 for(const r of receipts.results)await clearReceipt(r as Receipt).catch(()=>{})
 for(const r of missions.results)await clearMission(r as Evidence).catch(()=>{})
 return !!await q(`SELECT 1 WHERE EXISTS(SELECT 1 FROM enrollments WHERE state<>'pending' AND image IS NOT NULL)
   OR EXISTS(SELECT 1 FROM ktx_missions WHERE state IN ('approved','rejected') AND image IS NOT NULL)
   OR EXISTS(SELECT 1 FROM requests WHERE state<>'pending' AND proof IS NOT NULL)`).first()
}

// Ignore unknown names, fresh uploads and every reference, including pending
// reviews. No age-only lifecycle rule on the bucket. A lost response, aborted
// request or failed upload compensation may otherwise leave a private copy.
async function sweep(bucket:R2Bucket,prefix:Folder,now:number){
 const marker='maintenance/'+prefix+'cursor'
 const cursor=await (await bucket.get(marker))?.text()
 let page:R2Objects
 try{page=await bucket.list({prefix,limit:200,cursor})}
 catch(e){
  // If a continuation token expired, restart this prefix on the next tick.
  if(cursor)await bucket.delete(marker)
  throw e
 }
 const candidates=page.objects.filter(o=>photoKey(o.key,prefix)&&o.uploaded.getTime()<=now-86_400_000).map(o=>o.key)
 if(candidates.length){
  const query=prefix==='proof/'?
   'SELECT f.value AS path FROM requests r,json_each(r.proof) f WHERE r.proof IS NOT NULL AND f.value IN (SELECT value FROM json_each(?))':
   prefix==='mission/'?'SELECT image AS path FROM ktx_missions WHERE image IN (SELECT value FROM json_each(?))':
   'SELECT image AS path FROM enrollments WHERE image IN (SELECT value FROM json_each(?))'
  const references=await q(query,JSON.stringify(candidates)).all<{path:string}>()
  if(!references.success)throw Error('Proof references unavailable')
  const live=new Set(references.results.map(r=>r.path))
  const unused=candidates.filter(path=>!live.has(path))
  if(unused.length)await bucket.delete(unused)
 }
 // Move past long-lived pending pages even when no files were removed.
 if(page.truncated)await bucket.put(marker,page.cursor)
 else if(cursor)await bucket.delete(marker)
}

export async function maintainProofs(now:number){
 if(!env.DB)return
 const retryPending=await retryReviewed()
 if(env.BUCKET){
  const bucket=env.BUCKET
  const results=await Promise.allSettled((['enrollment/','proof/','mission/'] as const).map(prefix=>sweep(bucket,prefix,now)))
  if(results.some(result=>result.status==='rejected'))throw Error('Private proof sweep incomplete')
 }
 if(retryPending)console.warn('Reviewed photos remain in the cleanup queue')
}

export async function proofStatus(receipts:{proof?:number;state:string}[],evidence:{state:string}[]){
 const total=await q(`SELECT count(*) n,COALESCE(sum(max(bytes,4096)),0) bytes,
  (SELECT count(*) FROM ktx_missions WHERE state='pending') reviewing,
  (SELECT count(*) FROM ktx_missions WHERE image IS NOT NULL AND state IN ('approved','rejected')) retrying
  FROM proof_chunks WHERE seq=0`).first<{n:number;bytes:number;reviewing:number;retrying:number}>()
 const records=[...receipts.filter(r=>r.proof),...evidence]
 const reviewPending=records.filter(r=>r.state==='pending').length
 return {r2:!!env.BUCKET,d1Bytes:total?.bytes??0,d1Limit:256*1024*1024,d1Count:total?.n??0,
  reviewPending:reviewPending+(total?.reviewing??0),retryPending:records.length-reviewPending+(total?.retrying??0)}
}

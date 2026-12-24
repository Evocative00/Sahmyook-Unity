import {env} from 'cloudflare:workers'

const prefix='d1/'
const chunkBytes=192*1024
export class ProofStorageError extends Error {}
const unavailable=()=>new ProofStorageError('증빙 저장소가 준비되지 않았습니다. 운영자에게 문의해 주세요.')
const temporary=(path:string)=>path.startsWith(prefix)

// R2 keys keep their existing format. A saved D1 key stays readable and
// removable when an operator switches new uploads to R2.
export class ProofUpload {
 readonly paths:string[]=[]
 private readonly pending:Uint8Array<ArrayBuffer>[]=[]
 constructor(private kind:'proof'|'enrollment',private id:string){}

 async add(bytes:Uint8Array<ArrayBuffer>,format:'jpg'|'png'='jpg'){
  let path=this.kind+'/'+crypto.randomUUID()+'.'+format
  if(env.BUCKET)await env.BUCKET.put(path,bytes)
  else{
   if(env.FREE_PROOFS!=='1'||!env.DB)throw unavailable()
   path=prefix+path
   this.pending.push(bytes)
  }
  this.paths.push(path)
  return path
 }

 async commit(form:D1PreparedStatement,afterWrite?:D1PreparedStatement){
  if(!this.pending.length&&!afterWrite)return form.run()
  // Keep the guarded counter immediately after its write, even on R2.
  // A duplicate or quota rollback must never count as a review request.
  const statements=afterWrite?[form,afterWrite]:[form]
  // A conditional form INSERT can succeed with zero changes. Only create
  // chunks for a row referencing these exact, freshly generated keys.
  const enrollment=this.kind==='enrollment'
  const guard=enrollment?'SELECT 1 FROM enrollments WHERE id=? AND image=?':
   'SELECT 1 FROM requests WHERE id=? AND proof=?'
  const reference=enrollment?this.paths[0]:JSON.stringify(this.paths)
  for(const [i,bytes] of this.pending.entries()){
   for(let offset=0;offset<bytes.length;offset+=chunkBytes){
    statements.push(env.DB!.prepare(
     'INSERT INTO proof_chunks(path,seq,bytes,content) SELECT ?,?,?,? WHERE EXISTS('+guard+')'
    ).bind(this.paths[i],offset/chunkBytes,offset===0?bytes.byteLength:0,
     bytes.slice(offset,offset+chunkBytes),this.id,reference))
   }
  }
  try{
   // The quota trigger can abort the entire batch, including both photos
   // and the form, even if a concurrent submission filled the last space.
   const [result]=await env.DB!.batch(statements)
   return result
  }catch(e){
   if(/proof_quota_reached|SQLITE_FULL|database or disk is full/i.test(String(e)))
    throw new ProofStorageError('증빙 저장 공간이 가득 차 접수되지 않았습니다. 운영자에게 검토를 요청한 뒤 다시 신청해 주세요.')
   throw e
  }
 }

 async cancel(){
  // D1 rolls back its own changes. R2 uploads precede the form write.
  if(env.BUCKET&&this.paths.length)await env.BUCKET.delete(this.paths)
 }
}

export async function readProof(path:string){
 if(!temporary(path)){
  if(!env.BUCKET)throw unavailable()
  return env.BUCKET.get(path)
 }
 const {results}=await env.DB!.prepare(
  'SELECT seq,bytes,content FROM proof_chunks WHERE path=? ORDER BY seq'
 ).bind(path).all<{seq:number;bytes:number;content:number[]|ArrayBuffer}>()
 if(!results.length||results[0].seq!==0)return null
 const body=new Uint8Array(results[0].bytes)
 let offset=0
 for(const [index,row] of results.entries()){
  if(row.seq!==index)return null
  const data=row.content instanceof ArrayBuffer?new Uint8Array(row.content):row.content
  if(offset+data.length>body.length)return null
  body.set(data,offset)
  offset+=data.length
 }
 return offset===body.length?{body}:null
}

export async function deleteProofs(paths:string[],clear?:D1PreparedStatement){
 const objects=paths.filter(path=>!temporary(path))
 if(objects.length){
  if(!env.BUCKET)throw unavailable()
  await env.BUCKET.delete(objects)
 }
 const statements=paths.filter(temporary).map(path=>env.DB!.prepare('DELETE FROM proof_chunks WHERE path=?').bind(path))
 if(clear)statements.push(clear)
 if(statements.length===1)await statements[0].run()
 else if(statements.length)await env.DB!.batch(statements)
}

// Both the public status check and the signed webhook have small, bounded bodies.
export async function rawMailBody(request:Request,limit:number){
 if(!request.body||Number(request.headers.get('content-length'))>limit)return null
 const reader=request.body.getReader(),bytes=new Uint8Array(limit)
 let size=0
 for(;;){
  const {value,done}=await reader.read()
  if(done)return bytes.subarray(0,size)
  if(size+value.byteLength>limit){await reader.cancel();return null}
  bytes.set(value,size)
  size+=value.byteLength
 }
}

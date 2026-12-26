import {Buffer} from 'node:buffer'

const prefix='data:image/jpeg;base64,'
type Decode=(source:string,options:{lastChunkHandling:'strict'})=>Uint8Array<ArrayBuffer>
const native=(Uint8Array as Uint8ArrayConstructor & {fromBase64?:Decode}).fromBase64

// The browser submits canonical, padded Base64 from canvas.toDataURL().
// Keep the original JPEG bytes for duplicate checks and private storage.
export function decodeProofJpeg(photo:unknown):Uint8Array<ArrayBuffer>|'size'|'format'{
 if(typeof photo!=='string'||!photo.startsWith(prefix)||photo.length>=2_200_000)return 'size'
 const input=photo.slice(prefix.length)
 if(input.length<8||input.length%4!==0)return 'format'
 let bytes:Uint8Array<ArrayBuffer>
 if(native){
  try{bytes=native(input,{lastChunkHandling:'strict'})}
  catch{return 'format'}
  // Native decoding ignores whitespace even in strict mode.
  const padding=input.endsWith('==')?2:input.endsWith('=')?1:0
  if(bytes.length!==input.length/4*3-padding)return 'format'
 }else{
  // Older runtimes have a permissive Buffer decoder. Reject any changes
  // to the alphabet, padding or trailing bits when the bytes round-trip.
  const decoded=Buffer.from(input,'base64')
  if(decoded.toString('base64')!==input)return 'format'
  bytes=decoded
 }
 if(bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)return 'format'
 return bytes
}

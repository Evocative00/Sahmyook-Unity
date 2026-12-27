// An in-app picker may return a temporary file. Read it while the input still
// owns it, before handing it to a decoder or starting any other async work.
const readError='선택한 사진을 읽을 수 없어요. 먼저 기기에 저장해 주세요.'
const decodeError='사진을 열지 못했어요. 학적기본 화면을 새로 캡처해 주세요.'
const timeoutMs=6000

function bounded<T>(work:Promise<T>,late?:(value:T)=>void):Promise<T>{
 return new Promise((resolve,reject)=>{
  let expired=false
  const timer=setTimeout(()=>{expired=true;reject(Error(readError))},timeoutMs)
  work.then(value=>{
   clearTimeout(timer)
   if(expired)late?.(value)
   else resolve(value)
  },error=>{clearTimeout(timer);reject(error)})
 })
}

function readBlob(blob:Blob,mode:'bytes'|'url'){
 return new Promise<ArrayBuffer|string>((resolve,reject)=>{
  const reader=new FileReader()
  const timer=setTimeout(()=>{reject(Error(readError));reader.abort()},timeoutMs)
  reader.onloadend=()=>{
   clearTimeout(timer)
   if(reader.result===null||reader.error)reject(Error(readError))
   else resolve(reader.result)
  }
  try{
   if(mode==='bytes')reader.readAsArrayBuffer(blob)
   else reader.readAsDataURL(blob)
  }catch(error){clearTimeout(timer);reject(error)}
 })
}

// A document picker can omit the MIME type. Only recognize the same three
// raster formats, using the bytes rather than a filename or a guessed type.
function rasterType(bytes:ArrayBuffer){
 const b=new Uint8Array(bytes,0,Math.min(bytes.byteLength,12))
 if(b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg'
 const head=String.fromCharCode(...b)
 if(head.startsWith('\x89PNG\r\n\x1a\n'))return 'image/png'
 if(head.startsWith('RIFF')&&head.slice(8)==='WEBP')return 'image/webp'
 return ''
}

async function snapshot(file:Blob,maxMB:number){
 const limit=maxMB*1024*1024
 const formatError=maxMB+'MB 이하의 PNG, JPG 또는 WebP 사진을 선택해 주세요.'
 if(file.size>limit)throw Error(formatError)
 if(!file.size)throw Error(readError)
 let bytes:ArrayBuffer|string
 try{
  bytes=await bounded(file.arrayBuffer())
  if(bytes.byteLength!==file.size)throw Error(readError)
 }
 catch{
  try{bytes=await readBlob(file,'bytes')}
  catch{throw Error(readError)}
 }
 if(typeof bytes==='string'||!bytes.byteLength||bytes.byteLength!==file.size)throw Error(readError)
 const type=rasterType(bytes)
 if(!type)throw Error(formatError)
 return new Blob([bytes],{type})
}

// onload works even when Image.decode is absent or rejects in a WebView.
function loadImage(src:string){
 return new Promise<HTMLImageElement>((resolve,reject)=>{
  const image=new Image()
  const timer=setTimeout(()=>finish(false),timeoutMs)
  function finish(ok:boolean){
   clearTimeout(timer)
   image.onload=image.onerror=null
   if(ok&&image.naturalWidth&&image.naturalHeight)resolve(image)
   else{image.removeAttribute('src');reject(Error(decodeError))}
  }
  image.onload=()=>finish(true)
  image.onerror=()=>finish(false)
  try{image.src=src}catch{finish(false)}
 })
}

type LocalImage={source:ImageBitmap|HTMLImageElement;width:number;height:number;close:()=>void}
export async function openLocalImage(file:Blob,maxMB:number):Promise<LocalImage>{
 const blob=await snapshot(file,maxMB)
 if(typeof createImageBitmap==='function'){
  try{
   const bitmap=await bounded(createImageBitmap(blob),late=>late.close())
   return {source:bitmap,width:bitmap.width,height:bitmap.height,close:()=>bitmap.close()}
  }catch{ /* Some WebViews expose the API but cannot decode this Blob. */ }
 }
 let image:HTMLImageElement
 try{
  const url=URL.createObjectURL(blob)
  try{image=await loadImage(url)}finally{URL.revokeObjectURL(url)}
 }catch{
  // Only pay the memory cost of base64 when blob: URLs also fail.
  try{
   const url=await readBlob(blob,'url')
   if(typeof url!=='string')throw Error(decodeError)
   image=await loadImage(url)
  }catch{throw Error(decodeError)}
 }
 return {source:image,width:image.naturalWidth,height:image.naturalHeight,close:()=>image.removeAttribute('src')}
}

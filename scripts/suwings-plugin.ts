import type {Plugin} from 'vite'
import {Buffer} from 'node:buffer'
import {endianness} from 'node:os'
import {buildModel} from '../app/suwings-templates.ts'

// Run the very same feature extraction as the browser at build time. Store
// exact little-endian Float32 bytes. Each view shares one backing store, so
// the first server reading needs a single native decode and no normalization.
// Keep the large literal outside the function to avoid a second V8 parse.
// Only the dynamic import in review-server loads this Worker module.
export function workerTemplates(){
 if(endianness()!=='LE')throw Error('Suwings model requires a little-endian build host')
 const model=buildModel()
 const chunks:Buffer[]=[]
 function append(item:unknown){
  if(item instanceof Float32Array)chunks.push(Buffer.from(item.buffer,item.byteOffset,item.byteLength))
  else if(item&&typeof item==='object')Object.values(item).forEach(append)
  else throw Error('Unexpected Suwings template shape')
 }
 append(model)
 const encoded=Buffer.concat(chunks).toString('base64')
 return `import {Buffer} from 'node:buffer'
const bytes=Buffer.from('${encoded}','base64')
export function buildModel(){
 let offset=bytes.byteOffset
 function vector(n){
  const v=new Float32Array(bytes.buffer,offset,n)
  offset+=4*n
  return v
 }
 const glyph=n=>({raw:vector(n),smooth:vector(n)})
 const font=()=>Array.from({length:10},()=>vector(216))
 const templates=Array.from({length:${model.templates.length}},()=>({
  id:glyph(336),status:glyph(672),yes:[glyph(448),glyph(224),glyph(224)]
 }))
 const otherStatus=Array.from({length:${model.otherStatus.length}},()=>glyph(448))
 const fonts=Array.from({length:${model.fonts.length}},font)
 const oldStyle=Array.from({length:${model.oldStyle.length}},font)
 if(offset!==bytes.byteOffset+bytes.byteLength)throw Error('Unexpected Suwings data size')
 return {templates,otherStatus,fonts,oldStyle}
}`
}

// Only the RSC Worker handles the verification API. Keep the small raw
// model in browser builds and avoid adding another copy to the SSR bundle.
export function suwingsTemplates():Plugin{
 return {
  name:'suwings-worker-templates',apply:'build',enforce:'pre',
  load(id){
   if(this.environment.name==='rsc'&&id.replaceAll('\\','/').endsWith('/app/suwings-templates.ts'))
    return workerTemplates()
  }
 }
}

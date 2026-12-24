import {extractSuwings} from './suwings-layout.ts'
import {inspectSuwings} from './suwings-ocr.ts'
import {hasReviewCells} from './suwings-manual.ts'

export class CaptureIssue extends Error{
 readonly kind:'file'|'layout'|'recognition'|'ineligible'
 constructor(kind:CaptureIssue['kind'],message:string){super(message);this.kind=kind}
}

function encode(p:Uint8Array){
 let s=''
 for(let i=0;i<p.length;i+=8192)s+=String.fromCharCode(...p.subarray(i,i+8192))
 return btoa(s)
}

// Both paths preview exactly the bytes that may be submitted. The original
// file and all unrelated fields stay in the browser.
function card(pixels:Uint8Array,selected:boolean){
 if(selected&&!hasReviewCells(pixels))throw new CaptureIssue('layout','학번과 학적상태의 항목명과 값이 모두 보이도록 다시 선택해 주세요.')
 const {state,number,reason}=inspectSuwings(pixels)
 if(state==='invalid'&&!selected)throw new CaptureIssue('recognition','학번이나 학적상태를 구분하기 어려워요. 표를 다시 캡처하거나 직접 범위를 지정해 주세요.')
 if(state==='ineligible')throw new CaptureIssue('ineligible','학적상태가 ‘재학’인 경우에만 지원받을 수 있어요. 잘못 읽었다면 화면을 확대해 다시 캡처해 주세요.')
 const canvas=document.createElement('canvas')
 canvas.width=320;canvas.height=224
 const ctx=canvas.getContext('2d')
 if(!ctx)throw Error('미리보기를 만들 수 없어요. 다른 브라우저에서 시도해 주세요.')
 const preview=ctx.createImageData(320,224)
 for(let i=0;i<pixels.length;i++){
  preview.data.fill(pixels[i],4*i,4*i+3)
  preview.data[4*i+3]=255
 }
 ctx.putImageData(preview,0,0)
 return {suwings:encode(pixels),preview:canvas.toDataURL('image/png'),number,
  state:selected?'review':state,reason,selected}
}
export const prepareManual=(pixels:Uint8Array)=>card(pixels,true)

export async function prepareSuwings(file:File,offerSelection:(canvas:HTMLCanvasElement)=>void){
 if(!['image/png','image/jpeg','image/webp'].includes(file.type)||!file.size||file.size>16*1024*1024)
  throw Error('16MB 이하의 PNG, JPG 또는 WebP 캡처를 선택해 주세요.')
 const source=new Image(),url=URL.createObjectURL(file)
 const canvas=document.createElement('canvas')
 let retained=false
 try{
  source.src=url
  try{await source.decode()}catch{throw Error('사진을 열지 못했어요. 수윙스 학적정보조회를 다시 캡처해 주세요.')}
  const {naturalWidth:w,naturalHeight:h}=source
  if(w<200||h<125||w*h>24000000)throw Error('이미지가 너무 작거나 커요. 학적기본 탭만 보이도록 다시 캡처해 주세요.')
  const width=Math.min(w,4096),height=Math.round(h*width/w)
  canvas.width=width;canvas.height=height
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)throw Error('기기에서 사진을 읽지 못했어요. 다른 브라우저에서 시도해 주세요.')
  ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height)
  ctx.drawImage(source,0,0,width,height)
  const data=ctx.getImageData(0,0,width,height).data
  let pixels:Uint8Array
  try{pixels=extractSuwings(data,width,height)}
  catch{throw new CaptureIssue('layout','학적기본 표를 찾지 못했어요. 원본을 다시 선택하거나 직접 범위를 지정해 주세요.')}
  return card(pixels,false)
 }catch(error){
  // Reuse the validated local pixels only for a recoverable recognition error.
  // Never offer manual selection for an ineligible status or unreadable file.
  if(error instanceof CaptureIssue&&(error.kind==='layout'||error.kind==='recognition')){
   offerSelection(canvas)
   retained=true
  }
  throw error
 }finally{
  URL.revokeObjectURL(url)
  if(!retained)canvas.width=canvas.height=0
 }
}

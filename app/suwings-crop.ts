import {extractSuwings} from './suwings-layout'
import {inspectSuwings} from './suwings-ocr'

function encode(p:Uint8Array){
 let s=''
 for(let i=0;i<p.length;i+=8192)s+=String.fromCharCode(...p.subarray(i,i+8192))
 return btoa(s)
}

export async function prepareSuwings(file:File){
 if(!['image/png','image/jpeg','image/webp'].includes(file.type)||!file.size||file.size>16*1024*1024)
  throw Error('16MB 이하의 PNG, JPG 또는 WebP 캡처를 선택해 주세요.')
 const source=new Image(),url=URL.createObjectURL(file)
 const canvas=document.createElement('canvas')
 try{
  source.src=url
  try{await source.decode()}catch{throw Error('사진을 열지 못했어요. 수윙스 학적정보조회를 다시 캡처해 주세요.')}
  const {naturalWidth:w,naturalHeight:h}=source
  if(w<360||h<250||w*h>24000000)throw Error('수윙스의 학번과 학적상태가 선명하게 보이도록 캡처해 주세요.')
  const width=Math.min(w,4096),height=Math.round(h*width/w)
  canvas.width=width;canvas.height=height
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)throw Error('기기에서 사진을 읽지 못했어요. 다른 브라우저에서 시도해 주세요.')
  ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height)
  ctx.drawImage(source,0,0,width,height)
  const pixels=extractSuwings(ctx.getImageData(0,0,width,height).data,width,height)
  const {state,number,reason}=inspectSuwings(pixels)
  if(state==='invalid')throw Error('수윙스 학적기본 표를 찾지 못했어요. 학번과 학적상태 두 줄이 모두 보이게 다시 캡처하세요.')
  if(state==='ineligible')throw Error('학적상태가 ‘재학’인 경우에만 지원받을 수 있어요. 잘못 읽었다면 화면을 확대해 다시 캡처해 주세요.')
  // The preview is generated from the exact grayscale bytes sent for review.
  canvas.width=320;canvas.height=224
  const preview=ctx.createImageData(320,224)
  for(let i=0;i<pixels.length;i++){
   preview.data.fill(pixels[i],4*i,4*i+3)
   preview.data[4*i+3]=255
  }
  ctx.putImageData(preview,0,0)
  return {suwings:encode(pixels),preview:canvas.toDataURL('image/png'),number,state,reason}
 }finally{
  URL.revokeObjectURL(url);canvas.width=canvas.height=0
 }
}

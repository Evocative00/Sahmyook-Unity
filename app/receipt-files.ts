import type {BusDraft} from './bus-claim'
import type {Direction} from './kakao-rules'
import type {KtxReceipt} from './ktx'
import {parseFare} from './application-flow.ts'

/** Limits already applied by the form and the server. Change them together with `photo()` and the apply handler. */
export const receiptTypes=['image/jpeg','image/png','image/webp']
export const receiptTypeNames='JPG·PNG·WEBP'
export const maxPhotoMB=14
export const receiptLimit=(group:boolean)=>group?1:2

export function fileSize(bytes:number){
 if(bytes<1024*1024)return Math.max(1,Math.round(bytes/1024)).toLocaleString('ko-KR')+'KB'
 return (bytes/1024/1024).toFixed(1).replace(/\.0$/,'')+'MB'
}

export type KtxDraft={direction:Direction;station:KtxReceipt['station']|'';date:string;time:string;fare?:string}
/** `src` is what gets submitted. The name and size describe the file the student picked and stay on this screen. */
export type ReceiptPic={src:string;name:string;size:number;taxi?:{file:File;direction:Direction};ktx?:KtxDraft;bus?:BusDraft;busFile?:File;parking?:boolean}
export const newKtxDraft=(direction:Direction):KtxDraft=>({direction,station:'',date:'',time:''})

// The ordinary receipt can cover either leg. Ask for a separate rail fare only
// if this leg may include a second mode of transport.
export const splitKtxFare=(photos:ReceiptPic[],direction:Direction)=>
 photos.some(pic=>!pic.ktx&&(!pic.taxi||pic.taxi.direction===direction))

export function ktxFare(photos:ReceiptPic[],direction:Direction,total:number){
 const ticket=photos.find(p=>p.ktx?.direction===direction)?.ktx
 if(!ticket)return 0
 // Removing a taxi photo must not silently reclassify the combined fare as rail.
 if(ticket.fare!==undefined)return parseFare(ticket.fare)??0
 return splitKtxFare(photos,direction)?0:total
}

/** Commit only successful conversions. A failed replacement leaves the previous photo and scan intact. */
export async function readReceipts(photos:ReceiptPic[],files:File[],at:number,convert:(file:File)=>Promise<string>,selection?:Direction|{ktx:Direction}){
 const next=[...photos],problems:string[]=[]
 for(const file of files){
  const problem=(text:string)=>problems.push(files.length>1?file.name+' · '+text:text)
  try{
   const src=await convert(file)
   if(next.some((p,i)=>i!==at&&p.src===src)){
    problem('같은 영수증 사진은 한 번만 첨부해 주세요.')
    continue
   }
   if(at>=0&&next[at]?.src===src)continue
   const direction=at>=0?photos[at]?.taxi?.direction:typeof selection==='string'?selection:undefined
   const rail=at>=0?photos[at]?.ktx?.direction:typeof selection==='object'?selection.ktx:undefined
   const pic:ReceiptPic={src,name:file.name,size:file.size}
   if(direction)pic.taxi={file,direction}
   if(rail)pic.ktx=newKtxDraft(rail)
   if(at<0)next.push(pic)
   else next[at]=pic
  }catch(err){
   problem(err instanceof Error?err.message:'사진을 열 수 없어요. 다시 선택해 주세요.')
  }
 }
 return {next:next.some((pic,i)=>pic!==photos[i])?next:photos,problems}
}

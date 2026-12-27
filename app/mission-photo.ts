import {decodeProofJpeg} from './proof-jpeg.ts'

// Accept a bounded single-scan JPEG. Strip APP and comment segments, including
// EXIF, before computing the duplicate key or writing to a proof store.
export function missionPhoto(photo:unknown){
 if(typeof photo!=='string'||photo.length>=1_300_000)return null
 const src=decodeProofJpeg(photo)
 if(typeof src==='string')return null
 const bytes=new Uint8Array(src.length)
 let pos=2,out=2,frame=false,segments=0
 bytes.set(src.subarray(0,2))
 while(pos+4<src.length&&++segments<=100){
  const marker=src[pos+1],size=src[pos+2]*256+src[pos+3],end=pos+size+2
  if(src[pos]!==255||size<2||end>src.length-2)return null
  if(marker===0xfe||marker>=0xe0&&marker<=0xef){pos=end;continue}
  if(marker===0xc0){
   if(frame||size<11||src[pos+4]!==8)return null
   const height=src[pos+5]*256+src[pos+6],width=src[pos+7]*256+src[pos+8]
   if(Math.min(width,height)<160||Math.max(width,height)>1280)return null
   frame=true
  }else if(marker===0xda){
   if(!frame||size<8||end>=src.length-2)return null
   // Single entropy-coded stream with escaped bytes and optional restart markers.
   for(let i=src.indexOf(255,end);i>=0&&i<src.length-2;i=src.indexOf(255,i+2)){
    const next=src[i+1]
    if(next!==0&&(next<0xd0||next>0xd7))return null
   }
   bytes.set(src.subarray(pos),out)
   return bytes.subarray(0,out+src.length-pos)
  }else if(marker!==0xdb&&marker!==0xc4&&marker!==0xdd)return null
  bytes.set(src.subarray(pos,end),out)
  out+=end-pos
  pos=end
 }
 return null
}

type Print={id:string;hash:string;state:string;submitted:number;rev:number;gesture:number}

// The browser dHash can flag a possible match for review. Only the server's
// byte digest is authoritative for the exact duplicate check.
function bits(x:number){
 x=x-((x>>>1)&0x55555555)
 x=(x&0x33333333)+((x>>>2)&0x33333333)
 return (((x+(x>>>4))&0x0f0f0f0f)*0x01010101)>>>24
}
export function reviewQueue(rows:Print[],only?:string){
 const parts=rows.map(({hash})=>[parseInt(hash.slice(0,8),16),parseInt(hash.slice(8),16)])
 return rows.flatMap(({id,rev,gesture,submitted,state},i)=>{
  if(state!=='pending'||(only&&id!==only))return []
  let similar=0
  const [hi,lo]=parts[i]
  for(let j=0;j<parts.length;j++){
   if(i===j)continue
   const diff=bits(hi^parts[j][0])
   if(diff<=5&&diff+bits(lo^parts[j][1])<=5)similar++
  }
  return [{id,rev,gesture,submitted,similar}]
 })
}

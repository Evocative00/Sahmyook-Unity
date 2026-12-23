import {Buffer} from 'node:buffer'
import {crc32,deflateSync} from 'node:zlib'

const width=320,height=224
const length=width*height

// Accept exactly the grayscale review card. A JPEG, metadata, or extra
// bytes cannot be bundled alongside the pixels checked by server OCR.
export function decodeSuwings(value:unknown){
 if(typeof value!=='string'||value.length!==Math.ceil(length/3)*4)return null
 const pixels=Buffer.from(value,'base64')
 return pixels.length===length&&pixels.toString('base64')===value?pixels:null
}

function chunk(type:string,data:Uint8Array){
 const part=Buffer.alloc(data.length+12)
 part.writeUInt32BE(data.length,0)
 part.write(type,4,4,'ascii')
 part.set(data,8)
 part.writeUInt32BE(crc32(part.subarray(4,-4)),part.length-4)
 return part
}

// Only unclear submissions reach this step. Encode a single grayscale PNG
// from the very same pixels, without EXIF, ancillary chunks, or external I/O.
export function suwingsPng(pixels:Uint8Array){
 const header=Buffer.alloc(13)
 header.writeUInt32BE(width,0)
 header.writeUInt32BE(height,4)
 header[8]=8
 const rows=Buffer.alloc((width+1)*height)
 for(let y=0;y<height;y++){
  // The leading byte of every scanline is the zero (None) filter.
  rows.set(pixels.subarray(y*width,(y+1)*width),y*(width+1)+1)
 }
 return Buffer.concat([
  Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),
  chunk('IDAT',deflateSync(rows,{level:1})),chunk('IEND',Buffer.alloc(0))
 ])
}

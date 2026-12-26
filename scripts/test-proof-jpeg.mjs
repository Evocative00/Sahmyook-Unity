import assert from 'node:assert/strict'
import test from 'node:test'
import {decodeProofJpeg} from '../app/proof-jpeg.ts'

const prefix='data:image/jpeg;base64,'
const photo=bytes=>prefix+bytes.toString('base64')
function jpeg(size){
 const bytes=Buffer.alloc(size,0x80)
 bytes.writeUInt16BE(0xffd8)
 bytes.writeUInt16BE(0xffd9,size-2)
 return bytes
}

test('동문 증빙과 영수증은 패딩 종류와 사진 크기에 관계없이 원본 바이트를 유지한다',()=>{
 for(const length of [4,5,6,65536,262144,1048576,1649982]){
  const input=jpeg(length)
  const decoded=decodeProofJpeg(photo(input))
  assert(decoded instanceof Uint8Array)
  assert(input.equals(decoded))
 }
})

test('업로드 크기 제한과 JPEG 형식 검사를 유지한다',()=>{
 assert.equal(photo(jpeg(1649983)).length,2200003)
 for(const input of [null,42,{},'','data:image/png;base64,/9j/2Q==',photo(jpeg(1649983))])
  assert.equal(decodeProofJpeg(input),'size')
 for(const input of [prefix,photo(Buffer.from([255,216])),photo(Buffer.from([0,216,255,217])),
   photo(Buffer.from([255,216,255,0])),photo(Buffer.from([255,216,255,217,0]))])
  assert.equal(decodeProofJpeg(input),'format')
})

test('너그러운 디코더에서 같은 사진으로 보이는 잘못된 Base64도 거부한다',()=>{
 for(const bad of ['/9j/2Q','/9j/2Q=','/9j/2R==','/9j/2Q======','_9j_2Q==','/9j/    2Q==','/9j/2Q==!!!!']){
  assert(Buffer.from(bad,'base64').equals(jpeg(4)))
  assert.equal(decodeProofJpeg(prefix+bad),'format')
 }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {extractSuwings} from '../app/suwings-layout.ts'
import {inspectSuwings} from '../app/suwings-ocr.ts'
import fixtures from './suwings-fixture.cjs'

const {fixture}=fixtures
const number='2023987654'

// A synthetic grid, including an independently changeable neighboring
// 학적변동상태 and distractors in all other fields. Never use real records.
function screen({left=36,top=118,width=520,mode='clear',privateShade=38}={}){
 const w=left+width*3+20,h=top+width+60
 const d=new Uint8ClampedArray(w*h*4).fill(255)
 const block=(x,y,dx,dy,c)=>{for(let j=y;j<y+dy;j++)for(let i=x;i<x+dx;i++)d.set(c,4*(j*w+i))}
 const pitch=Math.round(width/7.94)
 const shade=[privateShade,privateShade,privateShade],blue=[204,222,238]
 block(left,top-4,width*3,3,[38,96,148])
 const plate=fixture(number,mode)
 const changes=fixture(number,mode==='inactive'?'clear':'inactive')
 function write(target,x,y,ww,hh,start,height,label){
  for(let j=0;j<hh;j++)for(let i=0;i<ww;i++){
   const v=target[(start+Math.floor((j+.5)*height/hh))*320+Math.floor((i+.5)*320/ww)]
   if(v<246){
    const tone=label?65+v/1.88:15+v/1.12
    block(x+i,y+j,1,1,[tone,tone,tone])
   }
  }
 }
 for(let k=0;k<7;k++){
  const y=top+k*pitch
  for(const x of [left,left+width*1.5])block(x,y,width,pitch-3,blue)
  if(k!==0&&k!==6){block(left+width+5,y+6,width*.37,pitch-16,shade);continue}
  const cy=y+(pitch-3)/2
  write(plate,left-Math.round(.155*width),Math.round(cy-20),Math.round(.76*width),40,k===0?3:115,42,true)
  write(plate,left+width,Math.round(cy-24),width/2,48,k===0?52:164,56,false)
  write(changes,left+width*2.5,Math.round(cy-24),width/2,48,k===0?52:164,56,false)
 }
 return {w,h,d}
}
const extract=({d,w,h})=>extractSuwings(d,w,h)
test('개인정보가 있는 다른 행과 학적변동상태는 수집하지 않는다',()=>{
 const a=extract(screen()),b=extract(screen({privateShade:91}))
 assert.deepEqual(a,b)
 const result=inspectSuwings(a)
 assert.equal(result.state,'approved')
 assert.equal(result.number,number)
 // At this scale the status has lost stroke detail. The number alone never suffices.
 assert.equal(inspectSuwings(extract(screen({width:480}))).state,'review')
})
test('압축으로 푸르게 번진 회색 구분선을 행 사이에서 구별한다',()=>{
 const s=screen()
 // A faded horizontal rule plus a separator close to the label background.
 for(let y=114;y<117;y++)for(let x=36;x<1596;x++)s.d.set([68,90,114],4*(y*s.w+x))
 for(let y=118+62;y<118+65;y++)for(let x=36;x<556;x++)s.d.set([213,224,235],4*(y*s.w+x))
 assert.deepEqual(inspectSuwings(extract(s)),{state:'approved',number})
})
test('학적상태가 휴학이면 옆의 학적변동상태가 재학이어도 거절한다',()=>{
 const p=extract(screen({mode:'inactive',top:205,left:0}))
 assert.equal(inspectSuwings(p).state,'ineligible')
})
test('학적기본 표가 없거나 잘린 사진은 전송하지 않는다',()=>{
 const {d,w,h}=screen()
 assert.throws(()=>extractSuwings(new Uint8ClampedArray(d.length),w,h),/수윙스/)
 assert.throws(()=>extractSuwings(d.subarray(0,w*270*4),w,270),/수윙스/)
})
test('판독 불확실 건만 검토로 보내고 학적상태의 재학 두 글자를 모두 확인한다',()=>{
 assert.equal(inspectSuwings(fixture(number,'unclear')).state,'review')
 assert.equal(inspectSuwings(fixture(number,'portal')).state,'invalid')
 assert.equal(inspectSuwings(Buffer.alloc(320*224,0)).state,'invalid')
 for(let i=0;i<24;i++)assert.equal(inspectSuwings(fixture(number,'inactive',i)).state,'ineligible')
 const partial=fixture(number)
 for(let row=48;row<112;row++)partial.fill(255,row*320,row*320+76)
 assert.deepEqual(inspectSuwings(partial),{state:'review',number:''})
 const extended=fixture(number)
 for(let row=181;row<202;row++)extended.fill(0,row*320+84,row*320+104)
 assert.equal(inspectSuwings(extended).state,'ineligible')
 for(const value of ['2024012345','2022678901','2023555555']){
  assert.deepEqual(inspectSuwings(fixture(value)),{state:'approved',number:value})
 }
})

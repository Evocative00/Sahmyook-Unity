import test from 'node:test'
import assert from 'node:assert/strict'
import {extractSuwings} from '../app/suwings-layout.ts'
import {inspectSuwings} from '../app/suwings-ocr.ts'
import {prepareManual,prepareSuwings} from '../app/suwings-crop.ts'
import {reviewFields,reviewPixels,hasReviewCells} from '../app/suwings-manual.ts'
import {openLocalImage} from '../app/local-image.ts'
import {marksExtra,digitsExtra,inactiveExtra} from '../app/suwings-prototypes.js'
import {buildModel} from '../app/suwings-templates.ts'
import {suwingsTemplates} from './suwings-plugin.ts'
import fixtures from './suwings-fixture.cjs'

const {fixture}=fixtures
const number='2023987654'

function manualCard(mode,darkFields){
 const card=fixture(number,mode)
 const rgba=new Uint8ClampedArray(320*224*4).fill(255)
 for(const [k,{x,y,w,h,label}] of reviewFields.entries()){
  for(let j=y;j<y+h;j++)for(let i=j*320+x;i<j*320+x+w;i++){
   const v=card[i]
   const tone=darkFields.includes(k)?255-v*.8:label?65+v/1.88:15+v/1.12
   rgba.fill(tone,i*4,i*4+3)
  }
 }
 return rgba
}

test('직접 고른 네 영역의 배경을 독립적으로 보정하고 휴학 판정은 유지한다',()=>{
 for(const dark of [[],[0,1,2,3],[1,3],[0,2]]){
  const {pixels,darkMode}=reviewPixels(manualCard('clear',dark))
  assert.equal(darkMode,dark.length>0)
  assert(hasReviewCells(pixels))
  assert.deepEqual(inspectSuwings(pixels),{state:'approved',number})
  const inactive=reviewPixels(manualCard('inactive',dark))
  assert.throws(()=>prepareManual(inactive.pixels),{kind:'ineligible'})
 }
})

test('직접 선택한 어두운 표에서 한 칸이라도 비면 검토 요청을 막는다',()=>{
 for(const {x,y,w,h} of reviewFields){
  const rgba=manualCard('clear',[0,1,2,3])
  for(let j=y;j<y+h;j++)rgba.fill(28,4*(j*320+x),4*(j*320+x+w))
  const {pixels}=reviewPixels(rgba)
  assert.equal(hasReviewCells(pixels),false)
  assert.throws(()=>prepareManual(pixels),{kind:'layout'})
 }
})

test('서버 전용 빌드는 브라우저와 모든 판독 벡터가 같고 추가 디코딩 없이 한 버퍼를 공유한다',async t=>{
 const plugin=suwingsTemplates()
 const load=(name,id)=>plugin.load.call({environment:{name}},id)
 const file='/src/app/suwings-templates.ts'
 for(const env of ['client','ssr'])assert.equal(load(env,file),undefined)
 assert.equal(load('rsc','/src/app/suwings-ocr.ts'),undefined)
 const expected=buildModel()
 const source=load('rsc',file)
 const server=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
 const decode=t.mock.method(globalThis,'atob')
 const packed=server.buildModel()
 assert.equal(decode.mock.callCount(),0)
 assert.deepEqual(packed,expected)
 const buffer=packed.templates[0].id.raw.buffer
 assert.equal(packed.oldStyle.at(-1).at(-1).buffer,buffer)
})

test('수윙스 템플릿은 첫 판독에서만 디코딩하고 이후에는 재사용한다',async t=>{
 const decode=t.mock.method(globalThis,'atob')
 // A distinct module URL simulates the first import in a fresh Worker.
 const {inspectSuwings:inspect}=await import('../app/suwings-ocr.ts?cold')
 assert.equal(inspect(new Uint8Array(320*224)).state,'invalid')
 assert.equal(decode.mock.callCount(),0)
 assert.deepEqual(inspect(fixture(number)),{state:'approved',number})
 const first=decode.mock.callCount()
 assert.ok(first>0)
 assert.equal(inspect(fixture(number,'inactive')).state,'ineligible')
 assert.deepEqual(inspect(fixture(number,'unclear')),{state:'review',number,reason:'status'})
 assert.equal(decode.mock.callCount(),first)
})

// A synthetic grid, including an independently changeable neighboring
// 학적변동상태 and distractors in all other fields. Never use real records.
function screen({left=36,top=118,width=520,mode='clear',privateShade=38,
 pitch=Math.round(width/7.94),blue=[204,222,238]}={}){
 const w=left+width*3+20,h=top+width+60
 const d=new Uint8ClampedArray(w*h*4).fill(255)
 const block=(x,y,dx,dy,c)=>{for(let j=y;j<y+dy;j++)for(let i=x;i<x+dx;i++)d.set(c,4*(j*w+i))}
 const shade=[privateShade,privateShade,privateShade]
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
const png=Uint8Array.of(137,80,78,71,13,10,26,10)

function browserStubs(t,values){
 const previous=Object.getOwnPropertyDescriptors(globalThis)
 for(const [key,value] of Object.entries(values)){
  Object.defineProperty(globalThis,key,{value,configurable:true,writable:true})
  t.after(()=>{
   if(previous[key])Object.defineProperty(globalThis,key,previous[key])
   else delete globalThis[key]
  })
 }
}

test('파일 선택기의 형식 정보가 비어도 실제 바이트를 읽고 별도 메모리에서만 사진을 연다',async t=>{
 const opened=[],closed=[]
 browserStubs(t,{createImageBitmap:async blob=>{
  opened.push(blob)
  return {width:720,height:1280,close:()=>closed.push(blob)}
 }})
 for(const [bytes,mime] of [[png,'image/png'],[Uint8Array.of(255,216,255),'image/jpeg'],['RIFF1234WEBP','image/webp']]){
  const file=new File([bytes],'document',{type:'application/octet-stream'})
  const image=await openLocalImage(file,16)
  assert.notEqual(opened.at(-1),file)
  assert.equal(opened.at(-1).type,mime)
  assert.deepEqual(await opened.at(-1).arrayBuffer(),await file.arrayBuffer())
  image.close()
 }
 assert.deepEqual(closed,opened)
})

test('용량 초과·빈 파일·위장 파일은 디코딩하지 않고 원본 접근 실패는 구분한다',async t=>{
 let calls=0
 browserStubs(t,{createImageBitmap:()=>{calls++},FileReader:undefined})
 const large={size:16*1024*1024+1,arrayBuffer:()=>{calls++}}
 await assert.rejects(openLocalImage(large,16),/16MB/)
 await assert.rejects(openLocalImage(new Blob([]),16),/저장/)
 await assert.rejects(openLocalImage(new Blob(['<svg/>'],{type:'image/png'}),16),/PNG/)
 await assert.rejects(openLocalImage({size:8,arrayBuffer:async()=>new ArrayBuffer(2)},16),/저장/)
 assert.equal(calls,0)
})

test('파일 읽기·비트맵·임시 URL 실패 시 메모리 데이터로 재시도하고 URL을 해제한다',async t=>{
 const steps=[]
 const file=new Blob([png])
 file.arrayBuffer=async()=>{throw Error()}
 t.mock.method(URL,'createObjectURL',()=> 'blob:temporary')
 const revoke=t.mock.method(URL,'revokeObjectURL',()=>{})
 browserStubs(t,{
  FileReader:class {
   readAsArrayBuffer(source){steps.push(source);this.result=png.buffer;this.onloadend()}
   readAsDataURL(source){steps.push(source.type);this.result='data:image/png;base64,fixture';this.onloadend()}
  },
  createImageBitmap:async()=>{steps.push('bitmap');throw Error()},
  Image:class {
   naturalWidth=720
   naturalHeight=1280
   set src(url){steps.push(url);queueMicrotask(()=>url.startsWith('blob:')?this.onerror():this.onload())}
   removeAttribute(){}
  }
 })
 const image=await openLocalImage(file,16)
 assert.deepEqual(steps,[file,'bitmap','blob:temporary','image/png','data:image/png;base64,fixture'])
 assert.deepEqual(revoke.mock.calls.map(c=>c.arguments),[['blob:temporary']])
 assert.deepEqual([image.width,image.height],[720,1280])
 image.close()
})

test('직접 선택에는 판독 실패한 캔버스만 남기고 휴학·정상·지원하지 않는 파일은 제외한다',async t=>{
 const canvases=[],offered=[]
 const file=new Blob([png],{type:'image/png'})
 let grid=screen()
 browserStubs(t,{createImageBitmap:undefined,Image:class {
  naturalWidth=grid.w
  naturalHeight=grid.h
  set src(_){queueMicrotask(()=>this.onload())}
  removeAttribute(){}
 },document:{createElement(tag){
  assert.equal(tag,'canvas')
  const canvas={getContext:()=>({
   fillRect(){},drawImage(){},getImageData:()=>({data:grid.d}),
   createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){},
  }),toDataURL:()=> 'data:image/png;base64,'}
  canvases.push(canvas)
  return canvas
 }}})
 const offer=canvas=>offered.push(canvas)
 const result=await prepareSuwings(file,offer)
 assert.equal(result.state,'approved')
 assert.equal(result.number,number)
 assert.equal(canvases[0].width,0)
 grid=screen({mode:'inactive'})
 await assert.rejects(prepareSuwings(file,offer),{kind:'ineligible'})
 assert.equal(canvases.at(-1).width,0)
 await assert.rejects(prepareSuwings(new Blob(['fixture'],{type:'text/plain'}),offer),/16MB/)
 assert.equal(offered.length,0)
 grid.d.fill(255)
 await assert.rejects(prepareSuwings(file,offer),{kind:'layout'})
 assert.equal(offered.length,1)
 assert.equal(offered[0],canvases.at(-1))
 assert.equal(offered[0].width,grid.w)
 assert.equal(offered[0].height,grid.h)
})
function frame(src,right,top,left=0){
 const w=right-left,h=src.h-top,d=new Uint8ClampedArray(w*h*4)
 for(let i=0;i<h;i++){
  const pos=((i+top)*src.w+left)*4
  d.set(src.d.subarray(pos,pos+w*4),i*w*4)
 }
 return {w,h,d}
}
test('오른쪽 여백 또는 윗선만 잘렸을 때도 온전한 표와 같은 두 칸만 추출한다',()=>{
 for(const width of [480,520,740]){
  const src=screen({width}),end=36+width*1.5,full=extract(src)
  for(const [right,top] of [[end,0],[end+20,0],[src.w,118],[end,118]]){
   const crop=extract(frame(src,right,top))
   // A change in the y origin can round a bilinear sample by one level.
   assert.ok(crop.every((v,i)=>Math.abs(v-full[i])<=1))
   assert.deepEqual(inspectSuwings(crop),{state:'approved',number})
  }
 }
})
test('잘린 표에서도 휴학·불명확한 상태·잘린 값과 학적변동상태 단독 화면은 승인하지 않는다',()=>{
 const src=screen({mode:'inactive'}),end=36+520*1.5
 for(const [right,top] of [[end,0],[src.w,118],[end,118]]){
  const crop=extract(frame(src,right,top))
  assert.equal(inspectSuwings(crop).state,'ineligible')
 }
 const unclear=screen({mode:'unclear',width:480})
 assert.equal(inspectSuwings(extract(frame(unclear,36+480*1.5,118))).state,'review')
 assert.throws(()=>extract(frame(src,end-12,0)),/수윙스/)
 assert.throws(()=>extract(frame(src,src.w,118,end)),/수윙스/)
 const longLabel=frame(screen(),end,118)
 // Ink continuing past the four-character label can never be discarded.
 for(let j=409;j<430;j++)longLabel.d.fill(30,(j*end+266)*4,(j*end+301)*4)
 assert.throws(()=>extract(longLabel),/수윙스/)
})
test('다른 글꼴로 표시된 학번과 재학을 판독하고 비슷한 다른 단어를 승인하지 않는다',()=>{
 for(const [a,b] of [[10,4],[28,10],[46,22],[84,32]]){
  const crop=fixture(number,'clear',0,{labels:marksExtra[a],digits:digitsExtra[b]})
  assert.deepEqual(inspectSuwings(crop),{state:'approved',number})
 }
 // Faint outer strokes can change the apparent word. Disagreement
 // between the two bounds must lead to review, not an approval or denial.
 for(const a of [48,70,71,102,106]){
  const ambiguous=fixture(number,'clear',0,{labels:marksExtra[a]})
  assert.equal(inspectSuwings(ambiguous).state,'review')
 }
 for(const i of inactiveExtra.keys()){
  const other=fixture(number,'inactive',i,{others:inactiveExtra})
  assert.notEqual(inspectSuwings(other).state,'approved')
 }
})
test('개인정보가 있는 다른 행과 학적변동상태는 수집하지 않는다',()=>{
 const a=extract(screen()),b=extract(screen({privateShade:91}))
 assert.deepEqual(a,b)
 const result=inspectSuwings(a)
 assert.equal(result.state,'approved')
 assert.equal(result.number,number)
 // Preserve the formerly lost strokes at the intermediate scale, but
 // the correct ID alone must never suffice when the text really is unclear.
 assert.deepEqual(inspectSuwings(extract(screen({width:480}))),{state:'approved',number})
 assert.deepEqual(inspectSuwings(extract(screen({width:480,mode:'unclear'}))),{state:'review',number,reason:'status'})
 assert.equal(inspectSuwings(extract(screen({width:480,mode:'inactive'}))).state,'ineligible')
})
test('압축으로 푸르게 번진 회색 구분선을 행 사이에서 구별한다',()=>{
 const s=screen()
 // A faded horizontal rule plus a separator close to the label background.
 for(let y=114;y<117;y++)for(let x=36;x<1596;x++)s.d.set([68,90,114],4*(y*s.w+x))
 for(let y=118+62;y<118+65;y++)for(let x=36;x<556;x++)s.d.set([213,224,235],4*(y*s.w+x))
 assert.deepEqual(inspectSuwings(extract(s)),{state:'approved',number})
})
test('색이 바래거나 높이가 달라진 일곱 행과 한 열의 잡음을 복구한다',()=>{
 for(const settings of [{pitch:71},{pitch:60},{blue:[219,230,239]},{pitch:69,blue:[219,230,239]}]){
  const grid=screen(settings)
  const crop=extract(grid)
  assert.deepEqual(inspectSuwings(crop),{state:'approved',number})
  assert.deepEqual(extract(screen({...settings,privateShade:91})),crop)
  assert.equal(inspectSuwings(extract(screen({...settings,mode:'inactive'}))).state,'ineligible')
 }
 const noisy=screen()
 // An isolated break in the original single-column probe is not a row gap.
 noisy.d.set([255,255,255],4*(noisy.w*208+36+Math.round(520*.82)))
 assert.deepEqual(extract(noisy),extract(screen()))
})
test('보조 탐색도 행 누락, 잘린 값, 긴 상태명과 다른 표를 허용하지 않는다',()=>{
 const blue=[219,230,239],end=36+520*1.5
 const grid=screen({blue})
 assert.throws(()=>extract(frame(grid,end-10,0)),/수윙스/)
 assert.throws(()=>extract(frame(grid,grid.w,118,end)),/수윙스/)
 const incomplete=screen({blue})
 incomplete.d.fill(255,4*grid.w*(118+65*3),4*grid.w*(118+65*4))
 assert.throws(()=>extract(incomplete),/수윙스/)
 const extra=screen({blue})
 extra.d.copyWithin(4*grid.w*(118+65*7),4*grid.w*118,4*grid.w*(118+65))
 assert.throws(()=>extract(extra),/수윙스/)
 for(let y=528;y<548;y++)grid.d.fill(30,4*(grid.w*y+266),4*(grid.w*y+301))
 assert.throws(()=>extract(grid),/수윙스/)
})
test('모바일에서 왼쪽 일곱 줄만 작게 자른 사진도 추출하되 부족한 행은 추정하지 않는다',()=>{
 const source=frame(screen(),816,118)
 const w=Math.floor(source.w/3),h=Math.floor(source.h/3),d=new Uint8ClampedArray(w*h*4)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const pos=4*((3*y+1)*source.w+3*x+1)
  d.set(source.d.subarray(pos,pos+4),4*(y*w+x))
 }
 const result=inspectSuwings(extract({d,w,h}))
 assert.notEqual(result.state,'invalid')
 assert.notEqual(result.state,'ineligible')
 if(result.state==='approved')assert.equal(result.number,number)
 assert.throws(()=>extract({w,h:130,d:d.subarray(0,w*130*4)}),/수윙스/)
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
 assert.deepEqual(inspectSuwings(fixture(number,'unclear')),{state:'review',number,reason:'status'})
 const labels=fixture(number)
 for(let y=10;y<38;y++)labels.fill(255,y*320+113,y*320+131)
 assert.deepEqual(inspectSuwings(labels),{state:'review',number,reason:'labels'})
 const shifted=fixture(number)
 for(let y=160;y<224;y++)shifted.copyWithin(y*320+32,y*320,y*320+288)
 assert.deepEqual(inspectSuwings(shifted),{state:'review',number,reason:'position'})
 assert.equal(inspectSuwings(fixture(number,'portal')).state,'invalid')
 assert.equal(inspectSuwings(Buffer.alloc(320*224,0)).state,'invalid')
 for(let i=0;i<24;i++)assert.equal(inspectSuwings(fixture(number,'inactive',i)).state,'ineligible')
 const partial=fixture(number)
 for(let row=48;row<112;row++)partial.fill(255,row*320,row*320+76)
 assert.deepEqual(inspectSuwings(partial),{state:'review',number:'',reason:'digits'})
 const extended=fixture(number)
 for(let row=181;row<202;row++)extended.fill(0,row*320+84,row*320+104)
 assert.equal(inspectSuwings(extended).state,'ineligible')
 for(const value of ['2024012345','2022678901','2023555555']){
  assert.deepEqual(inspectSuwings(fixture(value)),{state:'approved',number:value})
 }
})

// After npm run build, run with Chrome and playwright-core (or PLAYWRIGHT_CORE).
// Select a synthetic grid through the real verification UI. All requests stay offline.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve,sep} from 'node:path'

const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const origin='https://selection.test'
const client=resolve('dist/client')
const entry=readFileSync('dist/server/index.js','utf8')
const {home}=JSON.parse(entry.match(/^const pages=Object\.freeze\((.+)\)$/m)[1])
const serverNow=Date.parse('2026-12-28T13:15:00+09:00')
const dashboard={
 serverNow,admin:false,mail:{school:true,verified:true,open:true,matchMail:true},enrollment:{state:'none',format:'suwings-v1'},
 config:{date:'2026-12-28',name:'학생총회',place:'70주년기념관',stage:'event',ktxMode:'photo-v1',
  urgent:'',urgentId:'',contact:'',notice:'',kakao:'',requireCode:1,responseMinutes:30,accepting:1,funding:1,rev:1,cap:200000},
 inbox:[],mine:[],giving:[],queue:[],tickets:[],stats:{total:0,progress:0,done:0,waiting:0},
 taxi:{slots:[],current:null,verified:false,groups:[]}
}
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
 const page=await browser.newPage({locale:'ko-KR',viewport:{width:390,height:844},offline:true,serviceWorkers:'block'})
 const errors=[],submitted=[]
 page.setDefaultTimeout(6000)
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
 await page.addInitScript(()=>sessionStorage.setItem('samyook.student.v1',
  JSON.stringify({session:'a'.repeat(64),expiresAt:Date.now()+300000,masked:'test@example.invalid'})))
 await page.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url())
  if(url.origin!==origin)return route.abort()
  if(req.method()!=='GET'){
   if(url.pathname!=='/api'||req.method()!=='POST')return route.abort()
   const body=req.postDataJSON()
   if(body.action==='enroll')submitted.push(body)
   return route.fulfill({json:{ok:true,state:'pending'}})
  }
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:home})
  if(url.pathname==='/api')return route.fulfill({json:dashboard})
  const file=resolve(client,'.'+url.pathname)
  return file.startsWith(client+sep)?route.fulfill({path:file}).catch(()=>route.abort()):route.abort()
 })
 const form=page.locator('.suwings-form')
 const next=form.getByRole('button',{name:'선택한 두 칸으로 계속하기'})
 const number='2023987654'
 for(const theme of ['light','dark','mixed','dark-empty']){
  await page.emulateMedia({colorScheme:theme==='light'?'light':'dark'})
  if(theme==='light')await page.goto(origin+'/#verify',{waitUntil:'domcontentloaded'})
  else await page.reload({waitUntil:'domcontentloaded'})
  const before=submitted.length
  // Use a grayscale table to force the manual selection path even on light screens.
  const png=await page.evaluate(({theme,number})=>{
   const canvas=document.createElement('canvas')
   canvas.width=900;canvas.height=600
   const ctx=canvas.getContext('2d'),dark=theme!=='light',darkLabels=dark&&theme!=='mixed'
   ctx.fillStyle=dark?'#111':'#fff';ctx.fillRect(0,0,900,600)
   ctx.font='bold 32px sans-serif';ctx.textBaseline='middle'
   for(const [i,label] of ['학번','성명','대학','증명서조직명','Year','현재학기수','학적상태'].entries()){
    const y=55+i*70
    ctx.fillStyle=darkLabels?'#222':'#ddd';ctx.fillRect(30,y,560,67)
    ctx.fillStyle=darkLabels?'#eee':'#171717'
    ctx.textAlign='left';ctx.fillText(label,60,y+34)
    ctx.fillStyle=dark?'#eee':'#171717'
    ctx.textAlign='center';ctx.fillText(i===0?number:i===6?(theme==='dark-empty'?'':'재학'):'기타',730,y+34)
   }
   return canvas.toDataURL().split(',')[1]
  },{theme,number})
  await form.getByLabel('수윙스 학적 화면 캡처 선택').setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
  await form.getByRole('button',{name:'직접 범위 지정 후 검토 요청'}).click()
  const image=form.locator('.su-image')
  const {width,height}=await image.boundingBox()
  for(const [x,y] of [[30,55],[870,545]])await image.click({position:{x:x*width/900,y:y*height/600}})
  const preview=form.getByAltText('직접 고른 학번과 학적상태 미리보기')
  await preview.waitFor()
  assert.equal(await next.isVisible(),true,theme+' '+await form.innerText())
  assert.equal(await next.isDisabled(),true)
  assert.equal(await form.getByText(/어두운 배경을 밝게/).isVisible(),theme!=='light')
  if(theme==='dark-empty'){
   assert.equal(await form.getByRole('checkbox').count(),0)
   assert.equal(await form.getByRole('alert').isVisible(),true)
   assert.equal(submitted.length,before)
  }else{
   const expected=await preview.evaluate(async img=>{
    await img.decode()
    const canvas=document.createElement('canvas')
    canvas.width=img.naturalWidth;canvas.height=img.naturalHeight
    const ctx=canvas.getContext('2d')
    ctx.drawImage(img,0,0)
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data
    return btoa(String.fromCharCode(...pixels.filter((_,i)=>i%4===0)))
   })
   await form.getByRole('checkbox').check()
   await next.click()
   await form.locator('input[name=number]').fill(number)
   await form.locator('input[name=consent]').check()
   const submit=form.getByRole('button',{name:'운영자 검토 요청 보내기'})
   await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON().action==='enroll'),submit.click()])
   assert.equal(submitted.length,before+1)
   const body=submitted.at(-1)
   assert.equal(body.format,'suwings-selected-v1')
   assert(body.manualSelection&&body.cellsOnly&&body.consent)
   assert(!('image' in body))
   assert.equal(body.number,number)
   assert.equal(Buffer.from(body.suwings,'base64').length,320*224)
   assert(body.suwings===expected,'Only the previewed cells should be sent')
  }
  console.log(theme,'OK')
 }
 assert.deepEqual(errors,[])
}finally{
 await browser.close()
}

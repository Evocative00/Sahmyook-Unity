// After npm run build, run with Chrome and playwright-core (or PLAYWRIGHT_CORE).
// Exercise the actual flex parent and its container queries. No live accounts or network.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve,sep} from 'node:path'

const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const origin='https://checkin.test'
const client=resolve('dist/client')
const entry=readFileSync('dist/server/index.js','utf8')
const {home}=JSON.parse(entry.match(/^const pages=Object\.freeze\((.+)\)$/m)[1])
const serverNow=Date.parse('2026-12-28T13:15:00+09:00')
const dashboard={
 serverNow,admin:false,mail:{school:true,verified:true,open:true,matchMail:true},enrollment:{state:'approved'},
 config:{date:'2026-12-28',name:'학생총회',place:'70주년기념관',stage:'event',ktxMode:'photo-v1',
  urgent:'',urgentId:'',contact:'',notice:'',kakao:'',requireCode:1,responseMinutes:30,accepting:1,funding:1,rev:1,cap:200000},
 inbox:[],mine:[],giving:[],queue:[],tickets:[],stats:{total:0,progress:0,done:0,waiting:0},
 taxi:{slots:[],current:null,verified:false,groups:[]}
}
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
 const page=await browser.newPage({locale:'ko-KR',offline:true,serviceWorkers:'block'})
 const errors=[]
 page.setDefaultTimeout(6000)
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
 await page.addInitScript(()=>sessionStorage.setItem('samyook.student.v1',
  JSON.stringify({session:'a'.repeat(64),expiresAt:Date.now()+300000,masked:'test@example.invalid'})))
 await page.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url())
  if(url.origin!==origin||req.method()!=='GET')return route.abort()
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:home})
  if(url.pathname==='/api')return route.fulfill({json:dashboard})
  const file=resolve(client,'.'+url.pathname)
  return file.startsWith(client+sep)?route.fulfill({path:file}).catch(()=>route.abort()):route.abort()
 })
 const card=page.locator('.ktx-apply-screen')
 for(const state of ['start','early','afterMidnight','afterCutoff','issued','pending','rejected','exhausted','approved']){
  dashboard.serverNow=state==='early'?Date.parse('2026-12-28T12:30:00+09:00'):
   state==='afterMidnight'?Date.parse('2026-12-29T02:30:00+09:00'):
   state==='afterCutoff'?Date.parse('2026-12-29T04:15:00+09:00'):serverNow
  dashboard.config.stage=state==='afterCutoff'?'return':'event'
  delete dashboard.ktxMission
  if(['issued','pending','rejected','exhausted'].includes(state))dashboard.ktxMission={
   id:'example',rev:1,gesture:2,issued:serverNow-10000,expires:serverNow+290000,
   attempts:state==='exhausted'?3:1,state:state==='exhausted'?'rejected':state,
   submitted:serverNow,note:'배경을 확인해 주세요.'}
  if(state==='approved')dashboard.ktxCheckinAt=serverNow
  await page.setViewportSize({width:1864,height:885})
  if(state==='start')await page.goto(origin+'/#apply',{waitUntil:'domcontentloaded'})
  else await page.reload({waitUntil:'domcontentloaded'})
  await page.locator('.ktx-entry').first().click()
  await card.waitFor()
  assert.equal(await card.getByRole('heading',{name:'총회 현장 인증',exact:true}).count(),1,state)
  if(state==='exhausted')assert.equal(await card.locator('.ktx-standalone>h2').innerText(),'발급 종료')
  if(state==='early')assert.match(await card.innerText(),/인증 시작 전/)
  if(state==='afterMidnight'||state==='afterCutoff'){
   assert.doesNotMatch(await card.innerText(),/03:00|인증 마감/)
   assert.equal(await card.getByRole('button',{name:'미션 받기',exact:true}).count(),1)
  }
  await page.evaluate(()=>document.fonts.ready)
  for(const [width,height] of [[1864,885],[1366,768],[768,1024],[741,800],[740,800],[390,844],[320,568]]){
   await page.setViewportSize({width,height})
   const bounds=await card.evaluate(el=>{
    const rect=el.getBoundingClientRect(),content=el.querySelector('.ktx-checkin')
    const times=el.querySelector('.ktx-times')
    const c=document.documentElement
    return {
     width:rect.width,inner:content.clientWidth,offset:Math.abs(rect.left+rect.width/2-c.clientWidth/2),
     overflow:Math.max(c.scrollWidth-c.clientWidth,el.scrollWidth-el.clientWidth,content.scrollWidth-content.clientWidth),
     splitTime:times&&times.lastElementChild.offsetTop>times.firstElementChild.offsetTop+10
    }
   })
   const info=state+' '+width+'px '+JSON.stringify(bounds)
   assert(bounds.width>=Math.min(width-8,600),info)
   assert(bounds.inner>=Math.min(width-48,520),info)
   assert(bounds.offset<=1&&bounds.overflow<=1,info)
   if(width>740)assert(!bounds.splitTime,info)
  }
  console.log(state,'· 7 viewport widths OK')
 }
 assert.deepEqual(errors,[])
}finally{
 await browser.close()
}

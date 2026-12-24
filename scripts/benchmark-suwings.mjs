// Offline recognition benchmark. All data and layouts below are synthetic.
// node scripts/benchmark-suwings.mjs [--quick] [--samples] [--stress] [--holdout|--extra] [--base=HEAD]
// No network access, running application, D1 data, or screenshots are needed.
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
const require = createRequire(import.meta.url)
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const work = fileURLToPath(new URL('../work/',import.meta.url)), root=path.dirname(work)
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024})
const args=process.argv.slice(2), quick=args.includes('--quick'), samples=args.includes('--samples')
const stress=args.includes('--stress'),holdout=args.includes('--holdout')
const extra=args.includes('--extra')
if(extra&&holdout)throw Error('Choose one additional test group')
const groupName=extra?'suwings-extra':holdout?'suwings-holdout':'suwings-eval'
const base=git('rev-parse','--verify',args.find(a=>a.startsWith('--base='))?.slice(7)||'HEAD').trim()
const referenceDir=path.join(work,'suwings-baseline',base.slice(0,10))
fs.mkdirSync(referenceDir,{recursive:true})
for(const name of git('ls-tree','--name-only',base+':app').trim().split(/\r?\n/)){
  if(!/^suwings-.*\.[jt]s$/.test(name))continue
  fs.writeFileSync(path.join(referenceDir,name),git('show',base+':app/'+name))
}
// Bundle only the exact layout + OCR modules and their local dependencies for
// Chrome. Both engines see the same freshly rendered unmodified RGBA bitmap.
function build(dir){
  const modules={}
  function visit(name){
    name=name.replace(/^\.\//,'').replace(/\.[jt]s$/,'')
    if(Object.hasOwn(modules,name))return
    const file=['.ts','.js'].map(ext=>path.join(dir,name+ext)).find(f=>fs.existsSync(f))
    if(!file)throw Error('Missing local dependency '+name)
    const source=fs.readFileSync(file,'utf8')
    const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
    modules[name]=js
    for(const [,dep] of js.matchAll(/require\("(\.\/[^"]+)"\)/g))visit(dep)
  }
  visit('suwings-layout')
  visit('suwings-ocr')
  return modules
}
const engines={baseline:build(referenceDir),candidate:build(path.join(root,'app'))}
const fontList=[
  ['malgun','Malgun Gothic','Malgun Gothic'],
  ['arial','Malgun Gothic','Arial'],
  ['noto','Fixture Noto','Fixture Noto'],
  ['times','Gulim','Times New Roman'],
  ['dotum','Dotum','Tahoma'],
  ['nanum','NanumGothic','Segoe UI']
]
const sizes=[
  {id:'small',width:168,left:12,top:45,factor:.061},
  {id:'phone',width:230,left:0,top:112,factor:.064},
  {id:'laptop',width:304,left:26,top:128,factor:.059},
  {id:'desktop',width:384,left:28,top:144,factor:.061},
  {id:'tablet',width:450,left:14,top:204,factor:.065},
  {id:'zoom',width:520,left:36,top:118,factor:.062},
  {id:'large',width:654,left:22,top:194,factor:.06},
]
const numbers=holdout?['2098352160','2098768924','2098133755','2098409138']:['2099012345','2099678901','2099556611','2099483726']
const negatives=holdout?
  ['휴학','졸업','재학예정','제적','수료','정학','퇴학','복학','재적','재입학','휴학중','미재학','전학','재입','재수','재직','재심','재시','대학','재택']:
  ['휴학','졸업','재학예정','제적','수료','정학','자퇴','재적','유예','복학','퇴학','재학중','입학','미재학']
if(holdout){
  // Additional numbers, font pairings, non-template sizes, subpixel shifts
  // and neutral background variations. Report this group separately.
  fontList.splice(0,fontList.length,
    ['malgun-georgia','Malgun Gothic','Georgia'],['noto-segoe','Fixture Noto','Segoe UI'],
    ['gulim-arial','Gulim','Arial'],['dotum-malgun','Dotum','Malgun Gothic'],
    ['nanum-times','NanumGothic','Times New Roman'],['batang-tahoma','Batang','Tahoma'])
  for(const [i,scale] of sizes.entries()){
    scale.width+=[12,16,30,18,-20,-18,20][i]
    scale.factor+=[-.002,.001,.003,-.001,-.003,.002,.001][i]
    scale.shift=[0,.005,-.004,.007,-.006,.001,.002][i]
    scale.shade=['#cddfef','#c4dbec','#c9ddf0'][i%3]
  }
}
if(extra){
  fontList.splice(0,fontList.length,
    ['arialcal','Malgun Gothic','Calibri'],['noto-mixed','Fixture Noto','Arial'],
    ['dotumTahoma','Dotum','Segoe UI'],['gulim','Gulim','Verdana'],
    ['nanumC','NanumGothic','Cambria'],['notoG','Fixture Noto','Georgia'])
  numbers.splice(0,numbers.length,'2025619743','2023070856','2021888419','2017036892')
  negatives.splice(0,negatives.length,'휴학','제적','졸업','재적','퇴학','재입학','재학중','재학생','재학예정','재수강','재직','정학')
  for(const [i,v] of sizes.entries()){
    v.width=[198,252,330,402,488,590,728][i]
    v.factor=[.065,.061,.059,.06,.063,.062,.058][i]
    v.shift=[.004,-.003,.007,-.002,.002,-.006,.005][i]
  }
}
const selectedFonts=quick?fontList.slice(0,4):fontList
const selectedSizes=quick?sizes.filter((_,i)=>i===1||i===3||i===5):sizes
const plans=selectedFonts.flatMap(([font,labelFont,numberFont],i)=>selectedSizes.flatMap((scale,j)=>{
  const negativesUsed=quick?negatives.slice(0,8):negatives
  const cases=[
    ...numbers.slice(0,quick?3:4).map((number,i)=>({number,status:'재학',neighbor:['휴학','졸업','재학예정','제적'][i]})),
    ...negativesUsed.map((status,k)=>({number:numbers[(k+i+j)%numbers.length],status,neighbor:'재학'}))
  ]
  const plan={font,labelFont,numberFont,...scale,cases}
  return stress?[plan,{...plan,id:scale.id+'-jpg',quality:.83,shift:.003},{...plan,id:scale.id+'-bold',bold:true,factor:scale.factor*.96}]:[plan]
}))
const dir=path.join(work,groupName+'-samples')
if(samples)fs.mkdirSync(dir,{recursive:true})
const results=[]
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  const page=await browser.newPage({locale:'ko-KR'})
  await page.route('**/*',route=>route.abort())
  // On this Windows build, Chromium otherwise silently falls back to 맑은 고딕.
  const noto=path.join(process.env.WINDIR||'C:/Windows','Fonts','NotoSansKR-Regular.ttf')
  await page.evaluate(async data=>{
    const font=new FontFace('Fixture Noto','url(data:font/ttf;base64,'+data+')')
    document.fonts.add(await font.load())
  },fs.readFileSync(noto).toString('base64'))
  await page.evaluate(bundles=>{
    function load(bundle){
      const modules={}
      function require(id){
        const key=id.replace(/^\.\//,'').replace(/\.[tj]s$/,'')
        if(!modules[key]){
          if(!bundle[key])throw Error('Unexpected dependency '+key)
          const output=modules[key]={}
          new Function('require','exports',bundle[key])(require,output)
        }
        return modules[key]
      }
      return {extract:require('suwings-layout').extractSuwings,inspect:require('suwings-ocr').inspectSuwings}
    }
    window.engines={baseline:load(bundles.baseline),candidate:load(bundles.candidate)}
  },engines)
  for(const plan of plans){
    const group=await page.evaluate(async ({plan,samples})=>{
      const {width:w,left,top,numberFont,labelFont,shift=0}=plan
      const pitch=Math.round(w/7.94),height=pitch-Math.max(1,Math.round(w*.0057))
      const canvas=document.createElement('canvas')
      canvas.width=left+3*w+20
      canvas.height=top+w+60
      const ctx=canvas.getContext('2d',{willReadFrequently:true})
      const rect=(x,y,width,height,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,width,height)}
      function text(s,x,cy,label=false,numeric=false){
        const font=numeric?numberFont:labelFont
        const px=Math.max(10,Math.round(w*plan.factor))
        ctx.font=(plan.bold?'bold ':'')+px+'px "'+font+'", "Malgun Gothic", sans-serif'
        ctx.textAlign=label?'left':'center'
        ctx.fillStyle=label?'#414141':'#151515'
        const m=ctx.measureText(s)
        ctx.fillText(s,x,Math.round(cy+(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2))
      }
      const out=[]
      for(const [i,item] of plan.cases.entries()){
        const {number,status,neighbor}=item
        rect(0,0,canvas.width,canvas.height,'#fff')
        text('연습용 가상 자료',canvas.width/2,top/2)
        rect(left,top-4,3*w,3,'#266094')
        for(let row=0;row<7;row++){
          const y=top+pitch*row,cy=y+height/2
          for(let col=0;col<2;col++){
            const x=left+col*w*1.5
            rect(x,y,w,height,plan.shade||'#ccdeee')
            const heading=row===0?(col?'번호':'학번'):row===6?(col?'학적변동상태':'학적상태'):'구분'
            text(heading,x+w*(.093+shift),cy,true)
            const value=row===0?(col?'0000000000':number):row===6?(col?neighbor:status):'가상'
            text(value,x+w*(1.25+shift),cy,false,row===0)
          }
        }
        if(plan.quality){
          const image=new Image()
          image.src=canvas.toDataURL('image/jpeg',plan.quality)
          await image.decode()
          ctx.drawImage(image,0,0)
        }
        const data=ctx.getImageData(0,0,canvas.width,canvas.height).data
        const result={font:plan.font,scale:plan.id,width:w,...item}
        for(const [key,engine] of Object.entries(window.engines)){
          let crop
          try{crop=engine.extract(data,canvas.width,canvas.height)}
          catch(error){if(!/수윙스/.test(error.message))throw error}
          result[key]=crop?engine.inspect(crop):{state:'layout',number:''}
        }
        if(samples && (i===0||['휴학','재학예정'].includes(status)))result.png=canvas.toDataURL('image/png').split(',')[1]
        out.push(result)
      }
      return out
    },{plan,samples})
    for(const row of group){
      if(row.png){
        row.file=path.join(dir,[row.font,row.scale,row.status].join('-')+'.png')
        fs.writeFileSync(row.file,Buffer.from(row.png,'base64'))
        delete row.png
      }
      results.push(row)
    }
  }
}finally{await browser.close()}

function stats(rows,key){
  const count=fn=>rows.filter(row=>fn(row[key],row)).length
  return {
    n:rows.length,positive:count((_,r)=>r.status==='재학'),
    correct:count((v,r)=>r.status==='재학'&&v.state==='approved'&&v.number===r.number),
    idRead:count((v,r)=>r.status==='재학'&&v.number===r.number),
    wrongID:count((v,r)=>v.number&&v.number!==r.number),
    falseAccept:count((v,r)=>v.state==='approved'&&(r.status!=='재학'||v.number!==r.number)),
    review:count(v=>v.state==='review'),invalid:count(v=>v.state==='invalid'),
    layout:count(v=>v.state==='layout'),ineligible:count(v=>v.state==='ineligible')
  }
}
const summary={}
for(const [key,list] of [
  ['all',{'all':results}],['font',Object.groupBy(results,r=>r.font)],
  ['status',Object.groupBy(results,r=>r.status)],['scale',Object.groupBy(results,r=>r.scale)]
]){
  summary[key]={}
  const table={}
  for(const [name,rows] of Object.entries(list)){
    const b=stats(rows,'baseline'),c=stats(rows,'candidate')
    summary[key][name]={baseline:b,candidate:c}
    table[name]={n:c.n,pos:c.positive,auto:b.correct+'→'+c.correct,readPos:b.idRead+'→'+c.idRead,
      wrongID:b.wrongID+'→'+c.wrongID,false:b.falseAccept+'→'+c.falseAccept,review:b.review+'→'+c.review,
      invalid:b.invalid+'→'+c.invalid,layout:b.layout+'→'+c.layout,ineligible:b.ineligible+'→'+c.ineligible}
  }
  console.table(table)
}
const outpath=path.join(work,groupName+(stress?'-stress':'')+'-results.json')
fs.writeFileSync(outpath,JSON.stringify({base,args,summary,results},null,2))
console.log('Baseline '+base.slice(0,10)+' → working files. Synthetic results: '+outpath)
for(const row of results.filter(({number,status,candidate:v})=>(v.state==='approved'&&status!=='재학')||(v.number&&number!==v.number)).slice(0,8))console.log(row)
const {candidate}=summary.all.all
if(candidate.falseAccept||candidate.wrongID||summary.status['재학'].candidate.ineligible){
  console.error('Unexpected approval, wrong student number, or incorrect ineligibility. Inspect synthetic results.')
  process.exitCode=1
}

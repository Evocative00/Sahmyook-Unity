import type {BusReading} from './bus-reader'
import type {OcrBlock,Reader} from './receipt-reader'
import {validDate,validTime} from './kakao-rules.ts'

type Fields=Partial<Pick<BusReading,'date'|'time'|'amount'|'vehicle'>>
const compact=(s:string)=>s.normalize('NFKC').replace(/\s/g,'')
const blocked=/취소|환불|환급|미결제|미승인|승인거절|결제실패|예매대기|예약대기|예매하기|예상|결제예정|요금조회|운임조회|충전|잔액|정기권|수수료|할인액|할인금액|CANCEL|REFUND|KTX|SRT|무궁화호|새마을호|지하철|택시/i
const table=/출발[,.]?일|dateofdeparture/i
const title=/승차권|승객용|회수용/
const seat=/좌석|승차홈|seatno|platform/i

// Printed terminal tickets have a fare ABOVE the timetable. Money in the
// approval/footer section may cover other passengers or include a discount.
function tableFields(text:string){
 const rows=text.normalize('NFKC').split(/\r?\n/).filter(r=>r.trim())
 const header=rows.findIndex(row=>table.test(compact(row)))
 const prices:number[]=[],dates=new Set<string>(),times=new Set<string>()
 let repeated=false,labeled=false
 if(header>=0){
  for(const row of rows.slice(Math.max(0,header-4),header)){
   if(/할인|수수료|적립|충전|잔액|카드번호|발행/.test(compact(row)))continue
   const digits=row.replace(/(\d)\s*[.,]\s*(?=\d{3})/g,'$1').split(/\D+/)
   for(const m of row.matchAll(/(?:^|[^\d.,+\-])([1-9]\d{0,2})\s*[.,]\s*(\d{3})(?!\d|[.,]\d)/g)){
    const price=m[1]+m[2]
    prices.push(Number(price))
    if(/요금|운임|원|fare/i.test(compact(row)))labeled=true
    if(digits.filter(n=>n===price).length===2)repeated=true
   }
  }
  for(const row of rows.slice(header,header+4)){
   if(/승인|결제|발행|발권|사업자|회사명/.test(compact(row))||/\d{6,}/.test(row))break
   for(const match of row.matchAll(/(?:^|[^\d])(20\d\d)[./년-]\s*(\d\d?)[./월-]\s*(\d\d?)(?!\d)/g)){
    const date=match[1]+'-'+match[2].padStart(2,'0')+'-'+match[3].padStart(2,'0')
    if(!validDate(date))continue
    dates.add(date)
    const time=match.input.slice(match.index!+match[0].length).match(/^[^\d(]{0,6}(\d\d:\d\d)(?![:\d])/)
    if(time&&validTime(time[1]))times.add(time[1])
   }
  }
 }
 return {prices,dates,times,repeated,labeled}
}

export function printedCoach(scans:string[],cellDate='',confirmedPrice=0):Fields{
 const all=compact(scans.join('\n'))
 const pair=scans.some(r=>r.split('\n').some(row=>(row.match(/date\s*of\s*departure/gi)||[]).length===2))
 if(blocked.test(all)||!table.test(all)||!title.test(all)||!seat.test(all)||
    !/버스|승차홈|platform|expressco|회수용/i.test(all)&&!pair)return {}
 const fields=scans.map(tableFields)
 const dates=new Set(fields.flatMap(r=>[...r.dates]))
 const times=new Set(fields.flatMap(r=>[...r.times]))
 const prices=new Set(fields.flatMap(r=>r.prices))
 if(cellDate&&validDate(cellDate))dates.add(cellDate)
 if(dates.size>1||times.size>1||prices.size>1)return {}
 // One scan may lose a header yet keep the entire date + time line intact.
 // It can corroborate a value in the timetable, never supply a new one.
 const [day]=dates,[clock]=times
 const agrees=pair&&clock&&day&&scans.filter(s=>s.split('\n').some(row=>
  !/승인|발행|발권|결제/.test(compact(row))&&row.replace(/[./]/g,'-').includes(day)&&row.includes(clock))).length>=2
 const date=validDate(cellDate)?cellDate:agrees||fields.filter(r=>r.dates.size).length>=2?day:''
 const time=date&&(agrees||fields.filter(r=>r.times.size).length>=2)?clock:''
 const [price]=prices
 // Require independent reads, or agreement across the passenger and return stubs.
 // On faded copies, the two stub names may be lost. Require the express
 // operator heading, two matching printed fares and a corroborated trip row.
 const dualFare=agrees&&/승차권/.test(all)&&/expressco/i.test(all)&&fields.some(f=>f.repeated&&f.prices.length===2)
 const repeated=pair&&(/회수용|승객용/.test(all)&&fields.some(f=>f.repeated)||dualFare)
 const corroborated=fields.some(r=>r.labeled)&&fields.filter(r=>r.prices.length===1).length>=2&&fields.every(r=>r.prices.length<=1)
 const amount=date&&price&&(repeated||corroborated||price===confirmedPrice)?price:0
 // An empty timetable cell must not inherit a time from the payment footer.
 return {vehicle:'coach',date,time,amount}
}

// The relative size of the English date heading locates the corresponding
// value cell on single-stub tickets independently of the photo margin or zoom.
function dateHeading(scale:number,blocks:OcrBlock[]){
 const lines=blocks.flatMap(b=>b.paragraphs.flatMap(p=>p.lines))
 const labels=lines.filter(l=>/dateofdeparture/i.test(compact(l.text)))
 if(labels.length!==1)return
 const words=labels[0].words
 const a=words.find(w=>/^date$/i.test(w.text)),b=words.find(w=>/^departure$/i.test(w.text))
 if(!a||!b||words.filter(w=>/^date$/i.test(w.text)).length!==1)return
 const width=(b.bbox.x1-a.bbox.x0)*scale
 if(width<60)return
 return {left:a.bbox.x0*scale,top:a.bbox.y0*scale,bottom:Math.max(a.bbox.y1,b.bbox.y1)*scale,width}
}
type Heading=NonNullable<ReturnType<typeof dateHeading>>
async function recoverDate(reader:Reader,image:HTMLCanvasElement,{left,bottom,width}:Heading){
 const x=left-.11*width,y=bottom+.08*width
 if(x<0||x+1.22*width>image.width||y+.385*width>image.height)return ''
 const dates=new Set<string>()
 try{
  await reader.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'0123456789.,'})
  for(const stretch of [1,1.6]){
   const cell=document.createElement('canvas')
   cell.width=Math.round(375*stretch);cell.height=120
   cell.getContext('2d')!.drawImage(image,x,y,1.22*width,.385*width,0,0,cell.width,cell.height)
   const value=(await reader.recognize(cell)).data.text.trim().replace(/[.,]/g,'-')
   if(!validDate(value))return ''
   dates.add(value)
  }
 }finally{
  await reader.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:''})
 }
 // Distinguish conflicting valid dates from an unreadable cell.
 return dates.size===1?[...dates][0]:null
}

// Recheck a single printed candidate against a crop of the row immediately
// above the departure grid. A crop alone may never suggest a monetary value.
async function confirmFare(reader:Reader,image:HTMLCanvasElement,{left,top,width}:Heading,price:number){
 const x=left-.4*width,y=top-.62*width,w=3.6*width,h=.345*width
 if(x<0||y<0||x+w>image.width)return 0
 const crop=document.createElement('canvas')
 try{
  await reader.setParameters({tessedit_pageseg_mode:'7'})
  for(const size of [800,1000]){
   crop.width=size;crop.height=Math.round(size*h/w)
   const g=crop.getContext('2d')!
   g.fillStyle='#fff';g.fillRect(0,0,crop.width,crop.height)
   g.filter='grayscale(1) contrast(1.5)'
   g.drawImage(image,x,y,w,h,3,3,crop.width-6,crop.height-6)
   const row=(await reader.recognize(crop)).data.text
   const amounts=[...row.matchAll(/(?:^|[^\d.,+-])([1-9]\d{0,2})\s*[.,]?\s*(\d{3})(?!\d)/g)]
   if(!blocked.test(compact(row))&&amounts.length===1&&Number(amounts[0][1]+amounts[0][2])===price)return price
  }
 }finally{
  await reader.setParameters({tessedit_pageseg_mode:'6'})
 }
 return 0
}

export async function readCoach(worker:Reader,image:HTMLCanvasElement,text:string,_eventDate:string):Promise<Fields>{
 const raw=compact(text)
 if(blocked.test(raw)||!seat.test(raw)&&!/승객용|회수용/.test(raw))return {}
 if(!image.width||!image.height)return {}
 const sheet=document.createElement('canvas')
 const draw=(width:number,filter:string)=>{
  // Preserve aspect ratio and cap each additional pass at 1,400 × 2,800.
  sheet.width=Math.max(1,Math.min(width,Math.floor(2800*image.width/image.height)))
  sheet.height=Math.max(1,Math.min(2800,image.height*sheet.width/image.width))
  const context=sheet.getContext('2d')!
  context.filter=filter
  context.drawImage(image,0,0,sheet.width,sheet.height)
  return image.width/sheet.width
 }
 const contrast='grayscale(1) contrast(1.5)'
 const scale=draw(1100,contrast)
 await worker.setParameters({tessedit_pageseg_mode:'6'})
 const {data}=await worker.recognize(sheet,{}, {blocks:true,text:true})
 const scans=[text,data.text]
 const first=printedCoach(scans)
 if(first.amount||blocked.test(compact(data.text)))return first
 const nextScale=draw(1250,contrast)
 const next=(await worker.recognize(sheet,{}, {blocks:true,text:true})).data
 scans.push(next.text)
 const second=printedCoach(scans)
 if(!second.vehicle||second.amount)return second
 const primary=dateHeading(scale,data.blocks||[])
 const header=dateHeading(nextScale,next.blocks||[])||primary
 if(!header)return second
 const preferred=second.date||await recoverDate(worker,image,header)
 const date=(preferred===''&&primary&&primary!==header?await recoverDate(worker,image,primary):preferred)||''
 const result=printedCoach(scans,date)
 if(!date||!result.vehicle||result.amount)return result
 const prices=scans.flatMap(s=>tableFields(s).prices)
 if(prices.length!==1||!/요금|운임|fare/i.test(compact(scans.join(''))))return result
 const price=await confirmFare(worker,image,header,prices[0])
 if(price)return printedCoach(scans,date,price)
 draw(1000,contrast)
 scans.push((await worker.recognize(sheet)).data.text)
 return printedCoach(scans,date)
}

import {withLocalReader} from './receipt-reader'
import {classifyWithNames,campusNames} from './campus-names'
import {currentLogin,loginHeaders} from './student-session'
import {locateRows,cropLine,wrongScreen} from './kakao-layout'
import {compact,conflictingPayment,matchesField,payment,readDate,readTimes,type ReceiptField,type ReceiptLanguage} from './kakao-parse'
import {validTime,type KakaoTrip,type KakaoResult} from './kakao-rules'

// Rebuild from the allowlisted fields, without any original pixels, filenames,
// metadata, free-form OCR strings, vehicle, driver or payment method details.
function summary(trip:KakaoTrip){
  const c=document.createElement('canvas')
  c.width=900;c.height=600
  const ctx=c.getContext('2d')
  if(!ctx)throw Error('판독 요약을 만들 수 없어요.')
  ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height)
  ctx.fillStyle='#1658ce';ctx.font='bold 27px sans-serif'
  ctx.fillText('삼육동행    /    운영자 연습용',52,65)
  ctx.fillStyle='#191f28';ctx.font='bold 38px sans-serif'
  ctx.fillText('카카오 T  ·  택시 이용 상세 판독 요약',52,132,798)
  const endpoint=(p:KakaoTrip['origin'])=>p.state==='campus'?p.label!:p.state==='near'?'학교 인근 · 확인 필요':'위치 비공개'
  const items=[
    ['이용일',trip.date||'미확인'],['운행 시간',trip.start&&trip.end?trip.start+' – '+trip.end:'미확인'],
    ['출발',endpoint(trip.origin)],['도착',endpoint(trip.destination)],
    ['결제 금액',trip.amount?trip.amount.toLocaleString('ko-KR')+'원':'미확인'],
  ]
  items.forEach(([label,value],i)=>{
    const y=213+i*65
    ctx.textAlign='left';ctx.fillStyle='#505e70';ctx.font='29px sans-serif'
    ctx.fillText(label,52,y)
    ctx.textAlign='right';ctx.fillStyle=i===4?'#1658ce':'#191f28';ctx.font='bold 32px sans-serif'
    ctx.fillText(value,848,y,585)
  })
  ctx.textAlign='left';ctx.font='24px sans-serif';ctx.fillStyle='#505e70'
  ctx.fillText('원본과 개인정보를 제외한 연습용 요약입니다.',52,552)
  return c.toDataURL('image/jpeg',.92)
}

// Only the operator rehearsal renders a synthetic summary. A live application
// uses the masked screenshot as its evidence, even if recognition fails.
export async function readKakao(file:File,signal?:AbortSignal):Promise<KakaoResult>{
  const trip=await readKakaoTrip(file,signal,true)
  return {...trip,proof:summary(trip)}
}

// Optional, fixed operator names only. Never submit OCR text or the file.
async function additionalNames(practice:boolean){
  try{
    const login=practice?null:currentLogin()
    if(!practice&&!login)return []
    const res=await fetch('/api?campus=1',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(2500),
      headers:login?loginHeaders(login):{'x-ride-console':'1'}})
    return res.ok?campusNames((await res.json() as {names:unknown}).names)??[]:[]
  }catch{return []}
}
export async function readKakaoTrip(file:File,signal?:AbortSignal,practice=false):Promise<KakaoTrip>{
  const layout=await locateRows(file)
  const {paper,rows}=layout,w=paper.canvas.width
  const split=(i:number)=>rows[i]?.gap&&rows[i].left<w*.22&&rows[i].right>w*.72
  // The blue total is below the ride, taxi and fare sections. Do not fall back
  // to reading all numbers on screen if the user selects the history list.
  // The driver and licence plate may be masked. Require all receipt sections,
  // including at least one fare row, without requiring their private contents.
  const minimumRows=8
  const candidates=rows.map((row,i)=>row.blue&&split(i)&&i>=minimumRows?i:-1).filter(i=>i>=0)
  if(candidates.length!==1||rows.length>70)throw Error(wrongScreen)
  const total=candidates[0]
  // A tip or coupon adds rows before the total. Prefer the large title
  // followed by an unsplit ride heading, not the rows nearest the fare.
  const headers=rows.map((row,i)=>i<=total-minimumRows&&split(i)&&!split(i+1)&&row.bottom-row.top>w*.023?i:-1)
    .filter(i=>i>=0).sort((a,b)=>(rows[b].bottom-rows[b].top)-(rows[a].bottom-rows[a].top))
  if(!headers.length)throw Error(wrongScreen)
  const aliases=additionalNames(practice)
  const trip=await withLocalReader(async worker=>{
    await worker.setParameters({tessedit_pageseg_mode:'7'})
    const read=async(i:number,side:'left'|'right'|'all',size=44,cutUnit=false)=>{
      if(signal?.aborted)throw Error('판독이 취소됐어요.')
      const {data}=await worker.recognize(cropLine(layout,i,side,size,cutUnit))
      return {text:compact(data.text),confidence:data.confidence}
    }
    const labels=new Map<string,string>()
    const label=async(i:number,size=44)=>{
      if(i<0||i>=rows.length)return ''
      const key=i+'/'+size
      if(!labels.has(key))labels.set(key,(await read(i,'left',size)).text)
      return labels.get(key)!
    }
    let head=-1,language:ReceiptLanguage='ko'
    for(const i of headers.slice(0,4)){
      for(const size of [44,28,38]){
        const title=await label(i,size)
        if(matchesField(title,'ko','title')){head=i;break}
        if(matchesField(title,'en','title')){head=i;language='en';break}
      }
      if(head>=0)break
    }
    if(head<0)throw Error(wrongScreen)
    const matches=async(i:number,name:ReceiptField)=>{
      // JPEG artifacts around the thin blue strokes can confuse one scale.
      // Retry the crop, never loosen the meaning of a required label.
      for(const size of [44,28,38])if(matchesField(await label(i,size),language,name))return true
      return false
    }
    if(!await matches(total,'total'))throw Error('파란색 결제 금액 줄이 선명하게 나온 원본 캡처를 선택해 주세요.')
    if(!await matches(head+1,'ride'))throw Error(wrongScreen)
    const origin=head+2
    if(!await matches(origin,'from'))throw Error(wrongScreen)
    // Long addresses may wrap. Anchor on labels, not on the row count.
    const find=async(name:ReceiptField,first:number,last:number)=>{
      for(let i=first;i<=last&&i<rows.length;i++){
        if(rows[i].left<w*.24&&await matches(i,name))return i
      }
      throw Error(wrongScreen)
    }
    const destination=await find('to',origin+1,origin+2)
    const time=await find('time',destination+1,destination+2)
    if(!split(time)||(!split(origin)&&!split(destination)))throw Error(wrongScreen)
    const taxi=await find('taxi',time+1,Math.min(time+4,total-3))
    const fare=await find('fare',taxi+1,total-2)
    const paid=await find('paidAt',total+1,total+5)
    if(!split(paid))throw Error(wrongScreen)
    for(let i=fare+1;i<Math.min(rows.length,paid+3);i++){
      if(i===total||i===paid||rows[i].left>w*.35)continue
      if(conflictingPayment(await label(i)))
        throw Error('결제가 완료된 택시 한 건의 상세 화면을 선택해 주세요.')
    }
    const date=readDate((await read(head,'right')).text)||readDate((await read(head,'right',32)).text)
    const times=readTimes((await read(time,'right')).text)||readTimes((await read(time,'right',32)).text)
    let paidDate='',paidTime=''
    for(const size of [44,32,52]){
      const paidLine=(await read(paid,'right',size)).text
      if(validTime(paidLine.slice(-5)))paidDate=readDate(paidLine.slice(0,-5))
      if(paidDate){paidTime=paidLine.slice(-5);break}
    }
    if(!paidDate)throw Error('결제 일시가 선명하게 보이도록 다시 캡처해 주세요.')
    const midnight=times&&times.start>times.end
    const nextDay=date&&new Date(Date.parse(date)+86400000).toISOString().slice(0,10)
    if(date&&paidDate!==date&&!(midnight&&paidDate===nextDay))
      throw Error('이용일과 결제일이 달라요. 날짜가 모두 보이는 이용 상세 화면인지 확인해 주세요.')
    const place=async(i:number,limit:number)=>{
      const recognize=async(size:number)=>{
        // A masked non-school endpoint can be entirely blank. Keep it unknown.
        let text=split(i)?(await read(i,'right',size)).text:''
        // A wrapped address has no field label on the continuation line.
        // A gap between words must not drop a qualifier such as "맞은편".
        if(limit>i+1)text+=(await read(i+1,'all',size)).text
        return classifyWithNames(text,await aliases)
      }
      const first=await recognize(44),second=await recognize(58)
      if(first.state==='campus'&&second.state==='campus'&&first.label===second.label)return first
      const readings=[first,second]
      if(readings.some(p=>p.state==='campus'||p.state==='near')&&!readings.some(p=>p.state==='outside')){
        for(const size of [32,48]){
          const extra=await recognize(size)
          if(extra.state==='campus'&&readings.some(p=>p.label===extra.label))return extra
          readings.push(extra)
          if(extra.state==='outside'||!readings.some(p=>p.state==='campus'))break
        }
      }
      if(readings.some(p=>p.state==='campus'||p.state==='near'))return {state:'near' as const}
      return first.state==='outside'?first:second
    }
    const from=await place(origin,destination),to=await place(destination,time)
    const amount=[await read(total,'right'),await read(total,'right',38)]
    if(!amount.every(line=>payment([line],[]).amount))amount.push(await read(total,'right',52))
    // On narrow captures the currency glyph can merge with the last digit.
    // Retry the intact payment line before changing the reader to digits only.
    if(!payment(amount,[]).amount)amount.push(await read(total,'right',60))
    await worker.setParameters({tessedit_char_whitelist:'0123456789,.'})
    const digits=[await read(total,'right',32,true),await read(total,'right',54,true)]
    if(!payment(amount,digits).confirmed)digits.push(await read(total,'right',42,true))
    // Do not keep the payment timestamp. Only pass a review flag on discrepancy.
    return {date,start:times?.start||'',end:times?.end||'',origin:from,destination:to,...payment(amount,digits),
      ...(times&&(times.end!==paidTime||Boolean(midnight)!==(date!==paidDate))?{paymentTimeMismatch:true as const}:{})}
  },signal)
  return trip
}

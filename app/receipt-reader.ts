export type OcrBox={x0:number;y0:number;x1:number;y1:number}
export type OcrWord={text:string;confidence:number;bbox:OcrBox}
export type OcrLine=OcrWord&{words:OcrWord[]}
export type OcrBlock={bbox:OcrBox;paragraphs:{lines:OcrLine[]}[]}
export type Reader = {
  recognize(image:string|HTMLCanvasElement,options?:Record<string,unknown>,output?:Record<string,boolean>):Promise<{
    data:{text:string;confidence:number;blocks?:OcrBlock[]|null;tsv?:string|null}
  }>
  setParameters(options:Record<string,string>):Promise<unknown>
  terminate(): Promise<void>
}
type Engine = { createWorker(languages:string, oem:number, options:Record<string,unknown>):Promise<Reader> }

const dir = '/ocr/v6'
let library: Promise<Engine> | undefined
function loadEngine() {
  if (library) return library
  const lib = new Promise<Engine>((resolve,reject)=>{
    const script=document.createElement('script')
    script.src=dir+'/tesseract.min.js'
    script.async=true
    script.onload=()=>{
      const engine=(window as Window & {Tesseract?:Engine}).Tesseract
      if (engine) resolve(engine)
      else reject(new Error('문자 인식 모듈을 찾지 못했습니다.'))
    }
    script.onerror=()=>reject(new Error('문자 인식 모듈을 불러오지 못했습니다.'))
    document.head.appendChild(script)
  })
  library=lib.catch(e=>{library=undefined;throw e})
  return library
}

// Only local, already decoded photos are accepted. Never send document text to a service.
export async function readText(dataUrl:string,signal?:AbortSignal):Promise<string>{
  if (!/^data:image\/(?:jpeg|png|webp);base64,/i.test(dataUrl) || signal?.aborted) throw new Error('이미지를 확인하세요.')
  return withLocalReader(async worker=>(await worker.recognize(dataUrl)).data.text,signal)
}

// The Kakao T reader reuses one local worker across its independent field crops.
export async function withLocalReader<T>(read:(worker:Reader)=>Promise<T>,signal?:AbortSignal,languages='kor+eng'):Promise<T>{
  if(signal?.aborted)throw new Error('판독이 취소됐어요.')
  let worker:Reader|undefined
  let closed=false
  let timer:number|undefined
  let stop:()=>void=()=>{}
  const failure=new Promise<never>((_,reject)=>{
    stop=()=>reject(new Error('자동 판독을 완료하지 못했습니다.'))
    timer=window.setTimeout(stop,30000)
    signal?.addEventListener('abort',stop,{once:true})
  })
  try {
    const engine=await Promise.race([loadEngine(),failure])
    const path=location.origin+dir
    // OEM 1 selects the LSTM model and automatically chooses the SIMD-capable core.
    const init=engine.createWorker(languages,1,{
      workerPath:path+'/worker.min.js',corePath:path,langPath:path,
      workerBlobURL:false,cachePath:'samyook-model-v6',errorHandler:stop,
    })
    void init.then(w=>{if(closed)void w.terminate();else worker=w},stop)
    const active=await Promise.race([init,failure])
    return await Promise.race([read(active),failure])
  } finally {
    closed=true
    window.clearTimeout(timer)
    signal?.removeEventListener('abort',stop)
    if(worker)void worker.terminate()
  }
}

// Low-frequency luminance pattern for triage only. Similar layouts may collide.
export async function receiptHash(dataUrl:string):Promise<string>{
  if(!/^data:image\/(?:jpeg|png|webp);base64,/i.test(dataUrl))return ''
  const image=new Image()
  image.src=dataUrl
  await image.decode()
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=32
  const ctx=canvas.getContext('2d')
  if(!ctx)return ''
  ctx.fillStyle='#fff'
  ctx.fillRect(0,0,32,32)
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(image,0,0,32,32)
  const pixels=ctx.getImageData(0,0,32,32).data
  const gray=Array.from({length:1024},(_,i)=>(pixels[i*4]*.299+pixels[i*4+1]*.587+pixels[i*4+2]*.114))
  if(Math.max(...gray)-Math.min(...gray)<12)return ''
  const cos=Array.from({length:8},(_,u)=>Array.from({length:32},(_,x)=>Math.cos(Math.PI*(2*x+1)*u/64)))
  const coeff=Array.from({length:64},(_,i)=>{
    let sum=0
    for(let j=0;j<1024;j++)sum+=gray[j]*cos[i%8][j%32]*cos[i>>3][j>>5]
    return sum
  })
  const middle=coeff.slice(1).sort((a,b)=>a-b)[31]
  let hash=''
  for(let i=0;i<64;i+=4)hash+=coeff.slice(i,i+4).reduce((v,n)=>v*2+Number(n>middle),0).toString(16)
  return hash
}

export type Reading={hash:string;flags:string[];amounts:number[]}

export function transportLabels(text:string){
 const compact=text.normalize('NFKC').replace(/\s/g,'')
 return {wrongMode:/택시(?:이용상세|운임|요금|정보|영수증)|taxiusagedetails|카카오T택시/i.test(compact),
  railDetected:/KTX/i.test(compact)}
}

export function interpretReceipt(text:string,hash:string):Reading{
  // Keep candidate lists in memory. The claim form can submit one unambiguous amount for review.
  const lines=text.normalize('NFKC').split(/\r?\n/).map(s=>s.replace(/\s+/g,''))
  const compact=lines.join('')
  const flags:string[]=[]
  const done=/결제완료|이용완료|운행완료|하차완료|영수증|이용내역|결제내역|승인번호|승인일시|결제일시|최종결제|receipt|paymentcomplete/i.test(compact)
  if(!compact)flags.push('unreadable')
  else if(/결제실패|결제취소|승인취소|미결제|환불완료|paymentfailed|unpaid|refunded/i.test(compact))flags.push('unpaid')
  else if(!done&&/예상요금|예상금액|예상결제|호출하기|택시호출|호출중|배차중|도착예정|탑승전|예약하기|estimatedfare/i.test(compact))flags.push('estimate')
  else if(!done)flags.push('unclear')
  const amounts=new Set<number>()
  for(const line of lines){
    const costLine=/금액|요금|결제|운임|합계|총액|지불|이용료|fare|total|amount/i.test(line)
    for(const m of line.matchAll(/(?:^|[^\d.,])([₩￦]?)(\d{1,3}(?:[,.]\d{3}){1,2}|\d{2,7})(?![\d,.])(원|KRW)?/gi)){
      if(!m[1]&&!m[3]&&!(costLine&&/[.,]/.test(m[2])))continue
      const n=Number(m[2].replace(/[.,]/g,''))
      if(n>0&&n<=2000000)amounts.add(n)
    }
  }
  if(!amounts.size&&!flags.length)flags.push('unclear')
  return {hash,flags,amounts:[...amounts]}
}

function similar(a:string,b:string){
  if(!a||!b)return false
  let diff=0
  for(let i=0;i<16;i++){
    let v=parseInt(a[i],16)^parseInt(b[i],16)
    while(v){v&=v-1;diff++}
  }
  return diff<=3
}

export function reportsFor(items:Reading[],amount:number){
  if(!items.length)return []
  const duplicate=items.length===2&&similar(items[0].hash,items[1].hash)
  const missing=items.some(i=>!i.amounts.length)
  const matches=missing||amount<=0||items[0].amounts.some(n=>n===amount||(items.length===2&&items[1].amounts.includes(amount-n)))
    ||(items.length===2&&items[1].amounts.includes(amount))
  return items.map(item=>({
    hash:item.hash,
    flags:[...item.flags,...(!matches?['amount']:[]),...(duplicate?['duplicate']:[])],
  }))
}

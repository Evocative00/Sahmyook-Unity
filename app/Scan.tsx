'use client'

import {useEffect,useMemo,useRef,useState} from 'react'
import {ScanLine} from 'lucide-react'
import {suggestedFare} from './application-flow'
import {interpretReceipt,readText,receiptHash,reportsFor,type Reading} from './receipt-reader'

export type ScanReport={hash:string;flags:string[]}
type Props={photos:string[];amount:number;onChange:(reports:ScanReport[],busy:boolean,suggestion:number)=>void}

const messages:Record<string,string>={
  unpaid:'결제 실패·취소 표시가 보여요. 실제 결제가 끝난 영수증인지 확인해 주세요.',
  estimate:'예상 요금 또는 호출 화면으로 보여요. 이용 완료 영수증을 올려 주세요.',
  amount:'사진 속 금액과 입력한 합계가 맞는지 확인해 주세요.',
  unclear:'결제 내역이나 금액이 분명하지 않아 운영진이 직접 확인해요.',
  unreadable:'자동 판독이 어려워 운영진이 직접 확인해요.',
  duplicate:'비슷한 사진이 두 장이에요. 같은 영수증을 두 번 올렸는지 확인해 주세요.',
}

export function Scan({photos,amount,onChange}:Props){
  const [first,second]=photos
  const callback=useRef(onChange)
  const interrupt=useRef<AbortController|null>(null)
  const [readings,setReadings]=useState<Reading[]>([])
  const [progress,setProgress]=useState(0)
  const [running,setRunning]=useState(false)
  const reports=useMemo(()=>reportsFor(readings,amount),[readings,amount])
  useEffect(()=>{callback.current=onChange},[onChange])
  useEffect(()=>{
    const images=[first,second].filter(Boolean)
    setReadings([])
    setProgress(0)
    setRunning(!!images.length)
    if(!images.length)return
    let stale=false
    const ctrl=new AbortController()
    interrupt.current=ctrl
    void (async()=>{
      const scans:Reading[]=[]
      for(const photo of images){
        if(stale)return
        const hash=await receiptHash(photo).catch(()=>'')
        if(stale)return
        setProgress(scans.length+1)
        const text=ctrl.signal.aborted?'':await readText(photo,ctrl.signal).catch(()=>'')
        if(stale)return
        scans.push(interpretReceipt(text,hash))
      }
      setReadings(scans)
      setRunning(false)
    })()
    return()=>{stale=true;ctrl.abort();interrupt.current=null}
  },[first,second])

  const count=Number(!!first)+Number(!!second)
  const busy=count>0&&(running||readings.length!==count)
  useEffect(()=>{callback.current(busy?[]:reports,busy,busy?0:suggestedFare(readings))},[reports,busy,readings])
  if(!count)return null
  const notes=[...new Set(reports.flatMap(r=>r.flags))]
  return <div className="note" role="status" aria-live="polite">
    <ScanLine size={19}/>
    <div>
      {busy?<><b>기기에서 영수증 확인 중 · {progress||1}/{count}</b>
        <p className="small">처음에는 한글·영문 판독 파일을 불러와 잠시 걸릴 수 있어요.</p>
        <button type="button" className="link" style={{paddingLeft:0}} onClick={()=>interrupt.current?.abort()}>자동 판독을 건너뛰고 운영진에게 검토 요청</button></>
      :<><b>{notes.length?'영수증 확인 안내':'영수증 자동 판독 완료'}</b>
        {notes.length?notes.map(key=><p className="small" key={key}>{messages[key]}</p>):
          <p className="small">입력한 금액을 다시 확인해 주세요. 제출 후 운영진이 검토해요.</p>}</>}
    </div>
  </div>
}

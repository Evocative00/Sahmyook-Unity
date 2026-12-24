'use client'

import {useEffect,useId,useRef,useState,type ChangeEvent} from 'react'
import {Camera,Check,Images,RefreshCw,Trash2,X,ZoomIn} from 'lucide-react'
import {photo} from './Ride'
import {ReceiptCompare,ReceiptExamples,ReceiptPrivacy} from './ReceiptGuide'
import {receiptText} from './receipt-guide'
import {fileSize,maxPhotoMB,photoProblem,receiptLimit,receiptTypeNames,receiptTypes} from './receipt-files'
import './receipt-photos.css'

/** `src` is what gets submitted. The name and size describe the file the student picked and stay on this screen. */
export type ReceiptPic={src:string;name:string;size:number}
type Props={
  photos:ReceiptPic[]
  group:boolean
  onChange:(next:ReceiptPic[])=>void
  busy:boolean
  onBusy:(processing:boolean)=>void
  practiceReceipt?:()=>Promise<File>
  /** Coverage reminder for the directions that have an amount. */
  trips?:string
  errorId?:string
}
const accept=receiptTypes.join(',')

function Attached({pic,number,busy,remove,replace}:{pic:ReceiptPic,number:number,busy:boolean,remove:()=>void,replace?:(e:ChangeEvent<HTMLInputElement>)=>void}){
  const preview=useRef<HTMLDialogElement>(null)
  const label='영수증 '+number
  return <li className="receipt-file">
    <img src={pic.src} alt=""/>
    <div className="receipt-meta">
      <b>{pic.name}</b>
      <span>{fileSize(pic.size)}</span>
      <span className="ready"><Check size={15} aria-hidden="true"/>첨부 준비 완료</span>
    </div>
    <div className="receipt-actions">
      <button type="button" className="receipt-zoom" aria-label={label+' 크게 보기'} aria-haspopup="dialog" onClick={()=>preview.current?.showModal()}><ZoomIn size={16} aria-hidden="true"/>크게 보기</button>
      {replace&&<label><RefreshCw size={16} aria-hidden="true"/>변경
        <input type="file" accept={accept} disabled={busy} aria-label={label+' 변경'} onChange={replace}/></label>}
      <button type="button" className="danger" disabled={busy} aria-label={label+' 삭제'} onClick={remove}><Trash2 size={16} aria-hidden="true"/>삭제</button>
    </div>
    <dialog ref={preview} aria-label={label+' 미리보기'} className="receipt-dialog">
      <div className="row"><strong>{label}</strong>
        <button type="button" onClick={()=>preview.current?.close()}><X size={18} aria-hidden="true"/>닫기</button>
      </div>
      <p>개인정보가 가려졌는지, 날짜와 결제 금액이 보이는지 확인해 주세요.</p>
      <img src={pic.src} alt={label+' 사진'}/>
    </dialog>
  </li>
}

export function ReceiptPhotos({photos,group,onChange,busy,onBusy,practiceReceipt,trips,errorId}:Props){
  const [errors,setErrors]=useState<string[]>([])
  const hint=useId()
  const area=useRef<HTMLDivElement>(null)
  const version=useRef(0)
  const limit=practiceReceipt?1:receiptLimit(group)
  const remaining=limit-photos.length
  const title=group?'공동 택시 영수증':'영수증 사진'

  // 신청 유형이 바뀌거나 사진을 비우면 이전에 시작한 변환 결과는 버립니다.
  useEffect(()=>()=>{version.current++},[group,photos])

  /** Good pictures are kept even when another one fails. `at` replaces one attached picture. */
  async function select(e?:ChangeEvent<HTMLInputElement>,at=-1){
    const files=Array.from(e?.currentTarget.files||[])
    // Clearing the field lets the same file be picked again after it was removed.
    if(e)e.currentTarget.value=''
    if((!files.length&&!practiceReceipt)||busy)return
    const room=at<0?remaining:1
    if(files.length>room){
      setErrors(['영수증은 최대 '+limit+'장까지 첨부할 수 있어요. '+room+'장만 선택해 주세요.'])
      return
    }
    const current=++version.current
    setErrors([])
    onBusy(true)
    try{
      const next=[...photos],problems:string[]=[]
      if(practiceReceipt)files.push(await practiceReceipt())
      for(const file of files){
        const problem=(text:string)=>problems.push(files.length>1?file.name+': '+text:text)
        try{
          const src=await photo(file)
          if(current!==version.current)return
          if(next.some((p,i)=>i!==at&&p.src===src)){problem('같은 영수증 사진은 한 번만 첨부해 주세요.');continue}
          const pic={src,name:file.name,size:file.size}
          if(at<0)next.push(pic)
          else next[at]=pic
        }catch(err){
          if(current!==version.current)return
          const kind=(err as Error).cause
          problem(kind==='empty'||kind==='large'||kind==='open'||kind==='result'?photoProblem(kind,file):'사진을 열 수 없어요. 다시 선택해 주세요.')
        }
      }
      setErrors(problems)
      if(next.length!==photos.length||next.some((p,i)=>p!==photos[i]))onChange(next)
    }catch{
      if(current===version.current)setErrors(['사진을 열 수 없어요. 다시 선택해 주세요.'])
    }finally{
      onBusy(false)
    }
  }
  function remove(at:number){
    setErrors([])
    onChange(photos.filter((_,n)=>n!==at))
    area.current?.focus({preventScroll:true})
  }
  const described=errorId?hint+' '+errorId:hint

  return <div role="group" aria-label={title} className="receipt-photos" ref={area} tabIndex={-1}>
    <div className="row">
      <h3>{title}<span className="need">필수</span></h3>
      <span role="status">{busy?'사진 처리 중…':photos.length+' / '+limit+'장'}</span>
    </div>
    {practiceReceipt?<p id={hint}>연습에서는 귀갓길 택시비 예시만 첨부할 수 있어요.</p>:<>
      <div id={hint} className="receipt-lead">
        <p><b>{receiptText.prepare}</b></p>
        <p>{receiptText.hide}</p>
      </div>
      <div className="receipt-help">
        <details><summary>영수증 제출 예시 보기</summary><div><ReceiptExamples/><h4>이렇게 준비해 주세요</h4><ReceiptCompare/></div></details>
        <details><summary>개인정보 가리는 방법</summary><div><ReceiptPrivacy/></div></details>
      </div>
      {trips&&<p>{trips}</p>}</>}
    {photos.length>0&&<ul className="receipt-files">
      {photos.map((pic,i)=><Attached key={i} pic={pic} number={i+1} busy={busy} remove={()=>remove(i)}
        replace={practiceReceipt?undefined:e=>void select(e,i)}/>)}
    </ul>}
    {remaining>0&&(practiceReceipt?<button type="button" className="btn practice-sample" disabled={busy} onClick={()=>void select()}><Images size={20} aria-hidden="true"/>예시 영수증 첨부 · 12,300원</button>
    :<><div className="receipt-choices">
      <label><Camera size={20} aria-hidden="true"/>직접 촬영
        <input type="file" capture="environment" accept="image/*" disabled={busy} aria-describedby={described} onChange={e=>void select(e)}/>
      </label>
      <label><Images size={20} aria-hidden="true"/>{photos.length?'사진 추가':'사진 선택'}
        <input type="file" accept={accept} multiple={remaining>1} disabled={busy} aria-describedby={described} onChange={e=>void select(e)}/>
      </label>
    </div>
    <p className="receipt-limits">{receiptTypeNames} · 한 장당 {maxPhotoMB}MB 이하 · 최대 {limit}장{limit>1&&<><br/>같은 사진은 한 번만 첨부할 수 있어요.</>}</p></>)}
    {errors.length>0&&<div role="alert">{errors.map((text,i)=><p key={i} className="error">{text}</p>)}</div>}
  </div>
}

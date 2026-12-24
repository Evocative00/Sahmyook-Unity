'use client'

import {useEffect,useId,useRef,useState,type ChangeEvent} from 'react'
import {Camera,Images,Trash2,X,ZoomIn} from 'lucide-react'
import {photo} from './Ride'
import './receipt-photos.css'

type Props={
  photos:string[]
  group:boolean
  onChange:(next:string[])=>void
  busy:boolean
  onBusy:(processing:boolean)=>void
  practiceReceipt?:()=>Promise<File>
}

function Thumbnail({src,number,busy,remove}:{src:string,number:number,busy:boolean,remove:()=>void}){
  const preview=useRef<HTMLDialogElement>(null)
  const label='영수증 '+number
  return <div className="receipt-tile">
    <button type="button" className="receipt-zoom" aria-label={label+' 크게 보기'} aria-haspopup="dialog" onClick={()=>preview.current?.showModal()}>
      <img src={src} alt=""/><ZoomIn size={18} aria-hidden="true"/>
    </button>
    <button type="button" disabled={busy} aria-label={label+' 삭제'} onClick={remove}>
      <Trash2 size={16} aria-hidden="true"/>삭제
    </button>
    <dialog ref={preview} aria-label={label+' 미리보기'} className="receipt-dialog">
      <div className="row"><strong>{label}</strong>
        <button type="button" onClick={()=>preview.current?.close()}><X size={18} aria-hidden="true"/>닫기</button>
      </div>
      <img src={src} alt={label+' 사진'}/>
    </dialog>
  </div>
}

export function ReceiptPhotos({photos,group,onChange,busy,onBusy,practiceReceipt}:Props){
  const [error,setError]=useState('')
  const hint=useId()
  const version=useRef(0)
  const limit=group||practiceReceipt?1:2
  const remaining=limit-photos.length
  const title=group?'공동 택시 영수증':'영수증 사진'

  // 신청 유형이 바뀌거나 사진을 비우면 이전에 시작한 변환 결과는 버립니다.
  useEffect(()=>{
    setError('')
    return ()=>{version.current++}
  },[group,photos])

  async function select(e?:ChangeEvent<HTMLInputElement>){
    const files=Array.from(e?.currentTarget.files||[])
    if(e)e.currentTarget.value=''
    if((!files.length&&!practiceReceipt)||busy)return
    if(files.length>remaining){
      setError('영수증은 최대 '+limit+'장까지 첨부할 수 있어요. '+remaining+'장만 선택해 주세요.')
      return
    }
    const current=++version.current
    setError('')
    onBusy(true)
    try{
      const next=[...photos]
      if(practiceReceipt)files.push(await practiceReceipt())
      for(const file of files){
        const picture=await photo(file)
        if(current!==version.current)return
        if(next.includes(picture)){
          setError('같은 영수증 사진은 한 번만 첨부해 주세요.')
          return
        }
        next.push(picture)
      }
      onChange(next)
    }catch(err){
      if(current===version.current)setError(err instanceof Error?err.message:'사진을 열 수 없어요. 다시 선택해 주세요.')
    }finally{
      onBusy(false)
    }
  }

  return <div role="group" aria-label={title} className="receipt-photos">
    <div className="row">
      <strong>{title}</strong>
      <span role="status">{busy?'사진 처리 중…':photos.length+' / '+limit+'장'}</span>
    </div>
    <p id={hint}>{practiceReceipt?'연습에서는 귀갓길 택시비 예시만 첨부할 수 있어요.':'날짜·시간·교통수단·결제액만 남기고 주소와 카드번호는 미리 가려 주세요. 같은 사진은 한 번만 올려 주세요.'}</p>
    {remaining>0&&(practiceReceipt?<button type="button" className="btn practice-sample" disabled={busy} onClick={()=>void select()}><Images size={20} aria-hidden="true"/>예시 영수증 첨부 · 12,300원</button>
    :<div className="receipt-choices">
      <label><Camera size={20} aria-hidden="true"/>직접 촬영
        <input type="file" capture="environment" accept="image/*" disabled={busy} aria-describedby={hint} onChange={select}/>
      </label>
      <label><Images size={20} aria-hidden="true"/>사진 선택
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple={remaining>1} disabled={busy} aria-describedby={hint} onChange={select}/>
      </label>
    </div>)}
    {error&&<p role="alert" className="error">{error}</p>}
    {photos.length>0&&<div className="receipt-tiles">
      {photos.map((src,i)=><Thumbnail key={i} src={src} number={i+1} busy={busy}
        remove={()=>onChange(photos.filter((_,n)=>n!==i))}/>)}
    </div>}
  </div>
}

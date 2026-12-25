'use client'

import {useEffect,useId,useRef,useState,type ReactNode,type ChangeEvent} from 'react'
import {Camera,Check,Images,RefreshCw,Trash2,X,ZoomIn} from 'lucide-react'
import type {Direction} from './kakao-rules'
import {photo} from './Ride'
import {ReceiptGuide} from './ReceiptGuide'
import {type ReceiptPic,readReceipts,fileSize,maxPhotoMB,receiptLimit,receiptTypeNames,receiptTypes} from './receipt-files'
import './receipt-photos.css'

type Props={
  photos:ReceiptPic[]
  group:boolean
  onChange:(next:ReceiptPic[])=>void
  busy:boolean
  onBusy:(processing:boolean)=>void
  taxiDirection:Direction
  eventDate:string
  both:boolean
  result:(direction:Direction,index:number)=>ReactNode
  practiceReceipt?:()=>Promise<File>
}
const accept=receiptTypes.join(',')

function Attached({pic,number,busy,remove,replace,children}:{children:ReactNode;pic:ReceiptPic,number:number,busy:boolean,remove:()=>void,replace?:(e:ChangeEvent<HTMLInputElement>)=>void}){
  const preview=useRef<HTMLDialogElement>(null)
  const label='영수증 '+number
  const open=()=>preview.current?.showModal()
  return <li className="receipt-file">
    <button type="button" className="receipt-thumbnail" aria-label={label+' 사진 확대'} aria-haspopup="dialog" onClick={open}>
      <img src={pic.src} alt=""/>
    </button>
    <div className="receipt-meta">
      <b>{pic.name}</b>
      <span>{fileSize(pic.size)}</span>
      <span className="ready"><Check size={15} aria-hidden="true"/>첨부 준비 완료</span>
    </div>
    <div className="receipt-actions">
      <button type="button" className="receipt-zoom" aria-label={label+' 크게 보기'} aria-haspopup="dialog" onClick={open}><ZoomIn size={16} aria-hidden="true"/>크게 보기</button>
      {replace&&<label><RefreshCw size={16} aria-hidden="true"/>변경
        <input type="file" accept={accept} disabled={busy} aria-label={label+' 변경'} onChange={replace}/></label>}
      <button type="button" className="danger" disabled={busy} aria-label={label+' 삭제'} onClick={remove}><Trash2 size={16} aria-hidden="true"/>삭제</button>
    </div>
    {children}
    <dialog ref={preview} aria-label={label+' 미리보기'} className="receipt-dialog">
      <div className="row"><strong>{label}</strong>
        <button type="button" onClick={()=>preview.current?.close()}><X size={18} aria-hidden="true"/>닫기</button>
      </div>
      <p>개인정보가 가려졌는지, 날짜와 결제 금액이 보이는지 확인해 주세요.</p>
      <img src={pic.src} alt={label+' 사진'}/>
    </dialog>
  </li>
}

export function ReceiptPhotos({photos,group,onChange,busy,onBusy,practiceReceipt,taxiDirection,eventDate,both,result}:Props){
  const [mode,pick]=useState<'other'|'kakao'>(group?'kakao':'other')
  const taxi=mode==='kakao'&&!practiceReceipt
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
    const room=at<0&&!taxi?remaining:1
    if(files.length>room){
      setErrors(['영수증은 최대 '+limit+'장까지 첨부할 수 있어요. '+room+'장만 선택해 주세요.'])
      return
    }
    const current=++version.current
    setErrors([])
    onBusy(true)
    try{
      if(practiceReceipt)files.push(await practiceReceipt())
      const {next,problems}=await readReceipts(photos,files,at,photo,taxi?taxiDirection:undefined)
      if(current!==version.current)return
      setErrors(problems)
      if(next!==photos)onChange(next)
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

  return <div role="group" aria-label={title} className="receipt-photos" ref={area} tabIndex={-1}>
    <div className="row">
      <h3>{title}<span className="fare-required">필수</span></h3>
      <span role="status">{busy?'사진 처리 중…':photos.length+' / '+limit+'장'}</span>
    </div>
    {!practiceReceipt&&!group&&!photos.length&&<p className="receipt-policy">택시비는 카카오 T ‘택시 이용 상세’ 캡처만 받습니다.</p>}
    {photos.length>0&&<ul className="receipt-files">
      {photos.map((pic,i)=><Attached key={i} pic={pic} number={i+1} busy={busy} remove={()=>remove(i)}
        replace={practiceReceipt?undefined:e=>void select(e,i)}>
        {pic.taxi&&<div className="taxi-evidence">
          {both?<div className="receipt-types" role="group" aria-label={'카카오 T 영수증 '+(i+1)+' 이동 방향'}>
            {(['inbound','outbound'] as const).map(dir=><button key={dir} type="button" disabled={busy}
             aria-pressed={pic.taxi!.direction===dir} onClick={()=>{
              if(dir!==pic.taxi!.direction)onChange(photos.map((p,j)=>i===j?{...p,taxi:{file:pic.taxi!.file,direction:dir}}:p))
             }}>{dir==='inbound'?'오는 길':'귀갓길'}</button>)}
          </div>:<b className="small">카카오 T · {pic.taxi.direction==='inbound'?'오는 길':'귀갓길'}</b>}
          {result(pic.taxi.direction,i)}
        </div>}
      </Attached>)}
    </ul>}
    {remaining>0&&(practiceReceipt?<button type="button" className="btn practice-sample" disabled={busy} onClick={()=>void select()}><Images size={20} aria-hidden="true"/>예시 영수증 첨부 · 12,300원</button>
    :<>
      {photos.length>0&&<b className="small">영수증 한 장 더 추가하기 (선택)</b>}
      {!group&&<div className="receipt-types" role="group" aria-label={photos.length?'추가할 영수증 종류':'영수증 종류'}>
        {(['other','kakao'] as const).map(k=><button type="button" key={k} disabled={busy} aria-pressed={k===mode}
         onClick={()=>{pick(k);setErrors([])}}>{k==='other'?'버스·지하철·철도':'카카오 T 택시'}</button>)}
      </div>}
      <p id={hint}>{taxi?<>{group&&<b>카카오 T ‘택시 이용 상세’ 캡처만 받습니다.<br/></b>}
       {group?'출발지의 학교명':both?'학교명':taxiDirection==='inbound'?'도착지의 학교명':'출발지의 학교명'}과 이용 일시, 결제 금액을 남겨 주세요.<br/>집 주소, 기사명, 차량·카드번호는 가려 주세요.</>
       :<>날짜·시간·교통수단·결제액이 보이게 해 주세요.<br/>이름, 상세 주소, 카드번호는 가려 주세요.</>}</p>
      <div className={'receipt-choices'+(taxi?' taxi-picker':'')}>
       {!taxi&&<label><Camera size={20} aria-hidden="true"/>직접 촬영
        <input type="file" capture="environment" accept="image/*" disabled={busy} aria-describedby={hint} onChange={e=>void select(e)}/>
       </label>}
       <label><Images size={20} aria-hidden="true"/>{taxi?photos.length?'카카오 T 캡처 추가':'카카오 T 캡처 선택':photos.length?'사진 추가':'사진 선택'}
        <input type="file" accept={accept} multiple={!taxi&&remaining>1} disabled={busy} aria-describedby={hint} onChange={e=>void select(e)}/>
       </label>
      </div>
    </>)}
    {errors.length>0&&<div role="alert">{errors.map((text,i)=><p key={i} className="error">{text}</p>)}</div>}
    {!practiceReceipt&&<>
      <ReceiptGuide group={group} eventDate={eventDate}/>
      <p className="receipt-limits">{receiptTypeNames} · 장당 {maxPhotoMB}MB 이하 · 최대 {limit}장</p>
    </>}
  </div>
}

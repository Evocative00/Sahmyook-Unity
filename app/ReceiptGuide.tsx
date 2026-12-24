'use client'

import {useRef,useState} from 'react'
import {Check,EyeOff,X,ZoomIn} from 'lucide-react'
import {hideInfo,keepInfo,maskSteps,receiptMistakes,receiptSamples,receiptText,sampleDate,sampleTime,type ReceiptSample} from './receipt-guide'
import './guide.css'
import './receipt-photos.css'
import './receipt-guide.css'

const Mask=({children='가림'}:{children?:string})=><b className="rx-mask">{children}</b>

function Sample({s}:{s:ReceiptSample}){
 const kept=[['이용 날짜',sampleDate],['이용 시간',sampleTime],['교통수단',s.way],['실제 결제 금액',s.amount]]
 return <figure className="rx-card">
  <figcaption><span className="rx-tag">제출 예시</span><b>{s.title}</b></figcaption>
  <div className="rx-keep">
   <p><Check aria-hidden="true"/>{receiptText.keepTitle}</p>
   <dl>{kept.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  </div>
  <div className="rx-hide">
   <p><EyeOff aria-hidden="true"/>{receiptText.hideTitle}</p>
   <dl>{s.hidden.map(k=><div key={k}><dt>{k}</dt><dd><Mask/></dd></div>)}
    {s.others&&<div className="rx-others"><dt>다른 날짜의 이용 내역</dt><dd><Mask>관련 없는 거래 가림</Mask></dd></div>}
    {s.code&&<div><dt>{s.code}</dt><dd><b className="rx-mask rx-code">가림</b></dd></div>}</dl>
  </div>
  <p className="rx-stamp">{receiptText.notProof}</p>
 </figure>
}
/** One sample at a time. Choosing a tab only changes this view, never the application. */
export function ReceiptExamples(){
 const [id,pick]=useState(receiptSamples[0].id)
 const dialog=useRef<HTMLDialogElement>(null)
 const s=receiptSamples.find(x=>x.id===id)!
 return <div className="rx-examples">
  <div className="faq-filter" role="group" aria-label="교통수단별 영수증 예시">
   {receiptSamples.map(x=><button key={x.id} type="button" aria-pressed={x.id===id} onClick={()=>pick(x.id)}>{x.tab}</button>)}
  </div>
  <Sample s={s}/>
  <button type="button" className="btn soft" aria-haspopup="dialog" onClick={()=>dialog.current?.showModal()}><ZoomIn aria-hidden="true"/>예시 크게 보기</button>
  <p className="rx-note">{receiptText.reviewed}</p>
  <dialog ref={dialog} className="receipt-dialog rx-large" aria-label={s.tab+' 영수증 제출 예시'}>
   <div className="row"><strong>{s.tab} 제출 예시</strong>
    <button type="button" onClick={()=>dialog.current?.close()}><X size={18} aria-hidden="true"/>닫기</button></div>
   <Sample s={s}/>
  </dialog>
 </div>
}
export function ReceiptPrivacy(){
 return <div className="rx-privacy">
  <div className="rx-lists">
   <div className="keep"><h4><Check aria-hidden="true"/>{receiptText.keepTitle}</h4><ul>{keepInfo.map(t=><li key={t}>{t}</li>)}</ul></div>
   <div><h4><EyeOff aria-hidden="true"/>{receiptText.hideTitle}</h4><ul>{hideInfo.map(t=><li key={t}>{t}</li>)}</ul></div>
  </div>
  <p>{receiptText.readable}</p>
  <div className="rx-how"><h4>개인정보를 가리는 방법</h4><ol>{maskSteps.map(t=><li key={t}>{t}</li>)}</ol></div>
 </div>
}
export function ReceiptCompare(){
 const s=receiptSamples[0]
 return <div className="rx-compare">
  <figure className="rx-card good"><figcaption><Check aria-hidden="true"/><b>올바른 예시</b></figcaption>
   <dl>{[['이용 날짜',sampleDate],['교통수단',s.way],['결제 금액',s.amount]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
    {['이름','다른 거래'].map(k=><div key={k}><dt>{k}</dt><dd><Mask/></dd></div>)}</dl>
   <p>필요한 정보는 보이고 개인정보는 가려져 있어요.</p>
  </figure>
  <figure className="rx-card bad"><figcaption><X aria-hidden="true"/><b>잘못된 예시</b></figcaption>
   <dl>{receiptMistakes.map(m=><div key={m.label}><dt>{m.label}</dt><dd>{m.value||<Mask/>}</dd><dd className="rx-problem">{m.problem}</dd></div>)}</dl>
  </figure>
 </div>
}

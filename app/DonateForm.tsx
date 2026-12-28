'use client'

import {useRef, useState, type FormEvent} from 'react'
import {ChevronDown, Heart, Info} from 'lucide-react'
import {Agree, Field, Result, type Run} from './Ride'
import {privacy, won, type Dashboard} from './data'
import {donationPolicy,pendingReceiptLimit} from './donation-policy'
import {transferMinutes} from './transfer-policy'
import './donate-form.css'

const amounts = [5000, 10000, 20000, 50000]
const cheers = ['조심히 들어가요!', '오늘도 고생했어요!']

export function donationStatus(d:Dashboard){
 const exempt=d.pendingReceiptExempt===true
 const {pending,blocked}=donationPolicy(d.giving,exempt)
 const pendingLabel='수령 확인 대기 '+pending+'건'+(exempt?'':' · 최대 '+pendingReceiptLimit+'건')
 const reason=blocked==='hold'?'신고 처리 중에는 새 후원을 연결할 수 없어요. 내역에서 해당 신고를 확인해 주세요.'
  :blocked==='overdue'?'송금 제한시간이 끝난 후원이 있어요. 후원 내역에서 송금 여부를 먼저 알려 주세요. 추가로 송금하지 마세요.'
  :blocked==='active'?'진행 중인 후원이 있어요. 후원 내역에서 최신 상태를 확인해 주세요. 이미 이체했다면 다시 송금하지 마세요.'
  :blocked==='limit'?'수령 확인 대기는 최대 '+pendingReceiptLimit+'건이에요. 수령 확인이나 미확인 마감으로 대기 건수가 줄면 다시 후원할 수 있어요.'
  :!d.config.funding?'현재 후원 연결을 받고 있지 않습니다.'
  :!d.stats.waiting?'대기 중인 신청이 없습니다.'
  :d.instantWaiting===0&&!d.fundingImpact?.confirmAmount?'남은 금액은 현재 연결 대기 중이에요. 후원 가능한 신청이 생기면 여기에 표시돼요.':''
 return {pending,pendingLabel,blocked,reason}
}

export function DonateForm({data:d,run,practiceLimit}:{data:Dashboard,run:Run,practiceLimit?:number}){
 const practice=practiceLimit!==undefined
 const [limit,setLimit]=useState(practice?String(practiceLimit):'')
 const canConfirm=!practice&&(d.fundingImpact?.confirmAmount??0)>0
 const canInstant=practice||d.instantWaiting!==0
 const [mode,choose]=useState<'instant'|'confirm'>(canInstant?'instant':'confirm')
 const confirmOnly=canConfirm&&(!canInstant||mode==='confirm')
 const [split,setSplit]=useState(false)
 const [cheer,setCheer]=useState('')
 const message=useRef<HTMLDetailsElement>(null)
 const submitting=useRef(false)
 const invalidCheer=/(https?:|www\.|@|\d[\d .-]{5,}\d)/i.test(cheer)
 const {pending,pendingLabel,blocked,reason}=donationStatus(d)
 if(practice&&(reason||pending))return null
 if(reason)return blocked||pending?<Result link="me" label="후원 내역 확인">{reason}</Result>
  :<Result link="guide" label="후원 방법 보기">{reason}</Result>

 const min=split?1000:1
 const max=Number(limit)
 const valid=Number.isInteger(max)&&max>=min&&max<=1000000

 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(submitting.current)return
  if(invalidCheer&&message.current){
   message.current.open=true
   message.current.querySelector('input')?.focus()
   return
  }
  const form=new FormData(e.currentTarget)
  const consent=form.getAll('consent').length===2
  const directConsent=!practice&&!confirmOnly&&form.has('directConsent')
  const confirmConsent=confirmOnly&&form.has('confirmConsent')
  if(!valid||!consent||invalidCheer||(!practice&&!directConsent&&!confirmConsent))return
  submitting.current=true
  try{
   await run('match',{configRev:d.config.rev,matchVersion:d.matchVersion,max,split,sender:form.get('sender'),cheer,consent,...(confirmConsent?{confirmOnly:true,confirmConsent}:directConsent?{directConsent,instantOnly:true}:{})},
    confirmOnly?'학생 확인을 요청했어요. 후원 내역에서 계좌 제공 여부를 확인해 주세요.':practice?'새 후원 한 건을 연결했어요. 학생의 동의를 기다려 주세요.':'새 후원 한 건을 연결했어요. 내역에서 다음 단계를 확인해 주세요.','me')
  }finally{submitting.current=false}
 }

 return <form className="box donate-form" onSubmit={submit}>
  {pending>0&&<div className="donate-notice" role="status">
   <Heart size={18} aria-hidden="true"/>
   <p><b>{pendingLabel}</b><br/>
    수령 확인을 기다리는 동안 다른 학생을 후원할 수 있어요. 이전 건에는 다시 송금하지 마세요.</p>
  </div>}
  {canConfirm&&canInstant&&<div className="tabs dual" role="group" aria-label="계좌 확인 방식">
   <button type="button" aria-pressed={!confirmOnly} onClick={()=>choose('instant')}>바로 송금</button>
   <button type="button" aria-pressed={confirmOnly} onClick={()=>choose('confirm')}>학생 확인 후 후원</button>
  </div>}
  {confirmOnly&&<div className="donate-notice" role="status">
   <Info size={18} aria-hidden="true"/>
   <p><b>학생 확인 후 후원</b><br/>학생이 연결 후 {d.config.responseMinutes}분 안에 계좌를 입력하고 제공에 동의하면 마이페이지의 후원 내역에서 계좌를 볼 수 있어요. 기한 안에 동의하지 않으면 연결이 자동 해제돼요.</p>
  </div>}
  <div className="row">
   <h2><label htmlFor="donate-limit">후원 가능 한도</label></h2>
   {confirmOnly?<span className="tag">학생 확인 후 {won(d.fundingImpact!.confirmAmount)}</span>
    :<span className="tag">{practice?'대기':'바로 송금 가능'} {(d.instantWaiting??d.stats.waiting).toLocaleString('ko-KR')}건</span>}
  </div>
  <div className="donate-amount">
   <input type="number" id="donate-limit" inputMode="numeric" min={min} max={1000000} required
    value={limit} onChange={e=>setLimit(e.target.value)} placeholder="직접 입력" autoComplete="off"
    aria-label="후원 가능 한도 (원)" aria-describedby="donate-rule"/>
   <b aria-hidden="true">원</b>
  </div>
  <div className="donate-presets" role="group" aria-label="후원 한도 바로 선택">
   {amounts.map(v=><button type="button" key={v} aria-pressed={max===v} aria-label={won(v)}
    onClick={()=>setLimit(String(v))}>{v===5000?'5천':v/10000+'만'} 원</button>)}
  </div>
  {!practice&&<p className="donate-limit-help">한도보다 적은 금액이 연결될 수 있어요. <b>연결 후 표시되는 금액만</b> 송금해 주세요.</p>}
  <div className="tabs dual" role="group" aria-label="후원 방식">
   <button type="button" aria-pressed={!split} onClick={()=>setSplit(false)}>잔액 전액 후원</button>
   <button type="button" aria-pressed={split} onClick={()=>setSplit(true)}>분할 후원</button>
  </div>
  <p id="donate-rule" className="small" aria-live="polite">
   {limit&&!valid?<strong className="error">{won(min)}~1,000,000원 사이의 정수를 입력하세요.</strong>
   :split?'1,000원부터 나눠서 후원해요. 잔액이 한도보다 작으면 남은 금액만 연결돼요.'
    :'한도 안에서 남은 교통비 전액을 후원해요. 일부 금액만 후원하려면 ‘분할 후원’을 선택하세요.'}
   {' '}{!practice&&d.giving.length>0?'본인 신청과 이미 후원한 신청은 제외해요.':'본인 신청은 제외해요.'} 조건에 맞는 한 건을 접수순으로 연결해요.
  </p>

  <Field label="입금자 표시명">
   <input name="sender" required maxLength={12} minLength={2} autoComplete="off" placeholder="한글·영문·숫자 2~12자" defaultValue={practice?'연습후원':undefined}
    onChange={e=>{
     const name=e.currentTarget.value.trim()
     e.currentTarget.setCustomValidity(/^[가-힣A-Za-z0-9 ]{2,12}$/.test(name)?'':'표시명은 한글, 영문, 숫자 2~12자로 입력하세요.')
    }}/>
  </Field>
  <details className="donate-message" ref={message}>
   <summary><Heart size={18} aria-hidden="true"/>응원 한마디 <span>선택</span><ChevronDown size={18} aria-hidden="true"/></summary>
   <div className="donate-presets" role="group" aria-label="응원 문구 선택">
    {cheers.map(value=><button key={value} type="button" aria-pressed={value===cheer}
     onClick={()=>setCheer(cheer===value?'':value)}>{value}</button>)}
   </div>
   <input name="cheer" aria-label="학생에게 보내는 응원" placeholder="직접 작성 또는 수정" maxLength={100}
    value={cheer} onChange={e=>setCheer(e.target.value)} aria-describedby="donate-cheer-guide" aria-invalid={invalidCheer}/>
   <p className="small" id="donate-cheer-guide" aria-live="polite">
    {invalidCheer?<strong className="error">연락처·계좌·링크를 지워 주세요.</strong>:'연결된 학생에게만 전달돼요. 연락처·계좌·링크 없이 100자 이내로 써 주세요.'}
   </p>
  </details>
  {cheer.trim()&&<p className="donate-preview">{invalidCheer?<strong className="error">응원에서 연락처·계좌·링크를 지워 주세요.</strong>:'보낼 응원 · '+cheer}</p>}

  {practice?<><div className="donate-notice"><Info size={18} aria-hidden="true"/><p>실제 송금 없이 연결을 연습합니다. 표시명과 응원에 개인정보를 쓰지 마세요.</p></div>
   <Agree>가상 후원 내역을 연습 화면에 저장하는 데 동의합니다.</Agree>
   <Agree>연습용 표시명을 가상 학생에게 보여 주는 데 동의합니다.</Agree></>
  :<><div className="donate-notice">
   <Info size={18} aria-hidden="true"/>
   <p>{confirmOnly?<b>학생이 동의하면 후원 내역에서 송금액을 확인하고 계좌를 열어 주세요.</b>:<>한도와 송금액이 같으면 계좌가 바로 열려요. <b>금액이 다르면 송금액을 먼저 확인해 주세요.</b></>}<br/>
    계좌는 60초 후 숨겨지고 다시 볼 수 있어요. 처음 열린 후 <b>{transferMinutes}분 안에</b> 은행 앱에서 직접 한 번만 송금하고 ‘보냈어요’를 눌러 주세요.</p>
  </div>
  <details><summary>개인정보 처리 안내</summary><p className="small">{privacy}</p></details>
  <Agree>{d.mail.verified?'개인정보 처리와 회원 계정에 후원 내역을 저장하는 데 동의합니다. 비회원 후원은 로그아웃 후 이용하세요.':'비회원 후원을 위한 개인정보 처리와 이 브라우저에 개인 조회키를 저장하는 데 동의합니다.'}</Agree>
  <Agree>입금 확인을 위해 처리 종료 시까지 연결된 학생 한 명에게 표시명{d.enrollment.state==='alumni'&&'과 동문 인증 여부'}{d.enrollment.state==='alumni'?'를':'을'} 제공하는 데 동의합니다. 거부하면 연결할 수 없습니다.</Agree>
  <label className="agree" key={confirmOnly?'confirm':'instant'}>
   <input type="checkbox" name={confirmOnly?'confirmConsent':'directConsent'} required autoComplete="off"/>
   <span>{confirmOnly?'학생이 이 후원에 동의할 때까지 기다리며, 기한이 지나면 연결이 해제됨을 확인했습니다.':'학생이 즉시 제공에 동의한 범위에서만 연결 즉시 계좌를 확인할 수 있습니다.'} 은행·예금주·계좌번호는 이번 송금에만 사용하고 저장·공유하지 않겠습니다. 복사한 정보는 송금 즉시, 송금하지 못해도 처음 확인한 뒤 {transferMinutes}분 안에 삭제하겠습니다.</span>
  </label>
  </>}
  <button type="submit" className="btn main">
   {practice?'후원 연결 요청':confirmOnly?'학생 확인 후 후원 요청':'학생 연결하고 송금액 확인하기'}
  </button>
 </form>
}

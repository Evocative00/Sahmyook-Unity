'use client'

import {useRef, useState, type FormEvent} from 'react'
import {ChevronDown, ChevronRight, Heart, Info} from 'lucide-react'
import {Agree, Field, Result, type Run} from './Ride'
import {ActButton} from './Busy'
import {won, type Dashboard} from './data'
import {noTaxReceipt} from './policy'
import {PrivacyText} from './PrivacyText'
import {closedIntake} from './event-status'
import {donationPolicy,pendingReceiptLimit} from './donation-policy'
import './donate-form.css'

const amounts = [5000, 10000, 20000, 50000]
const cheers = ['조심히 들어가요!', '오늘도 고생했어요!']

const closedReason={
 before:'아직 후원 접수가 시작되지 않았어요. 후원 방법을 미리 확인하고 학생들의 발걸음에 함께해 주세요.',
 ended:'이번 학생총회 교통비 후원 접수가 종료되었습니다. 함께해 주신 모든 분께 감사드립니다.',
 unknown:'현재 새로운 후원 연결을 받고 있지 않아요. 후원 방법은 아래에서 확인할 수 있어요.'
}
const steps=[
 ['후원 한도 설정','후원 가능한 금액을 정해요.'],
 ['학생과 연결','운영진의 검토를 마친 교통비 신청과 연결돼요.'],
 ['학생 동의','학생이 동의하면 송금 정보를 확인할 수 있어요.'],
 ['직접 송금','은행 앱에서 받는 분과 금액을 확인한 후 송금해요.'],
 ['수령 확인','학생이 실제 입금 내역을 확인하면 후원이 완료돼요.'],
]

export function donationStatus(d:Dashboard){
 const {pending,blocked}=donationPolicy(d.giving)
 const reason=blocked==='hold'?'신고 처리 중에는 새 후원을 연결할 수 없어요. 내역에서 해당 신고를 확인해 주세요.'
  :blocked==='active'?'학생 동의나 송금을 기다리는 후원이 있어요. 먼저 내역에서 이 연결을 확인해 주세요.'
  :blocked==='limit'?'수령 확인 대기는 최대 '+pendingReceiptLimit+'건이에요. 학생이 수령을 확인하면 다시 후원할 수 있어요.'
  :!d.config.funding?closedReason[closedIntake(d)]
  :!d.stats.waiting?'현재 후원을 기다리는 교통비 신청이 없어요.':''
 return {pending,blocked,reason}
}

function DonateIntro(){
 return <div className="donate-intro">
  <h2>학생들의 발걸음에 힘을 보태 주세요</h2>
  <p>교통비 부담으로 학생총회 참여를 망설이는 학생들에게 여러분의 후원이 힘이 됩니다.</p>
  <p className="small">회원가입 없이 참여할 수 있으며, 연결된 학생에게 직접 송금하는 방식입니다.</p>
 </div>
}

/** For people who already gave, whether or not donations are open. */
export function GivingLink({signed,known}:{signed:boolean;known:boolean}){
 return <section className="box guest-find"><p><b>이미 후원에 참여하셨나요?</b>{signed||known?'진행 상태와 송금 정보를 내역에서 확인해 주세요.':'이 브라우저나 보관한 개인 조회키로 다시 확인할 수 있어요.'}</p>
  <a className="btn soft" href="#me">{signed||known?'후원 내역 확인하기':'비회원 후원 내역 찾기'}</a></section>
}

/** How a donation reaches the student. Stays on the page whether or not donations are open. */
export function DonateGuide(){
 return <section className="box donate-guide">
  <h2>후원금은 학생에게 직접 전달됩니다</h2>
  <p>재학 인증을 마친 학생의 교통비 증빙을 운영진이 검토한 후 후원자와 연결합니다. 삼육동행은 후원금을 직접 보관하지 않습니다.</p>
  <ol>{steps.map(([title,text])=><li key={title}><b>{title}</b><span>{text}</span></li>)}</ol>
  <p className="small">{noTaxReceipt} 삼육동행은 학생·동문·시민이 자율적으로 운영하는 비공식 프로젝트입니다.</p>
 </section>
}

export function DonateForm({data:d,run,practiceLimit}:{data:Dashboard,run:Run,practiceLimit?:number}){
 const practice=practiceLimit!==undefined
 const [limit,setLimit]=useState(practice?String(practiceLimit):'')
 const [split,setSplit]=useState(false)
 const [cheer,setCheer]=useState('')
 const message=useRef<HTMLDetailsElement>(null)
 const submitting=useRef(false)
 const invalidCheer=/(https?:|www\.|@|\d[\d .-]{5,}\d)/i.test(cheer)
 const {pending,blocked,reason}=donationStatus(d)
 if(practice&&(reason||pending))return null
 if(reason)return blocked||pending?<Result link="me" label="후원 내역 확인" title="지금은 새 후원을 연결할 수 없어요">{reason}</Result>
  :<section className="box stack">
   {d.config.stage!=='closed'&&<DonateIntro/>}
   <p className="donate-status">{reason}</p>
   <a className="btn soft" href="#guide">후원 방법 보기<ChevronRight aria-hidden="true"/></a>
  </section>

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
  if(!valid||!consent||invalidCheer)return
  submitting.current=true
  try{
   await run('match',{configRev:d.config.rev,matchVersion:d.matchVersion,max,split,sender:form.get('sender'),cheer,consent},
    '새 후원 한 건을 연결했어요. 학생의 동의를 기다려 주세요.','me')
  }finally{submitting.current=false}
 }

 return <form className="box donate-form" onSubmit={submit}>
  {pending>0&&<div className="donate-notice" role="status">
   <Heart size={18} aria-hidden="true"/>
   <p><b>수령 확인 대기 {pending}건 · 최대 {pendingReceiptLimit}건</b><br/>
    수령 확인을 기다리는 동안 다른 학생을 후원할 수 있어요. 이전 건에는 다시 송금하지 마세요.</p>
  </div>}
  {!practice&&!pending&&<DonateIntro/>}
  <div className="row">
   <h2><label htmlFor="donate-limit">후원 가능 한도</label></h2>
   <span className="tag">후원 대기 중 {d.stats.waiting.toLocaleString('ko-KR')}건</span>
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
  <div className="tabs dual" role="group" aria-label="후원 방식">
   <button type="button" aria-pressed={!split} onClick={()=>setSplit(false)}>잔액 전액 후원</button>
   <button type="button" aria-pressed={split} onClick={()=>setSplit(true)}>분할 후원</button>
  </div>
  <p id="donate-rule" className="small" aria-live="polite">
   {limit&&!valid?<strong className="error">{won(min)}~1,000,000원 사이의 정수를 입력해 주세요.</strong>
   :split?'1,000원부터 나눠서 후원해요. 잔액이 한도보다 작으면 남은 금액만 연결돼요.'
    :'한도 안에서 남은 교통비 전액을 후원해요.'}
   {' '}{!practice&&d.giving.length>0?'본인 신청과 이미 후원한 신청은 제외해요.':'본인 신청은 제외해요.'} 조건에 맞는 한 건을 접수순으로 연결해요.
  </p>

  <Field label="입금자 표시명">
   <input name="sender" required maxLength={12} minLength={2} autoComplete="off" placeholder="한글·영문·숫자 2~12자" defaultValue={practice?'연습후원':undefined}
    onChange={e=>{
     const name=e.currentTarget.value.trim()
     e.currentTarget.setCustomValidity(/^[가-힣A-Za-z0-9 ]{2,12}$/.test(name)?'':'표시명은 한글, 영문, 숫자 2~12자로 입력해 주세요.')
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
   <p><b>자동 이체되지 않아요.</b> 학생이 {d.config.responseMinutes}분 안에 동의하지 않으면 연결이 풀려요. 동의 후에는 자동 해제되지 않아요. 내역에서 송금 정보를 확인한 후 위 표시명으로 본인에게 배정된 금액만 한 번 송금해 주세요.</p>
  </div>
  <details><summary>개인정보 처리 안내</summary><PrivacyText/></details>
  <Agree>{d.mail.verified?'개인정보 처리와 회원 계정에 후원 내역을 저장하는 데 동의합니다. 비회원 후원은 로그아웃 후 이용하세요.':'비회원 후원을 위한 개인정보 처리와 이 브라우저에 개인 조회키를 저장하는 데 동의합니다.'}</Agree>
  <Agree>입금 확인을 위해 처리 종료 시까지 연결된 학생 한 명에게 표시명{d.enrollment.state==='alumni'&&'과 동문 인증 여부'}{d.enrollment.state==='alumni'?'를':'을'} 제공하는 데 동의합니다. 거부하면 연결할 수 없습니다.</Agree>
  </>}
  <ActButton action="match" type="submit" className="btn main">
   {valid&&<span>최대 {won(max)}</span>}후원 연결 요청
  </ActButton>
 </form>
}

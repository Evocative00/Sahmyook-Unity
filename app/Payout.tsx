'use client'

import {useEffect,useId,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {CircleAlert,Landmark,ShieldCheck} from 'lucide-react'
import {validAccount,validBank,validHolder,type PayoutInput} from './payout-policy'
import type {RecordView} from './data'
import {time,type Run} from './Ride'
import './Payout.css'

// Keep bank details out of FormData,
// React state and drafts, and never send the confirmation number.
export function readPayout(form:HTMLFormElement,source:'claim'|'setting'):PayoutInput|null{
 const fields=form.querySelector('[data-payout-fields]')
 if(!fields)return null
 const field=(key:string)=>fields.querySelector<HTMLInputElement>('[data-payout-'+key+']')!
 const invalid=(key:string,message:string)=>{
  const el=field(key)
  el.setCustomValidity(message)
  el.focus({preventScroll:true})
  el.scrollIntoView({block:'center'})
  el.reportValidity()
  return null
 }
 const bank=field('bank').value.trim(),holder=field('holder').value.trim()
 const account=field('account').value.replace(/[- ]/g,'')
 if(!validBank(bank))return invalid('bank','은행 이름을 한글이나 영문을 포함해 24자 이내로 입력해 주세요.')
 if(!validHolder(holder))return invalid('holder','은행에 등록된 본인 이름을 한글이나 영문을 포함해 32자 이내로 입력해 주세요.')
 if(!validAccount(account))return invalid('account','계좌번호는 숫자 7~20자리로 입력해 주세요.')
 if(field('repeat').value.replace(/[- ]/g,'')!==account)return invalid('repeat','두 계좌번호가 달라요. 은행 앱에서 확인해 주세요.')
 if(!field('collect').checked)return invalid('collect','계좌정보 수집·이용에 동의해 주세요.')
 if(source==='claim'){
  if(!field('split').checked)return invalid('split','즉시 후원을 신청하려면 후원자에게 계좌를 제공하는 데 동의해 주세요.')
  return {bank,holder,account,collect:true,share:true,version:'split-v1'}
 }
 if(!field('share').checked)return invalid('share','미리 등록하려면 다음 후원자 한 명에게 제공하는 데 동의해 주세요.')
 return {bank,holder,account,collect:true,share:true,version:'next-v1'}
}

function InstantConsent(){
 const info=useId()
 return <div className="payout-instant">
  <label className="agree">
   <input type="checkbox" data-payout-split required autoComplete="off" aria-describedby={info}/>
   <span><b>후원자에게 계좌정보 즉시 제공 동의</b> (필수)</span>
  </label>
  <div id={info}>
   <p>등록 후 <b>24시간 이내</b>에 이번 신청에 연결되는 <b>후원자 최대 3명</b>에게 은행·예금주·계좌번호를 즉시 보여 줘요. 후원자는 학생의 추가 동의 없이 송금할 수 있어요.</p>
   <p>분할 후원과 재연결도 각각 1건으로 세요. 계좌를 확인하지 않거나 송금하지 않아도 횟수는 복구되지 않아요.</p>
   <p>전액 연결, 3건 소진, 기한 만료 또는 등록 철회로 즉시 제공이 끝나요. 남은 금액을 새로 연결하려면 계좌를 다시 등록해야 해요. 철회해도 이미 연결된 건은 유지돼요.</p>
   <p>동의를 거부할 수 있지만, 동의하지 않으면 즉시 후원을 신청할 수 없어요.</p>
  </div>
 </div>
}

function PayoutFields({claim=false}:{claim?:boolean}){
 const ref=useRef<HTMLDivElement>(null)
 const collectInfo=useId(),shareInfo=useId()
 useEffect(()=>{
  // A browser's back/forward cache can keep an uncontrolled form alive.
  const clear=()=>ref.current?.querySelectorAll('input').forEach(el=>{
   if(el.type==='checkbox')el.checked=false
   else el.value=''
   el.setCustomValidity('')
  })
  window.addEventListener('pagehide',clear)
  return()=>window.removeEventListener('pagehide',clear)
 },[])
 return <div className="payout-fields" data-payout-fields ref={ref} onInput={e=>{
  if(e.target instanceof HTMLInputElement)e.target.setCustomValidity('')
 }}>
  <div className="payout-pair">
   <label className="field">은행
    <input data-payout-bank required maxLength={24} autoComplete="off" spellCheck={false} placeholder="은행 이름"/>
   </label>
   <label className="field">예금주
    <input data-payout-holder required maxLength={32} autoComplete="off" spellCheck={false} placeholder="본인 이름"/>
   </label>
  </div>
  <label className="field">본인 계좌번호
   <input data-payout-account required inputMode="numeric" maxLength={40} autoComplete="off" spellCheck={false} placeholder="숫자 7~20자리"/>
  </label>
  <label className="field">계좌번호 확인
   <input data-payout-repeat required inputMode="numeric" maxLength={40} autoComplete="off" spellCheck={false} placeholder="같은 번호를 한 번 더 입력"/>
  </label>
  <p>예금주와 계좌를 자동 조회하지 않아요. 은행 앱과 대조해 주세요.</p>
  <div className="payout-consents">
   <div>
    <label className="agree">
     <input type="checkbox" required autoComplete="off" data-payout-collect aria-describedby={collectInfo}/>
     <span><b>계좌정보 수집·이용 동의</b> {claim?'(필수)':'(선택)'}</span>
    </label>
    <div id={collectInfo}>
     <p>삼육동행은 교통비 송금을 위해 은행·예금주·계좌번호를 암호화해 다음 연결용으로 <b>최대 24시간</b> 보관해요. 마이페이지에서 등록을 철회할 수 있고, 철회·취소·반려·종료 시 다음 연결용 계좌를 삭제해요.</p>
     {claim&&<p>동의를 거부할 수 있지만, 수집·이용에 동의해야 새 신청을 접수할 수 있어요.</p>}
    </div>
   </div>
   {claim?<InstantConsent/>:<div>
    <label className="agree">
     <input type="checkbox" required autoComplete="off" data-payout-share aria-describedby={shareInfo}/>
     <span><b>후원자 1명에게 계좌정보 제공 동의</b> (선택)</span>
    </label>
    <div id={shareInfo}>
     <p>심사 승인 후 등록 기한 안에 <b>다음으로 연결되는 후원자 1명</b>에게만 은행·예금주·계좌번호를 즉시 보여 줘요. 이미 연결된 후원에는 적용되지 않아요.</p>
    </div>
   </div>}
   <div>
    <p>후원자는 직접 고를 수 없고, 일부 금액만 후원하거나 본인 확인을 거치지 않은 비회원일 수 있어요.</p>
    <p>후원자는 각자 교통비 1회 송금에만 계좌정보를 사용하고 <b>송금 직후 또는 첫 열람 후 10분 중 더 이른 시점</b>에 삭제해야 해요. 삼육동행은 송금 알림·수령 확인·신고·연결 해제·기한 만료 시 해당 연결의 계좌정보를 삭제해요.</p>
   </div>
  </div>
  {!claim&&<p>두 동의 모두 거부할 수 있어요. 등록하지 않아도 기존 신청은 유지돼요. 추가 후원이나 재연결에는 새 등록이 필요해요.</p>}
 </div>
}

export function ClaimPayout(){
 return <section className="payout" aria-label="교통비 수령 계좌">
  <strong><Landmark size={18} aria-hidden="true"/>교통비 수령 계좌 <small className="payout-required">필수</small></strong>
  <p>후원자가 연결 즉시 송금할 수 있도록 본인 계좌를 등록해 주세요.</p>
  <PayoutFields claim/>
 </section>
}

function PayoutOption({children}:{children:ReactNode}){
 const [enabled,setEnabled]=useState(false)
 useEffect(()=>{
  const clear=()=>setEnabled(false)
  window.addEventListener('pagehide',clear)
  return()=>window.removeEventListener('pagehide',clear)
 },[])
 return <section className="payout payout-resume" aria-label="교통비 수령 계좌">
  <strong className="payout-pending"><CircleAlert size={18} aria-hidden="true"/>즉시 후원 연결 보류</strong>
  <p>새 후원자를 연결하려면 아래에서 <b>계좌 미리 등록</b>을 켜고 동의해 주세요. 기존 신청은 유지되며 다시 신청할 필요가 없어요.</p>
  <label className="switch">
   <strong><Landmark size={18} aria-hidden="true"/>계좌 미리 등록 <small>선택</small></strong>
   <input data-payout-toggle type="checkbox" autoComplete="off" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>
  </label>
  <p>등록 후 24시간 이내에 연결되는 다음 후원자 한 명에게만 적용돼요. 이미 연결된 건은 그대로 유지돼요.</p>
  {enabled&&<><PayoutFields/>{children}</>}
 </section>
}

export function PayoutSetting({r,run}:{r:RecordView;run:Run}){
 const ref={id:r.id,rev:r.rev}
 const split=r.payoutSharesLeft!==undefined
 if(r.payoutRegistered)return <section className="payout">
  <div className="row">
   {r.confirmPayout?<strong className="payout-pending"><CircleAlert aria-hidden="true" size={18}/>즉시 후원 연결 보류</strong>:
    <strong><ShieldCheck aria-hidden="true" size={18}/>계좌 사전 등록 완료</strong>}
   <button type="button" className="link" onClick={()=>{
    if(window.confirm('미리 등록한 계좌를 삭제할까요? 다시 등록할 때까지 새 후원자가 연결되지 않아요. 교통비 신청과 이미 연결된 후원은 그대로 유지돼요.'))
     void run('removePayout',ref,'등록한 계좌를 삭제했어요. 교통비 신청은 그대로 유지돼요.')
   }}>등록 철회</button>
  </div>
  {r.confirmPayout?<div>
   <p>기존에 ‘연결마다 직접 동의’를 선택해 새 후원자에게 계좌가 자동으로 제공되지 않아요.</p>
   <p>새 후원자를 연결하려면 <b>등록 철회</b>를 누른 뒤 <b>계좌 미리 등록</b>을 켜고 즉시 제공에 동의해 주세요. 이미 연결된 후원은 그대로 유지돼요.</p>
  </div>:<div>
   <p><b>{split?'즉시 제공 '+r.payoutSharesLeft+'건 남음':'다음 후원자 1명에게만 즉시 제공'}</b>{r.payoutUntil&&<> · {time(r.payoutUntil)}까지</>}</p>
   <p>{split&&'재연결도 1건으로 계산해요. '}등록이 끝나거나 철회한 뒤에는 다시 등록해야 새 후원자를 연결할 수 있어요. 이미 연결된 후원은 유지돼요.</p>
  </div>}
 </section>
 if(!r.canRegisterPayout)return null
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const payout=readPayout(e.currentTarget,'setting')
  if(payout)void run('registerPayout',{...ref,payout},'다음 후원자 한 명에게 제공할 계좌를 등록했어요.')
 }
 return <form method="post" noValidate onSubmit={submit}>
  <PayoutOption><button className="btn main" type="submit">계좌 등록하기</button></PayoutOption>
 </form>
}

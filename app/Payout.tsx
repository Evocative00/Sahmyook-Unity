'use client'

import {useEffect,useId,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {Landmark,ShieldCheck} from 'lucide-react'
import {validAccount,validBank,validHolder,type PayoutInput} from './payout-policy'
import type {RecordView} from './data'
import {time,type Run} from './Ride'
import './Payout.css'

// No field names, React copies or draft data. Only serialize the confirmed
// values on submit and never send the confirmation number back to the server.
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
 if(source==='claim'&&!field('share').checked)return {bank,holder,account,collect:true,share:false,version:'confirm-v1'}
 if(!field('share').checked)return invalid('share','미리 등록하려면 다음 후원자 한 명에게 제공하는 데 동의해 주세요.')
 return {bank,holder,account,collect:true,share:true,version:'next-v1'}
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
     <p>삼육동행은 교통비 송금을 위해 은행·예금주·계좌번호를 암호화해 연결 전 <b>최대 24시간</b> 보관해요. 연결 전에 철회할 수 있고, 철회·취소·반려·종료 시 삭제해요.</p>
     {claim&&<p>동의를 거부할 수 있지만, 수집·이용에 동의해야 새 신청을 접수할 수 있어요.</p>}
    </div>
   </div>
   <div>
    <label className="agree">
     <input type="checkbox" required={!claim} autoComplete="off" data-payout-share aria-describedby={shareInfo}/>
     <span><b>후원자 1명에게 계좌정보 {claim?'즉시 ':''}제공 동의</b> (선택)</span>
    </label>
    <div id={shareInfo}>
     {claim&&<p><b>선택하지 않아도 신청할 수 있어요.</b> 연결 후 마이페이지에서 동의하면 다시 입력할 필요 없이 계좌가 전달돼요. 동의 기한까지 보관하고 거절·연결 해제·기한 만료 시 삭제해요.</p>}
     <p>선택하면 심사 승인 후 <b>다음으로 연결되는 후원자 1명</b>이 교통비 1회 송금을 위해 은행·예금주·계좌번호를 바로 확인할 수 있어요. 상대는 직접 고를 수 없고, 일부 금액만 후원하거나 본인 확인을 거치지 않은 비회원일 수 있어요.</p>
     <p>연결 후 <b>24시간</b> 안에 처음 확인할 수 있어요. 후원자는 <b>송금 직후 또는 첫 열람 후 10분 중 더 이른 시점</b>에 정보를 삭제해야 해요. 삼육동행은 송금 알림·수령 확인·신고·연결 해제·기한 만료 시 삭제해요.</p>
     <p>구버전 화면에서 연결하거나 비회원 요청이 몰리면 즉시 제공용 계좌를 삭제하고 연결 후 직접 입력과 동의를 받아요.</p>
    </div>
   </div>
  </div>
  <p>{!claim&&'두 동의 모두 거부할 수 있어요. 등록을 꺼도 기존 신청은 유지돼요. '}추가 후원이나 재연결에는 다시 동의해 주세요.</p>
 </div>
}

export function ClaimPayout(){
 return <section className="payout" aria-label="교통비 수령 계좌">
  <strong><Landmark size={18} aria-hidden="true"/>교통비 수령 계좌 <small className="payout-required">필수</small></strong>
  <p>본인 계좌를 등록해 주세요. 후원자에게 바로 전달할지는 아래에서 선택할 수 있어요.</p>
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
 return <section className="payout" aria-label="교통비 수령 계좌">
  <label className="switch">
   <strong><Landmark size={18} aria-hidden="true"/>계좌 미리 등록 <small>선택</small></strong>
   <input data-payout-toggle type="checkbox" autoComplete="off" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>
  </label>
  <p>이미 접수된 신청은 재신청 없이 여기서 계좌를 등록할 수 있어요. 미리 등록하면 다음 후원자 한 명이 연결 즉시 송금할 수 있어요. 등록하지 않으면 연결 후 직접 입력해요.</p>
  {enabled&&<><PayoutFields/>{children}</>}
 </section>
}

export function PayoutSetting({r,run}:{r:RecordView;run:Run}){
 const ref={id:r.id,rev:r.rev}
 if(r.payoutRegistered)return <section className="payout">
  <div className="row">
   <strong><ShieldCheck aria-hidden="true" size={18}/>계좌 사전 등록 완료</strong>
   <button type="button" className="link" onClick={()=>{
    if(window.confirm('미리 등록한 계좌를 삭제할까요? 교통비 신청은 유지되고, 다음 후원자가 연결되면 직접 입력할 수 있어요.'))
     void run('removePayout',ref,'등록한 계좌를 삭제했어요. 교통비 신청은 그대로 유지돼요.')
   }}>등록 철회</button>
  </div>
  <p>{r.payoutUntil&&<><b>{time(r.payoutUntil)}까지</b> </>}다음에 연결되는 후원자 한 명에게만 적용돼요. {r.confirmPayout?<b>연결 후 직접 동의해야 후원자가 계좌를 확인할 수 있어요.</b>:'연결되면 후원자가 바로 계좌를 확인할 수 있어요.'} 연결 전에 철회하거나 기한이 지나면 직접 입력할 수 있어요.</p>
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

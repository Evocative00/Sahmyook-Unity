'use client'

import {useEffect,useRef} from 'react'
import {Agree,type Run} from './Ride'
import {fareHistory,parseFare,typedFare} from './application-flow'
import {ktxMaxAttempts} from './ktx-checkin'
import {privacy,won,type Dashboard} from './data'
import type {useReceiptScan} from './Scan'
import type {useClaimMail} from './MatchMail'
import {ClaimPayout,readPayout} from './Payout'

type Report=ReturnType<typeof useReceiptScan>

export function FareInput({name,label,before,update,changes}:{name:string;label:string;before:string;update:(v:string)=>void;changes:ReturnType<typeof fareHistory>}){
 const restore=(forward:boolean)=>update(changes.restore(before,forward))
 return <input name={name} type="text" inputMode="numeric" autoComplete="off" maxLength={16}
    value={before} placeholder="0" aria-label={label+' (원)'} aria-invalid={parseFare(before)===null}
    onBlur={changes.stop}
    onKeyDown={e=>{
     if(e.nativeEvent.isComposing||e.altKey||!(e.ctrlKey||e.metaKey))return
     const shortcut=e.key.toLowerCase()
     if(shortcut!=='z'&&shortcut!=='y')return
     e.preventDefault()
     restore(shortcut==='y'||e.shiftKey)
    }}
    onChange={e=>{
     const el=e.currentTarget,native=e.nativeEvent as InputEvent
     if(native.inputType==='historyUndo'||native.inputType==='historyRedo'){restore(native.inputType==='historyRedo');return}
     if(native.isComposing){update(el.value);return}
     const strict=/^insertFrom(Paste|Drop)/.test(native.inputType)||!!native.data?.includes(',')
     const typed=typedFare(el.value,el.selectionStart??el.value.length,strict,native.inputType==='deleteContentForward',before)
     changes.record(before,typed.value,native.inputType==='insertText'&&el.value===before+native.data)
     if(el.value!==typed.value){
      el.value=typed.value
      el.setSelectionRange(typed.caret,typed.caret)
     }
     update(typed.value)
    }}/>
}

export function railWarning(d:Dashboard,ktxEnabled:boolean,report:Report){
 // Only exhausted attempts need an extra warning while intake is open.
 if(!ktxEnabled||!report.needsCheckin||d.ktxCheckinAt||d.ktxMission?.state==='pending')return ''
 const m=d.ktxMission
 if(!m||m.attempts<ktxMaxAttempts||m.state==='approved'||(m.state==='issued'&&d.serverNow<m.expires))return ''
 return '현장 인증 미션 발급 횟수를 모두 사용했어요. 운영진에게 문의해 주세요.'
}

export function ClaimConsent({taxi,bus}:{taxi:boolean;bus?:boolean}){
 return <><ClaimPayout/>
    <details><summary>개인정보 수집 및 처리 안내</summary><p>{privacy}</p></details>
    <Agree>{bus&&<>기기에서 판독한 이용 정보와 가린 증빙을 제출하고 운영진이 검토하는 데 동의합니다.<br/></>}{taxi&&<><b>개인정보를 가린 카카오 T ‘택시 이용 상세’를 첨부했고 운영진의 사진 검토에 동의합니다.</b><br/></>}개인정보 처리와 계정에 신청 내역을 저장하는 데 동의합니다. 본인 실부담액만 신청하며 후원 연결이 보장되지 않음을 확인했습니다.</Agree></>
}

// Never add approval codes to a fare draft, OCR data, analytics or navigation state.
export function ReceiptReferences({report}:{report:Report}){
 const {receipts,receiptAmounts}=report
 const ref=useRef<HTMLDetailsElement>(null)
 useEffect(()=>{
  const clear=()=>ref.current?.querySelectorAll('input').forEach(input=>{input.value=''})
  window.addEventListener('pagehide',clear)
  return ()=>window.removeEventListener('pagehide',clear)
 },[])
 if(!receipts.length)return null
 return <details className="fare-help receipt-refs" ref={ref}>
  <summary>결제 승인번호(선택)</summary>
  <p className="small">중복 신청 확인에 사용해요. 영수증에 표시된 거래별 승인번호만 입력하세요. 번호가 없거나 찾기 어렵다면 비워 두세요.</p>
  <p className="small">영문·숫자 6~12자리만 입력하세요. 카드번호·예약번호·개인정보는 입력하지 마세요.</p>
  {receipts.map((_,i)=>{
   const amount=receiptAmounts[i]
   return <label key={i} className="field">
    <span>영수증 {i+1}{amount?' · '+won(amount.inbound+amount.outbound):''} 승인번호</span>
    <input type="text" data-receipt-ref pattern="[a-zA-Z0-9]{6,12}" autoComplete="off" autoCapitalize="characters" spellCheck={false}
     placeholder="영문·숫자 6~12자리" title="결제 승인번호는 영문·숫자 6~12자리예요."/>
   </label>
  })}
 </details>
}

export function sendClaim({d,run,settlement='',inbound,outbound,report,photos,used,railNotice,practiceReceipt=false,claimMail,form}:{
 d:Dashboard;run:Run;settlement?:string;inbound:number;outbound:number;report:Report;photos:string[];used:number;railNotice:string;practiceReceipt?:boolean
 claimMail:ReturnType<typeof useClaimMail>;form:HTMLFormElement
}){
  const payout=practiceReceipt?undefined:readPayout(form,'claim')
  if(payout===null)return
  const matchMail=claimMail.read(form)
  if(matchMail===null)return
  const c=d.config,{scan,receipts,receiptAmounts}=report
  const receiptRefs:string[]=[]
  if(!practiceReceipt){
   for(const input of form.querySelectorAll<HTMLInputElement>('[data-receipt-ref]')){
    if(!input.validity.valid){
     input.closest('details')?.setAttribute('open','')
     input.reportValidity()
     return
    }
    receiptRefs.push(input.value.toUpperCase())
   }
  }
  const label=report.parking?'교내 주차비':settlement?(inbound?'오는 길':'귀갓길')+' 조별 택시비':inbound&&outbound?'왕복 교통비':inbound?'오는 길 교통비':'귀갓길 교통비'
  const message=railNotice?'신청을 접수했어요. '+railNotice:
   report.needsCheckin&&!d.ktxCheckinAt?(d.ktxMission?.state==='pending'?'신청을 접수했어요. 운영진이 현장 사진과 영수증을 확인하고 있어요.':
    '신청을 접수했어요. 후원 연결을 위해 총회 현장에서 사진 인증을 마쳐 주세요.'):
   report.parking&&d.lateParkingUntil?'교내 주차비 신청을 접수했어요. 운영진이 총회 참석 여부와 결제 내역을 확인합니다.':
   report.parking?'교내 주차비 신청을 접수했어요. 운영진이 결제 내역을 확인합니다.':
   report.manual?'신청을 접수했어요. 운영진이 이용 내역을 직접 확인합니다.':label+' 신청을 접수했습니다.'
  run('apply',{inbound,outbound,settlement,scan,photos,...(practiceReceipt?{}:{receipts,receiptAmounts}),
   ...(receiptRefs.some(Boolean)?{receiptRefs}:{}),configRev:c.rev,expectedUsed:used,consent:true,
   ...(payout?{payout}:{}),...(matchMail?{matchMail}:{})},message,'me')
}

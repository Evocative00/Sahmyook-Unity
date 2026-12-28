'use client'

import {Agree,type Run} from './Ride'
import {fareHistory,parseFare,typedFare} from './application-flow'
import {checkinExpired,ktxWindow} from './ktx-checkin'
import {privacy,type Dashboard} from './data'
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
 // A pending mission can still be reviewed after the submission window closes.
 if(!ktxEnabled||!report.needsCheckin||d.ktxCheckinAt||d.ktxMission?.state==='pending')return ''
 return d.serverNow>=ktxWindow.end?checkinExpired:''
}

export function ClaimConsent({taxi,bus}:{taxi:boolean;bus?:boolean}){
 return <><ClaimPayout/>
    <details><summary>개인정보 수집 및 처리 안내</summary><p>{privacy}</p></details>
    <Agree>{bus&&<>기기에서 판독한 이용 정보와 가린 증빙을 제출하고 운영진이 검토하는 데 동의합니다.<br/></>}{taxi&&<><b>개인정보를 가린 카카오 T ‘택시 이용 상세’를 첨부했고 운영진의 사진 검토에 동의합니다.</b><br/></>}개인정보 처리와 계정에 신청 내역을 저장하는 데 동의합니다. 본인 실부담액만 신청하며 후원 연결이 보장되지 않음을 확인했습니다.</Agree></>
}

export function sendClaim({d,run,settlement='',inbound,outbound,report,photos,used,railNotice,practiceReceipt=false,claimMail,form}:{
 d:Dashboard;run:Run;settlement?:string;inbound:number;outbound:number;report:Report;photos:string[];used:number;railNotice:string;practiceReceipt?:boolean
 claimMail:ReturnType<typeof useClaimMail>;form:HTMLFormElement
}){
  const payout=practiceReceipt?undefined:readPayout(form,'claim')
  if(payout===null)return
  const matchMail=claimMail.read(form)
  if(matchMail===null)return
  const c=d.config,{scan,receipts}=report
  const label=report.parking?'교내 주차비':settlement?(inbound?'오는 길':'귀갓길')+' 조별 택시비':inbound&&outbound?'왕복 교통비':inbound?'오는 길 교통비':'귀갓길 교통비'
  const message=railNotice?'신청을 접수했어요. '+railNotice:
   report.needsCheckin&&!d.ktxCheckinAt?(d.ktxMission?.state==='pending'?'신청을 접수했어요. 운영진이 현장 사진과 영수증을 확인하고 있어요.':
    '신청을 접수했어요. 후원 연결을 위해 총회 현장에서 사진 인증을 마쳐 주세요.'):
   report.parking?'교내 주차비 신청을 접수했어요. 운영진이 결제 내역을 확인합니다.':
   report.manual?'신청을 접수했어요. 운영진이 이용 내역을 직접 확인합니다.':label+' 신청을 접수했습니다.'
  run('apply',{inbound,outbound,settlement,scan,photos,...(practiceReceipt?{}:{receipts}),configRev:c.rev,expectedUsed:used,consent:true,
   ...(payout?{payout}:{}),...(matchMail?{matchMail}:{})},message,'me')
}

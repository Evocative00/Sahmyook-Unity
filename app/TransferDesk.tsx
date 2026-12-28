'use client'
import {useState} from 'react'
import {showCode,won,type RecordView,type TransferTimeout} from './data'
import {OperatorNote} from './OperatorNote'
import {TRANSFER_REVIEW_SECONDS,canReleaseTimeout,maybeDuplicate,openLate,reportedLate,transferLabel} from './transfer-policy'
import type {Run} from './Ride'
import './transfer.css'

const koreaTime=new Intl.DateTimeFormat('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZone:'Asia/Seoul'})
const at=(ms?:number)=>ms?koreaTime.format(ms):''
const answers={'':'답변 대기',none:'없음',paid:'있음'}

export function TransferTimeline({r,now}:{r:RecordView;now:number}){
 const label=transferLabel(r,now)
 if(!r.transferExpiresAt&&!r.reportedAt&&!label)return null
 return <p>{label&&<b>{label}</b>}{!!r.transferExpiresAt&&<> 송금 기한 {at(r.transferExpiresAt)}</>}
  {!!r.reportedAt&&<> · 송금 표시 {at(r.reportedAt)}{reportedLate(r)?' (기한 이후)':''}</>}</p>
}
function Answers({t}:{t:TransferTimeout}){
 return <span className="small">송금 내역 · 후원자 <b>{t.releasedBy==='exception'&&!t.donorAnswer?'답변 없음':answers[t.donorAnswer]}</b>{t.donorAt?' '+at(t.donorAt):''}　/　입금 내역 · 학생 <b>{answers[t.studentAnswer]}</b>{t.studentAt?' '+at(t.studentAt):''}</span>
}

export function TransferRelease({r,run,now}:{r:RecordView;run:Run;now:number}){
 const [contacted,confirm]=useState(false)
 const t=r.timeout
 if(!t)return null
 return <section className="transfer-desk">
  <Answers t={t}/>
  <p>후원자가 송금하지 않았다고 답하면 이 금액은 자동으로 후원 대기로 돌아갑니다. 송금했다고 답하면 학생의 수령 확인을 기다립니다.</p>
  {canReleaseTimeout(r,now)?<>
   <label className="agree"><input type="checkbox" checked={contacted} onChange={e=>confirm(e.target.checked)}/>
    <span>학생의 입금 내역과 후원자의 송금 여부를 확인했고, 송금되지 않은 건입니다.</span></label>
   {contacted&&<OperatorNote label="해제 사유" action="미송금 확인 후 다시 후원 대기로"
    context={'연결 '+showCode(r.id)+' · '+won(r.amount)}
    description="이 연결의 금액만 다시 후원할 수 있게 됩니다. 신청과 다른 후원은 그대로 유지됩니다."
    onConfirm={note=>void run('releaseTransfer',{id:r.id,rev:r.rev,note,contacted:true,confirm:true},'미송금 금액을 후원 대기로 돌렸습니다.')}/>}
  </>:<p className="small">학생이 미입금을 확인하거나 {at(t.expiredAt+TRANSFER_REVIEW_SECONDS*1000)}이 지나면 운영자가 해제할 수 있습니다. 송금 여부가 불확실하면 해제하지 말고 신고로 남겨 주세요.</p>}
 </section>
}

const releasedBy={donor:'후원자 미송금 확인',operator:'운영자 미송금 확인',dispute:'신고 처리로 해제',exception:'운영자 예외 해제 · 해제 당시 송금 여부 미확인','':''}
export function TransferHistory({r,run}:{r:RecordView;run:Run}){
 if(!r.timeouts?.length)return null
 const title=r.timeouts.some(t=>t.releasedBy==='exception')?'이전 후원 연결 해제 이력':'미송금 만료 이력'
 return <section className="transfer-desk" aria-label={title}><h3>{title}</h3>
  {r.timeouts.map(t=>{
   const pending=openLate(t),free=r.remaining??r.amount
   const received=t.lateAnswer==='paid'&&r.state==='ready'&&free>=t.amount
   const duplicate=t.lateAnswer==='paid'&&!received
   const badge=pending?(maybeDuplicate(t)?'중복 입금 가능성':'종료 후 송금 신고'):t.lateResult==='received'?'수령 반영':
    t.successors?'재매칭 완료':r.state==='ready'&&free>0?'재매칭 대기':t.releasedBy==='exception'?'예외 해제':'미송금 만료'
   return <div key={t.id} className="transfer-event">
    <div className="row"><b>{showCode(t.id)} · {won(t.amount)}</b><span className={'tag '+(pending?'hold':'off')}>{badge}</span></div>
    <span className="small">계좌 확인 {at(t.openedAt)} · 기한 {at(t.deadline)} · 해제 {at(t.releasedAt)}</span>
    <span className="small">{releasedBy[t.releasedBy]}{t.note?' · '+t.note:''}</span>
    <Answers t={t}/>
    {t.lateAt>0&&<span className="small">종료 후 신고 {at(t.lateAt)} · {t.lateRole==='donor'?'후원자':'학생'}{t.lateNote?' · 처리 내용 '+t.lateNote:''}</span>}
    {pending&&<>
     <p>학생 답변 <b>{t.lateAnswer==='paid'?'입금 확인':t.lateAnswer==='none'?'미입금':'대기'}</b>. 확인을 마칠 때까지 이 신청의 새 연결을 멈춥니다.
      {!!t.successors&&' 이후 연결된 후원 '+t.successors+'건과 입금이 겹치는지 함께 확인하세요.'}</p>
     {!t.lateAnswer?<p className="small">학생이 은행 입금 내역을 확인해 답변하면 처리할 수 있습니다.</p>:
     <OperatorNote key={t.lateAnswer+(received?'-receive':'-close')} label="처리 내용"
      action={received?'입금 확인 · 수령액에 반영':duplicate?'중복 입금·반환 여부 확인 후 종료':'미입금 확인 후 종료'}
      context={'연결 '+showCode(t.id)+' · '+won(t.amount)}
      description={received?'학생이 확인한 입금을 이 신청의 수령액으로 기록합니다.':duplicate?
       '학생이 입금을 확인했지만 신청이 마감됐거나 배정할 잔액이 부족합니다. 양측에 중복 입금과 반환 여부를 확인한 뒤에만 수령액 변경 없이 종료하세요.':
       '학생이 미입금으로 답변했습니다. 양측의 거래 내역을 확인한 뒤 수령액 변경 없이 종료하세요.'}
      onConfirm={note=>void run('closeLate',{id:t.id,note,lateAnswer:t.lateAnswer,confirm:true,result:received?'received':'closed'},'송금 확인을 마쳤습니다.')}/>}
    </>}
   </div>
  })}
 </section>
}

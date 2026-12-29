'use client'

import {
  ArrowUpRight, Camera, CarTaxiFront, ChevronRight, CircleAlert, ClipboardCheck,
  Clock3, FileSpreadsheet, GraduationCap, HandHeart, ReceiptText, Settings2, Timer, Trash2
} from 'lucide-react'
import {inReview, transferCase, matchStatus, missingDetails, proofSize} from './operations'
import {canCloseUnconfirmed} from './unresponsive'
import {participantUrl} from './site.mjs'
import {phases, won, type Dashboard, type Phase, type ProofStorage} from './data'
import type {Run} from './Ride'
import {ledger, totals} from './ledger'
import './operations-home.css'
import {ServiceHealth} from './ServiceHealth'
import {studentTime} from './taxi-rooms'

const koreaTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone:'Asia/Seoul', month:'numeric', day:'numeric',
  hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'
})

type Props = {data:Dashboard; go:(tab:string, filter?:string)=>void; run:Run; practiceAvailable?:boolean}

function ProofStatus({storage,run}:{storage:ProofStorage;run:Run}){
  const {r2,d1Bytes,d1Limit,d1Count,reviewPending,retryPending}=storage
  const usage=proofSize(d1Bytes)+' / '+proofSize(d1Limit)
  return <section className="box op-proofs">
    <div className="row">
      <h2>비공개 증빙 사진</h2>
      <span className="op-stage">{r2?'R2 우선 저장':'D1 임시 저장'}</span>
    </div>
    <div className="row">
      <div className="op-proof-counts">
        <span>검토 대기 <b>{reviewPending}건</b></span>
        <span data-retry={retryPending>0}>삭제 재시도 <b>{retryPending}건</b></span>
      </div>
      {retryPending>0&&<button className="btn soft" type="button" onClick={()=>run('retryProofCleanup',{},'남은 사진 삭제를 재시도했습니다.')}>
        <Trash2 aria-hidden="true"/>사진 삭제 재시도
      </button>}
    </div>
    <p className="small">회원 인증, 영수증, 현장 인증 사진을 합산한 건수입니다. 검토 완료·신청 취소 즉시 삭제를 시도하고, 남은 건은 매시간 나누어 다시 처리합니다.</p>
    <div className="row small">
      <span>D1 {r2?'예비 ':''}저장 공간 · 사진 {d1Count}장</span>
      <b>{usage}</b>
    </div>
    <meter aria-label="D1 사진 저장 공간 사용량" aria-valuetext={usage} value={d1Bytes} max={d1Limit}/>
    <p className="small">{r2&&'R2에 저장할 수 없을 때는 D1을 사용합니다. '}D1 사용량은 사진 한 장당 최소 4 KiB로 계산합니다.</p>
  </section>
}

export function OperationsHome({data, go, run, practiceAvailable}:Props){
  const {config, serverNow, queue, enrollment, taxi} = data
  const summary = totals(queue.map(ledger))
  const taxiCount = queue.filter(r=>r.settlement).length
  const matches = queue.flatMap(r=>r.parts?.length ? r.parts : [r])
  const activeTrips = taxi.slots.filter(t=>
    t.state==='open' && (t.opensAt||0)<=serverNow && (t.closesAt||t.departure)>serverNow &&
    (!studentTime(t)||(taxi.groups.some(g=>g.trip===t.id)&&taxi.slots.some(s=>s.id===t.id.slice(0,12)&&s.state==='open')))
  ).length
  const missing=missingDetails(config)
  const steps=[
    ['pending','영수증 검토'],['ready','후원 대기'],['offered','학생 동의 대기'],
    ['authorized','송금 대기'],['sent','수령 확인 중'],['finished','수령 마감']
  ].map(([key,label])=>({key,label,count:queue.filter(r=>inReview(r,key,serverNow)).length}))
  const tasks=[
    {label:'입금 문제 신고',count:data.disputes?.filter(c=>!c.closed).length,icon:CircleAlert,tab:'disputes',filter:'open',tone:'danger'},
    {label:'송금 여부 확인 필요',count:queue.filter(r=>transferCase(r,'check')).length,icon:CircleAlert,tab:'review',filter:'check',tone:'danger'},
    {label:'정산 금액 불일치',count:summary.mismatch,icon:CircleAlert,tab:'settle',filter:'mismatch',tone:'danger'},
    {label:'학생 동의 기한 5분 이내',count:matches.filter(p=>matchStatus(p,serverNow).soon).length,icon:Timer,tab:'review',filter:'soon',tone:'warn'},
    {label:'송금·수령 대기 30분 경과',count:matches.filter(p=>matchStatus(p,serverNow).late).length,icon:Clock3,tab:'review',filter:'late',tone:'warn'},
    {label:'현장 인증 사진 검토',count:data.ktxQueue?.length,icon:Camera,tab:'missions'},
    {label:'신청 제한 이의 접수',count:data.restrictions?.filter(r=>r.appeal).length,icon:CircleAlert,tab:'review',tone:'warn'},
    {label:'중복·결제 금액 대조',count:queue.filter(r=>r.state==='pending'&&(r.safetyHold||r.reviewToken)).length,icon:ReceiptText,tab:'review',filter:'safety',tone:'warn'},
    {label:'영수증 추가 확인',count:queue.filter(r=>r.risk?.length).length,icon:ReceiptText,tab:'review',filter:'risk'},
    {label:'회원 인증 추가 확인',count:enrollment.queue?.filter(r=>r.state==='pending').length,icon:GraduationCap,tab:'mail'},
    {label:'영수증 삭제 재시도',count:queue.filter(r=>inReview(r,'cleanup',serverNow)).length,icon:Trash2,tab:'review',filter:'cleanup',tone:'warn'},
    {label:'인증 사진 삭제 재시도',count:enrollment.queue?.filter(r=>r.state!=='pending').length,icon:Trash2,tab:'mail',tone:'warn'},
    {label:'신고 종결 검토 가능',count:data.disputes?.filter(c=>c.state==='review'&&c.studentAnswer===c.donorAnswer&&['none','paid'].includes(c.studentAnswer)).length,icon:ClipboardCheck,tab:'disputes',filter:'ready'},
    {label:'미열람 연결 해제 검토',count:data.disputes?.filter(c=>c.state==='review'&&c.canReleaseUnopenedDispute).length,icon:ClipboardCheck,tab:'disputes',filter:'unopened'},
    {label:'송금 알림 복원 검토',count:data.disputes?.filter(c=>c.state==='review'&&c.canRestoreSent).length,icon:ReceiptText,tab:'disputes',filter:'restore'},
    {label:'검토 후 24시간 무응답',count:data.disputes?.filter(c=>canCloseUnconfirmed(c,serverNow)).length,icon:Clock3,tab:'disputes',filter:'unanswered',tone:'warn'},
    {label:'정산 미대조',count:summary.unchecked,icon:ClipboardCheck,tab:'settle',filter:'unchecked'}
  ].filter(t=>t.count)
  const base=participantUrl()
  const amounts = [
    {label:'수령 확인', amount:summary.received, color:'#1b64da'},
    {label:'연결 진행', amount:summary.active, color:'#64a8ff'},
    {label:'후원 대기', amount:summary.waiting, color:'#c9e2ff'},
    {label:'배정 보류', amount:summary.blocked, color:'#ffa927'},
    {label:'입금 미확인', amount:summary.unconfirmed, color:'#b465be'},
    {label:'마감 잔액', amount:summary.shortfall, color:'#b0b8c1'},
  ]
  const rate = summary.approved ? Math.floor(1000*summary.received/summary.approved)/10 : 0
  return <div className="op-home">
    {data.paymentReady===false&&<p className="error" role="alert">송금 정보 보호 설정을 확인하세요. 설정을 마치기 전까지 새 후원을 연결할 수 없습니다.</p>}
    <section className="box op-event">
      <div className="row op-event-title">
        <div>
          <span className="op-stage">{phases[config.stage as Phase]||phases.pre}</span>
          <h2>{config.name}</h2>
        </div>
        <button className="btn main" type="button" onClick={()=>go('settings')}><Settings2 size={18} aria-hidden="true"/>접수 설정</button>
      </div>
      {missing.length?<p className="op-prereq">접수 전 필요한 정보　<b>{missing.join(' · ')}</b></p>
        :<p>{config.date}　{config.place}　·　1인 최대 {won(config.cap)}</p>}
      <div className="op-channels">
        <button type="button" onClick={()=>go('mail')}><GraduationCap/>회원 인증 <b data-open={data.mail.open}>{data.mail.open?'열림':'닫힘'}</b></button>
        <button type="button" onClick={()=>go('settings')}><ReceiptText/>교통비 신청 <b data-open={!!config.accepting}>{config.accepting?'열림':'닫힘'}</b></button>
        <button type="button" onClick={()=>go('settings')}><HandHeart/>후원 연결 <b data-open={!!config.funding}>{config.funding?'열림':'닫힘'}</b></button>
        <button type="button" onClick={()=>go('taxi')}><CarTaxiFront/>택시 모집 <b data-open={!!activeTrips}>{activeTrips}회차</b></button>
      </div>
    </section>
    <ServiceHealth data={data} open={()=>go('mail')}/>
    <section className="box op-tasks">
      <div className="row">
        <h2>신청부터 수령까지</h2>
        {practiceAvailable&&<a className="btn soft" href="/admin/practice">신청·후원 연습<ChevronRight size={17} aria-hidden="true"/></a>}
        <span className="small">{serverNow?koreaTime.format(serverNow)+' 기준 · 한국 시각':'갱신 중'}</span>
      </div>
      <div className="op-steps">
        {steps.map(({key,label,count})=>
          <button type="button" key={key} data-active={count>0} onClick={()=>go('review',key)}>
            <span>{label}</span><strong>{count.toLocaleString('ko-KR')}<small>건</small></strong>
          </button>
        )}
      </div>
      {!!tasks.length&&<div className="op-actions">
        {tasks.map(({label,count,icon:Icon,tab,filter,tone})=>
          <button type="button" key={label} data-tone={tone} onClick={()=>go(tab,filter)}>
            <Icon size={17} aria-hidden="true"/>{label} <b>{count}건</b><ChevronRight size={15} aria-hidden="true"/>
          </button>
        )}
      </div>}
      <div className="row op-foot">
        <p className="small">{steps[0].count?'영수증 검토를 눌러 결제 금액을 확인하고 승인하세요.'
          :!queue.length?'학생이 제출한 영수증을 승인하면 후원자가 연결을 요청할 수 있습니다.'
          :!config.funding&&data.stats.waiting?'후원 대기 중인 신청이 있습니다. 후원 연결은 현재 닫혀 있습니다.'
          :config.funding&&!data.stats.waiting?'현재 후원자가 연결할 수 있는 신청이 없습니다.'
          :'분할 후원은 한 신청이 여러 단계에 표시될 수 있습니다.'}</p>
        <div>
          <a href={base+'#apply'} target="_blank" rel="noreferrer">신청 화면<ArrowUpRight size={16} aria-hidden="true"/></a>
          <a href={base+'#give'} target="_blank" rel="noreferrer">후원 화면<ArrowUpRight size={16} aria-hidden="true"/></a>
        </div>
      </div>
    </section>
    <section className="box op-funds">
      <div className="row">
        <h2>지원금 현황</h2>
        <button type="button" className="link" onClick={()=>go('review','')}>
          신청 {summary.count}건 · 개인 {summary.count-taxiCount}건 / 택시 {taxiCount}건
        </button>
      </div>
      <div className="row op-progress">
        <div>
          <span className="small">승인 금액 대비 수령률</span>
          <strong>{summary.approved ? rate+'%' : '승인 전'}</strong>
        </div>
        <div>
          <span className="small">승인 금액</span>
          <strong>{won(summary.approved)}</strong>
        </div>
      </div>
      <div className="op-breakdown" aria-hidden="true">
        {amounts.map(({label,amount,color})=>amount>0 &&
          <span key={label} style={{flex:amount,background:color}}/>
        )}
      </div>
      <dl>
        {amounts.map(({label,amount,color})=><div key={label}>
          <dt><i style={{background:color}} aria-hidden="true"/>{label}</dt>
          <dd>{won(amount)}</dd>
        </div>)}
      </dl>
      {!!(summary.blocked||summary.shortfall)&&<p className="small">배정 보류는 신고나 송금 확인으로 추가 후원이 중단된 잔액입니다. 마감 잔액은 추가 후원을 받지 않고 마감한 미배정액입니다.</p>}
      {summary.unconfirmed>0&&<div className="row">
        <p className="small">입금 미확인액은 수령액에서 제외하고 다시 배정하지 않습니다.</p>
        <button className="link" type="button" onClick={()=>go('settle','unconfirmed')}>미확인액 확인</button>
      </div>}
      <div className="row op-reconcile">
        <span>정산 대조 완료 <b>{summary.checked} / {summary.eligible}건</b></span>
        <button type="button" className="btn main" onClick={()=>go('settle','')}><FileSpreadsheet aria-hidden="true"/>정산 관리·엑셀 다운로드</button>
      </div>
    </section>
    {data.proofStorage&&<ProofStatus storage={data.proofStorage} run={run}/>}
  </div>
}

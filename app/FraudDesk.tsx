'use client'

import {useState} from 'react'
import {showCode,states,validDisputeText,won,type Dashboard,type RecordView} from './data'
import type {Run} from './Ride'
import './fraud-desk.css'

type Restriction=NonNullable<Dashboard['restriction']>
const time=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const stamp=(ms:number)=>Number.isFinite(ms)&&ms>0?time.format(ms):'시각 확인 중'
const clean=(value:string)=>value.normalize('NFKC').trim()
export function validReviewNote(value:string){
 const note=clean(value)
 return note.length>=5&&note.length<=150&&validDisputeText(note)
}
function ReviewNote({title,value,change}:{title:string;value:string;change:(value:string)=>void}){
 const invalid=!!value&&!validReviewNote(value)
 return <label className="field">
  <span>{title}</span>
  <input value={value} maxLength={150} onChange={e=>change(e.target.value)} aria-invalid={invalid}/>
  <span className={invalid?'small error':'small'}>5~150자 · 이름, 계좌, 연락처, 승인번호, 링크 등은 제외해 주세요.</span>
 </label>
}

function ReceiptAmounts({record:r}:{record:RecordView}){
 return r.receiptAmounts?.length?<ol className="fraud-amounts">{r.receiptAmounts.map((item,i)=>
  <li key={i}>
   <strong>증빙 {i+1} · {won(item.inbound+item.outbound)}</strong>
   <span>{[item.inbound?'오는 길 '+won(item.inbound):'',item.outbound?'귀갓길 '+won(item.outbound):''].filter(Boolean).join(' · ')}</span>
   <span className={item.mismatch||item.unverified?'fraud-alert':''}>
    {item.detected!=null?'판독 '+won(item.detected):'판독 금액 없음'}
    {item.mismatch?' · 금액 불일치':item.unverified?' · 직접 확인 필요':''}
   </span>
   {r.hasReceiptRef?.[i]&&<span>승인번호 입력됨</span>}
  </li>
 )}</ol>:null
}

export function DecisionHistory({record:r,hasRecordHead=false}:{record:RecordView;hasRecordHead?:boolean}){
 const decision=r.safetyDecision
 if(!decision)return null
 return <div className="fraud-history">
  <strong>{decision.duplicate?'중복 신청 반려':'별도 결제 확인 후 승인'} · {stamp(decision.at)}</strong>
  {(!hasRecordHead||r.note!==decision.note)&&<p>{decision.note}</p>}
 </div>
}

function ComparisonCard({record:r,title}:{record:RecordView;title:string}){
 return <section className="fraud-card">
  <h4>{title} · {states[r.state]}</h4>
  <span>{showCode(r.id)} · {stamp(r.created)}</span>
  <b>신청액 {won(r.amount)}</b>
  <DecisionHistory record={r}/>
  <ReceiptAmounts record={r}/>
  {r.state==='pending'&&r.proof?<div className="fraud-photos">
   {Array.from({length:r.proof},(_,i)=>{
    const url='/api?proof='+encodeURIComponent(r.id)+'&n='+i
    return <a key={i} href={url} target="_blank" rel="noreferrer">
     <img src={url} alt={title+' 증빙 '+(i+1)+' 원본 열기'} loading="lazy"/>
    </a>
   })}
  </div>:<span className="small">원본 없음 · 보관된 신청 내역으로 대조하세요.</span>}
 </section>
}

export function SafetyReview({record:r,queue}:{record:RecordView;queue:Map<string,RecordView>}){
 const [selected,select]=useState('')
 const ids=[...new Set((r.duplicates||[]).map(item=>item.id))]
 const current=ids.includes(selected)?selected:ids[0]
 const peer=current&&current!==r.id?queue.get(current):undefined
 const flagged=!!(r.safetyHold||r.reviewToken||ids.length||r.safetyReasons?.length)
 if(!flagged)return <ReceiptAmounts record={r}/>
 const reasons=[...new Set([...(r.safetyReasons||[]),...(r.duplicates||[]).filter(item=>item.id===current).map(item=>item.reason)])]
 return <section className="fraud-panel">
  <h3>승인 보류 · 결제 내역 대조</h3>
  {reasons.length>0&&<ul>{reasons.map(text=><li key={text}>{text}</li>)}</ul>}
  {ids.length>1&&<label className="field">비교할 신청 {ids.length}건
   <select value={current} onChange={e=>select(e.target.value)}>{ids.map(id=>
    <option key={id} value={id}>{id===r.id?'이 신청 안의 증빙':showCode(id)}</option>)}</select>
  </label>}
  {current===r.id&&<p>이 신청 안에 비슷한 증빙이 있어요. 각 사진의 결제 내역을 비교하세요.</p>}
  {current&&current!==r.id&&!peer&&<p role="alert">비교할 신청을 찾을 수 없습니다. 새로고침한 뒤 확인하세요.</p>}
  {current?<div className="fraud-columns">
   <ComparisonCard record={r} title="검토 중인 신청"/>
   {peer&&<ComparisonCard record={peer} title="비교할 신청"/>}
  </div>:<ReceiptAmounts record={r}/>}
  <p className="small">비교 대상마다 결제 시각, 이용 구간, 실결제액을 대조하세요. 같은 결제라면 실제 부담자를 확인하고 중복 신청을 반려하세요. 판단이 어려우면 보류를 유지하세요.</p>
 </section>
}

export function IndependentReview({reason,change,confirmed,check}:{reason:string;change:(v:string)=>void;confirmed:boolean;check:(v:boolean)=>void}){
 return <div className="fraud-panel">
  <ReviewNote title="승인 근거 · 대조한 항목과 확인 결과" value={reason} change={v=>{change(v);check(false)}}/>
  <label className="agree"><input type="checkbox" checked={confirmed} disabled={!validReviewNote(reason)} onChange={e=>check(e.target.checked)}/>
   <span>모든 주의 항목을 대조했고, 별도 결제이며 실제 부담액을 초과하거나 중복 지원되지 않음을 확인했습니다.</span>
  </label>
 </div>
}

type ReviewAction={title:string;label:string;prompt:string;action:string;success:string;values:{id?:string;rev:number};run:Run}
function RestrictionAction({title,label,prompt,action,success,values,run}:ReviewAction){
 const [note,setNote]=useState('')
 return <div className="fraud-action">
  <ReviewNote title={title} value={note} change={setNote}/>
  <button type="button" className={'btn '+(action==='restrictStudent'?'danger soft':'soft')} disabled={!validReviewNote(note)} onClick={()=>{
   if(window.confirm(prompt))void run(action,{...values,note:clean(note)},success)
  }}>{label}</button>
 </div>
}

export function RestrictStudent({record:r,run}:{record:RecordView;run:Run}){
 if(r.parent||r.restricted)return null
 return <details className="fraud-details">
  <summary>부정 수급 확인 시 신청 제한</summary>
  <p>고의로 중복 지원을 시도한 사실을 확인한 경우에만 사용하세요. 반려와 별도로 새 신청·승인·후원 연결이 제한되며 기존 송금과 수령 확인은 계속할 수 있습니다.</p>
  <RestrictionAction run={run} title="제한 사유 · 학생에게 공개" label="학생의 새 신청 제한" action="restrictStudent"
   values={{id:r.id,rev:r.rev}} prompt={showCode(r.id)+' 신청자의 부정 수급을 확인했나요? 새 신청과 후원 연결을 제한하고 학생에게 사유를 표시합니다.'}
   success="학생의 새 교통비 신청을 제한했습니다."/>
 </details>
}

export function RestrictionDesk({data,run,review}:{data:Dashboard;run:Run;review:(id:string)=>void}){
 if(!data.admin||!data.restrictions?.length)return null
 const rows=[...data.restrictions].sort((a,b)=>Number(!!b.appeal)-Number(!!a.appeal)||b.at-a.at)
 return <section className="box stack">
  <div className="row"><h2>신청 제한 {rows.length}건</h2><strong className="fraud-alert">이의 신청 {rows.filter(row=>row.appeal).length}건</strong></div>
  {rows.map(row=><details className="fraud-details" key={row.id+'-'+row.rev}>
   <summary>{row.appeal?'이의 신청 접수 · ':''}{showCode(row.id)} · {stamp(row.at)}</summary>
   <p><b>제한 사유</b>　{row.note}</p>
   {row.appeal&&<p><b>학생 의견</b>　{row.appeal}</p>}
   <button type="button" className="link" onClick={()=>review(row.id)}>근거 신청 보기</button>
   <RestrictionAction run={run} title="해제 사유" label="신청 제한 해제" action="liftRestriction"
    values={{id:row.id,rev:row.rev}} prompt={showCode(row.id)+' 신청자의 제한을 해제할까요? 보류된 증빙은 별도로 검토해 주세요.'}
    success="학생의 신청 제한을 해제했습니다."/>
  </details>)}
 </section>
}

export function StudentRestriction({restriction,run}:{restriction:Restriction;run:Run}){
 return <section className="fraud-panel">
  <h2>교통비 신청이 제한됐어요</h2>
  <p>{stamp(restriction.at)} · {restriction.note}</p>
  <p>새 신청과 승인, 새 후원 연결이 중단됐어요. 이미 연결된 건의 송금과 수령 확인은 계속할 수 있어요.</p>
  {restriction.appeal?<p role="status"><b>이의 신청 접수 완료</b>　{restriction.appeal}</p>:<>
   <p>착오가 있다면 운영자가 다시 확인할 수 있도록 사유를 남겨 주세요.</p>
   <RestrictionAction run={run} title="이의 신청 사유" label="이의 신청하기" action="appealRestriction"
    values={{rev:restriction.rev}} prompt="이 내용으로 운영자에게 재검토를 요청할까요?" success="이의 신청을 접수했어요."/>
  </>}
 </section>
}

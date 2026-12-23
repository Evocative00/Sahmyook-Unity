'use client'

import {useState} from 'react'
import {ChevronDown, LockKeyhole, Search} from 'lucide-react'
import {disputeCategories, showCode, validDisputeText, won, type Dashboard, type Dispute} from './data'
import {koreaStamp} from './ledger'
import type {Run} from './Ride'
import './dispute-desk.css'

type Props={data:Dashboard;run:Run;review:(id:string)=>void;initial:string}
type CaseProps={item:Dispute;run:Run}
type Result='paid'|'released'|'cancelled'

const stateNames={open:'신고 접수',review:'검토 중',paid:'수령 확인',released:'연결 해제',cancelled:'신청 취소'}
const roles={student:'학생',donor:'후원자',operator:'운영자',legacy:'이전 신고 · 역할 미확인'}
const outcomes={
  paid:'학생이 확인한 전액을 수령액에 반영하고 신고를 종결합니다.',
  released:'이 연결을 해제하고 해당 금액을 후원 대기로 돌립니다. 다른 신고가 남아 있으면 추가 연결은 계속 보류됩니다.',
  cancelled:'신청 전체를 취소합니다. 해당 금액을 다시 배정하지 않습니다.'
}
const active=(c:Dispute)=>c.state==='open'||c.state==='review'
const ready=(c:Dispute)=>c.studentAnswer===c.donorAnswer && (c.studentAnswer==='none'||c.studentAnswer==='paid')
const issue=(c:Dispute)=>c.studentAnswer==='issue'||c.donorAnswer==='issue'||
  !!(c.studentAnswer&&c.donorAnswer&&c.studentAnswer!==c.donorAnswer)

function Decision({item:c,run}:CaseProps){
  const [reason,setReason]=useState('')
  const [error,setError]=useState('')
  if(c.state==='open'){
    return <div className="row dd-action">
      <span>검토를 시작해도 추가 후원 연결은 보류됩니다.</span>
      <button type="button" className="btn main" onClick={()=>{
        if(confirm('신고 '+showCode(c.id)+' · '+won(c.amount)+'\n이 신고의 검토를 시작할까요?'))
          void run('startDispute',{id:c.id,version:c.version},'신고 검토를 시작했습니다.')
      }}>검토 시작</button>
    </div>
  }
  if(c.state!=='review')return <div className="dd-resolution">
    <b>처리 사유 · 양측 공개</b><p>{c.resolution||'기록된 처리 사유가 없습니다.'}</p>
  </div>
  if(!ready(c))return <div className="dd-pause">
    <strong>{issue(c)?'추가 확인 필요':'양측 답변 대기'}</strong>
    <p>{issue(c)?'양측의 답변이 다르거나 해결되지 않은 문제가 있습니다.':'학생과 후원자가 각각 입금 내역과 송금 여부를 확인해야 합니다.'} 양측이 같은 결과를 확인할 때까지 수령 처리와 재배정을 보류합니다.</p>
  </div>

  const allowed:Result[]=c.studentAnswer==='paid'?['paid']:c.legacyDirect?['released','cancelled']:['released']
  function finish(result:Result){
    const resolution=reason.normalize('NFKC').trim()
    if(resolution.length<2||resolution.length>160){setError('처리 사유를 2~160자로 입력하세요.');return}
    if(!validDisputeText(resolution)){
      setError('계좌번호, 연락처, 링크를 제외하고 입력하세요.');return
    }
    if(!confirm(['신고 '+showCode(c.id)+' · '+won(c.amount),outcomes[result],
      '학생과 후원자에게 전달할 사유',resolution,'이 내용으로 처리할까요?'].join('\n')))return
    void run('finishDispute',{id:c.id,version:c.version,result,resolution,confirm:true},stateNames[result]+' 처리로 신고를 종결했습니다.')
  }
  return <div className="dd-end">
    <label className="field">
      처리 사유 · 학생과 후원자에게 공개
      <input value={reason} required minLength={2} maxLength={160} autoComplete="off" aria-invalid={!!error}
        placeholder="개인정보를 제외한 확인 결과 (2~160자)" onChange={e=>{setReason(e.target.value);setError('')}}/>
      <span className="muted">신고 원문이나 이름, 계좌번호, 연락처, 링크를 적지 마세요.</span>
    </label>
    {error&&<p className="error" role="alert">{error}</p>}
    {allowed.map(result=><div key={result} className="row dd-action">
      <span>{outcomes[result]}</span>
      <button type="button" className={result==='cancelled'?'btn soft danger':'btn main'} onClick={()=>finish(result)}>
        {result==='paid'?'수령 확인 후 종결':result==='released'?'연결 해제 후 종결':'신청 취소 후 종결'}
      </button>
    </div>)}
  </div>
}

function CaseRow({item:c,run,review}:CaseProps&Pick<Props,'review'>){
  const badge=!active(c)?'closed':issue(c)?'issue':ready(c)?'ready':'waiting'
  const labels=badge==='closed'?stateNames[c.state]+' 종결':badge==='issue'?'추가 확인':badge==='ready'?'양측 일치':'답변 대기'
  return <details className="dd-case">
    <summary>
      <span className="dd-main"><strong>{disputeCategories[c.category]}</strong><small>신고 {showCode(c.id)}</small></span>
      <span className="dd-when">{active(c)?stateNames[c.state]:'처리 완료'}<small>{koreaStamp(c.opened).slice(0,16)} 접수</small></span>
      <strong className="dd-amount">{won(c.amount)}</strong>
      <span className="dd-status" data-tone={badge}>{labels}</span>
      <ChevronDown size={18} aria-hidden="true"/>
    </summary>
    <div className="dd-content">
      <div className="row dd-ids">
        <span>신청 {showCode(c.parent)}</span><span>연결 {showCode(c.ref)}</span>
        <button type="button" className="link" onClick={()=>review(c.parent)}>신청 내역 보기</button>
      </div>
      <div className="dd-private">
        <div className="row"><b>신고자 · {roles[c.role||'legacy']}</b><span><LockKeyhole size={15} aria-hidden="true"/>운영자 전용</span></div>
        <p>{c.detail||'등록된 상세 내용이 없습니다.'}</p>
      </div>
      <div className="dd-answers">
        {(['student','donor'] as const).map(role=>{
          const student=role==='student'
          const answer=student?c.studentAnswer:c.donorAnswer
          const at=student?c.studentAt:c.donorAt
          const words={'':'답변 대기',paid:student?'전액 수령 확인':'전액 송금 확인',
            none:student?'미수령 · 이체 중단 확인':'미송금 · 이체 중단 확인',issue:'문제 미해결'}
          return <div key={role}><span>{roles[role]} 답변</span><b>{words[answer]}</b>
            {at>0&&<small>{koreaStamp(at)}</small>}
          </div>
        })}
      </div>
      <div>
        <h3>처리 이력</h3>
        <ol className="dd-history">
          <li>신고 접수 <span>{koreaStamp(c.opened)}</span></li>
          {c.reviewed>0&&<li>검토 시작 <span>{koreaStamp(c.reviewed)}</span></li>}
          {c.closed>0&&<li>{stateNames[c.state]} 종결 <span>{koreaStamp(c.closed)}</span></li>}
        </ol>
      </div>
      <Decision key={c.version} item={c} run={run}/>
    </div>
  </details>
}

export function DisputeDesk({data,run,review,initial}:Props){
  const [filter,setFilter]=useState(initial==='open'?'active':initial==='ready'?'ready':'all')
  const [query,setQuery]=useState(initial.startsWith('ref:')?initial.slice(4):'')
  const [limit,setLimit]=useState(20)
  if(!data.admin)return null
  const cases=data.disputes||[]
  const term=query.replace(/[\s-]/g,'').toUpperCase()
  const rows=cases.filter(c=>{
    if(term&&![c.id,c.ref,c.parent].some(id=>id.toUpperCase().includes(term)))return false
    switch(filter){
      case 'all':return true
      case 'active':return active(c)
      case 'closed':return !active(c)
      case 'issue':return active(c)&&issue(c)
      case 'ready':return c.state==='review'&&ready(c)
      default:return c.state===filter
    }
  }).sort((a,b)=>Number(active(b))-Number(active(a))||(active(a)?a.opened-b.opened:b.closed-a.closed))
  const pending=cases.filter(active)
  return <section className="dd-area">
    <div className="box dd-head">
      <div className="row"><h2>신고 관리</h2><span className="small">{koreaStamp(data.serverNow)} 기준 · 한국 시각</span></div>
      <div className="dd-metrics">
        <div>미종결<strong>{pending.length}건</strong></div>
        <div>추가 확인<strong>{pending.filter(issue).length}건</strong></div>
        <div>미종결 금액<strong>{won(pending.reduce((sum,c)=>sum+c.amount,0))}</strong></div>
      </div>
      <p>미종결 신고는 먼저 접수된 순서로 표시합니다. 학생과 후원자가 전액 입금 또는 미송금과 이체 중단을 함께 확인한 뒤 종결할 수 있습니다.</p>
      <div className="dd-filters">
        <label><Search size={18} aria-hidden="true"/><input type="search" value={query} onChange={e=>{setQuery(e.target.value);setLimit(20)}}
          aria-label="신고·신청·연결 번호 검색" placeholder="신고·신청·연결 번호 검색"/></label>
        <select aria-label="신고 상태" value={filter} onChange={e=>{setFilter(e.target.value);setLimit(20)}}>
          <option value="all">전체 상태</option><option value="active">미종결 전체</option>
          <option value="open">신고 접수</option><option value="review">검토 중</option>
          <option value="issue">추가 확인</option><option value="ready">종결 검토 가능</option>
          <option value="closed">종결 전체</option><option value="paid">수령 확인 종결</option>
          <option value="released">연결 해제 종결</option><option value="cancelled">신청 취소 종결</option>
        </select>
        <button className="link" type="button" onClick={()=>{setFilter('all');setQuery('');setLimit(20)}}>조건 초기화</button>
      </div>
    </div>
    <h3 aria-live="polite">신고 {rows.length}건</h3>
    {!rows.length?<div className="box dd-empty">{cases.length?'조건에 맞는 신고가 없습니다.':'접수된 신고가 없습니다.'}</div>
      :<div className="dd-list">{rows.slice(0,limit).map(item=>
        <CaseRow key={item.id} item={item} run={run} review={review}/>
      )}</div>}
    {limit<rows.length&&<button type="button" className="btn soft" onClick={()=>setLimit(v=>v+20)}>신고 더 보기</button>}
  </section>
}

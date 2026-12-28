'use client'
import {useState} from 'react'
import {ChevronDown,FileSpreadsheet,Search,CheckCheck,RotateCcw,SlidersHorizontal} from 'lucide-react'
import {showCode,won,states,type Dashboard,type ReconciliationEvent} from './data'
import {claimKind,claimKinds,defaultFilter,filterLedger,koreaStamp,ledger,statusFilters,totals,type LedgerFilter,type LedgerRow} from './ledger'
import type {Run} from './Ride'
import './settlement.css'

type Props={data:Dashboard;run:Run;initial:string;review:(id:string)=>void}
const pageSize=20
const clock=(ms:number)=>koreaStamp(ms).slice(5,16).replace('-','/')

export function Entry({row,run,review,log}:{row:LedgerRow;run:Run;review:Props['review'];log:ReconciliationEvent[]}){
  const {request:r,received,review:badge,label,checked,eligible,connections}=row
  function reconcile(){
    const prompt=checked?'이 신청을 미대조 상태로 되돌릴까요?':'후원 연결별 금액과 학생 수령액을 대조했나요?'
    if(!confirm([showCode(r.id)+' · 수령 '+won(received),prompt,'대조 이력만 변경됩니다.'].join('\n')))return
    void run('reconcile',{id:r.id,rev:r.rev,checked:!checked,version:r.reconciliation?.version||0,amount:received},
      checked?'대조를 취소했습니다.':'수령액 대조를 완료했습니다.')
  }
  return <details className="st-item">
    <summary>
      <span className="st-id"><b>{showCode(r.id)}</b><small>{claimKinds[claimKind(r)]} · {clock(r.created)}</small></span>
      <span className="st-state">{label}{row.unconfirmed>0&&<small>미확인 {won(row.unconfirmed)}</small>}</span>
      <span className="st-amount"><b>{won(received)}</b><small>신청 {won(r.amount)}</small></span>
      <span className="st-badge" data-kind={row.mismatch?'error':checked?'ok':eligible?'due':'other'}>{badge}</span>
      <ChevronDown size={18} aria-hidden="true"/>
    </summary>
    <div className="st-detail">
      <div className="row">
        <strong>{r.settlement?'택시 정산 '+showCode(r.settlement):claimKinds[claimKind(r)]+' 교통비'}</strong>
        <button type="button" className="link" onClick={()=>review(r.id)}>신청 내역 보기</button>
      </div>
      <p className="small">{koreaStamp(r.created)} 접수 · 한국 시각</p>
      <dl>{[['승인 금액',row.approved],['수령 확인',received],['연결 진행',row.active],['후원 대기',row.waiting],['배정 보류',row.blocked],['입금 미확인',row.unconfirmed],['마감 잔액',row.shortfall]].map(([k,v])=>
        <div key={k}><dt>{k}</dt><dd>{won(Number(v))}</dd></div>)}</dl>
      {connections.length>0&&<div>
        <h3>후원 연결 {connections.length}건</h3>
        {connections.map(p=><div className="st-sub" key={p.id}><span>{showCode(p.id)}<small>{koreaStamp(p.changed)}</small></span>
          <span>{states[p.state]}</span><b>{won(p.amount)}</b></div>)}
      </div>}
      {log.length>0&&<div>
        <h3>대조 이력</h3>
        {log.map(e=><div className="st-sub" key={e.version}>
          <span>{koreaStamp(e.at)}</span><span>{e.checked?'대조 완료':'대조 취소'}</span><b>{won(e.amount)}</b>
        </div>)}
      </div>}
      {row.mismatch?<p className="error">연결별 금액과 신청 기록이 일치하지 않아 대조할 수 없습니다. 신청 내역을 확인하세요.</p>
        :r.frozen?<p className="small">종료된 연결의 송금 신고를 먼저 확인해 주세요. 확인이 끝나면 수령액을 대조할 수 있어요.</p>
        :eligible?<div className="row">
          <span className="small">학생 수령액 <b>{won(received)}</b></span>
          <button type="button" className={'btn '+(checked?'soft':'main')} onClick={reconcile}>
            {checked?<RotateCcw/>:<CheckCheck/>}{checked?'대조 취소':'대조 완료 처리'}
          </button>
        </div>:!!row.approved&&<p className="small">{r.state==='unconfirmed'?'수령 확인액이 없어 대조 대상에서 제외됩니다.':'신청을 마감한 뒤 수령 확인액만 대조할 수 있습니다.'}</p>}
    </div>
  </details>
}

export function Settlement({data,run,initial,review}:Props){
  const [filter,setFilter]=useState<LedgerFilter>({...defaultFilter,status:initial==='unchecked'||initial==='mismatch'||initial==='unconfirmed'?initial:'all'})
  const [page,setPage]=useState(1),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
  const invalid=!!(filter.from&&filter.to&&filter.to<filter.from)
  const all=data.queue.map(ledger),rows=filterLedger(all,filter),s=totals(rows)
  const filtered=Object.keys(defaultFilter).some(key=>filter[key as keyof LedgerFilter]!==defaultFilter[key as keyof LedgerFilter])
  const pages=Math.max(1,Math.ceil(rows.length/pageSize)),current=Math.min(pages,page)
  const history=new Map<string,ReconciliationEvent[]>()
  for(const e of data.reconciliationLog||[]){
    const log=history.get(e.id)||[];log.push(e);history.set(e.id,log)
  }
  const update=(change:Partial<LedgerFilter>)=>{setPage(1);setMessage('');setFilter({...filter,...change})}
  async function download(){
    if(busy||invalid)return
    setBusy(true);setMessage('')
    try{
      // Revalidate the owner and the selected records at the point of export.
      const [response,{downloadSettlement}]=await Promise.all([
        fetch('/api',{cache:'no-store',headers:{'x-ride-console':'1'}}),import('./settlement-export')
      ])
      if(!response.ok)throw Error()
      const latest:Dashboard=await response.json()
      if(!latest.admin||!latest.reconciliationLog)throw Error()
      const selected=filterLedger(latest.queue.map(ledger),filter)
      if(data.config.rev!==latest.config.rev||JSON.stringify(rows)!==JSON.stringify(selected)){
        setMessage('조회 중 내역이 바뀌었습니다. 새로고침 후 금액을 확인하고 다시 내려받으세요.');return
      }
      downloadSettlement(latest,selected,filter)
      setMessage('신청 '+selected.length+'건의 엑셀 파일을 만들었습니다. 기기의 다운로드 목록을 확인하세요.')
    }catch{
      setMessage('엑셀 파일을 만들지 못했습니다. 운영자 로그인과 네트워크를 확인하고 다시 시도하세요.')
    }finally{setBusy(false)}
  }
  return <section className="stack st-area">
    <div className="box st-head">
      <div className="row">
        <div><h2>정산 관리</h2><span className="small">{koreaStamp(data.serverNow)} 기준 · 한국 시각</span></div>
        <button type="button" className="btn main" disabled={busy||invalid} onClick={download}>
          <FileSpreadsheet/>{busy?'파일 만드는 중…':'엑셀 다운로드'}
        </button>
      </div>
      <p>학생의 수령 확인액과 후원 연결 내역을 비교해 대조 완료로 표시하세요. 실제 송금과 은행 거래 조회는 지원하지 않습니다.</p>
      <fieldset disabled={busy} className="st-filters">
        <div className="st-inputs">
          <label className="st-query"><Search size={18} aria-hidden="true"/><input type="search" aria-label="신청·연결·택시 정산 번호" placeholder="신청·연결·택시 정산 번호" value={filter.term} onChange={e=>update({term:e.target.value})}/></label>
          <select aria-label="교통비 유형" value={filter.kind} onChange={e=>update({kind:e.target.value})}>
            <option value="">전체 유형</option>
            {Object.entries(claimKinds).map(([value,text])=><option key={value} value={value}>{value==='personal'?'개인 전체':text}</option>)}
          </select>
          <select aria-label="정산 상태" value={filter.status} onChange={e=>update({status:e.target.value as LedgerFilter['status']})}>
            {Object.entries(statusFilters).map(([k,v])=><option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div className="st-dates">
          <label>접수 시작일<input type="date" value={filter.from} onChange={e=>update({from:e.target.value})}/></label>
          <label>접수 종료일<input type="date" value={filter.to} onChange={e=>update({to:e.target.value})}/></label>
          <button className="link" type="button" onClick={()=>update(defaultFilter)}><SlidersHorizontal size={16} aria-hidden="true"/>조건 초기화</button>
        </div>
        {invalid&&<span className="error" role="alert">종료일을 시작일과 같거나 이후로 선택하세요.</span>}
      </fieldset>
      <div className="st-sums">
        <div><span>승인 금액</span><b>{won(s.approved)}</b></div>
        <div><span>수령 확인</span><b>{won(s.received)}</b></div>
        <div><span>미대조 {s.unchecked}건</span><b>{won(s.uncheckedAmount)}</b></div>
        <div><span>대조 완료 {s.checked}건</span><b>{won(s.checkedAmount)}</b></div>
      </div>
      {s.unconfirmed>0&&<p className="small">입금 미확인액 <b>{won(s.unconfirmed)}</b>은 수령액과 정산 대조에서 제외됩니다. 이 금액은 다시 배정하지 않습니다.</p>}
      <p className="small">엑셀에 {filtered?'검색 결과':'전체 신청'} <b>{s.count}건</b>을 모두 담습니다. 신청 번호와 금액이 포함되니 파일은 운영자만 보관하세요.</p>
      {message&&<p role="status" className="st-message">{message}</p>}
    </div>
    <div className="st-book">
      <div className="row"><h3>{filtered?'검색 결과':'전체 신청'} {s.count}건</h3>
        <span className="small">한 건을 누르면 연결 내역과 대조 이력이 열립니다.</span></div>
      {!!s.mismatch&&<p className="error">금액 불일치 {s.mismatch}건이 있습니다. 정산 상태에서 해당 내역을 확인하세요.</p>}
      {!rows.length?<div className="box st-none">{!all.length?'아직 정산할 신청이 없습니다.':'조건에 맞는 신청이 없습니다.'}</div>
        :<div className="st-list">
          <div className="st-columns" aria-hidden="true"><span>신청 번호 · 접수 시각</span><span>신청 상태</span><span>수령액 / 신청액</span><span>정산 대조</span></div>
          {rows.slice((current-1)*pageSize,current*pageSize).map(row=><Entry key={row.request.id} row={row} run={run} review={review} log={history.get(row.request.id)||[]}/>)}
        </div>}
      {pages>1&&<div className="row st-pager">
        <button className="btn soft" type="button" disabled={current<=1} onClick={()=>setPage(current-1)}>이전</button>
        <span>{current} / {pages} 페이지</span>
        <button className="btn soft" type="button" disabled={current>=pages} onClick={()=>setPage(current+1)}>다음</button>
      </div>}
    </div>
  </section>
}

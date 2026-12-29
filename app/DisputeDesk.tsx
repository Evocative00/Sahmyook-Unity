'use client'

import {useMemo,useState} from 'react'
import {ChevronDown, GraduationCap, Heart, LockKeyhole, Search} from 'lucide-react'
import {showCode, validDisputeText, won, type Dashboard, type Dispute, type DisputeParty} from './data'
import {historyIndex,previousCases,type HistoryIndex} from './dispute-history'
import {disputePause,disputeTitle} from './Dispute'
import {koreaStamp} from './ledger'
import {canCloseUnconfirmed,unansweredDelay} from './unresponsive'
import {OperatorNote} from './OperatorNote'
import type {Run} from './Ride'
import './dispute-desk.css'

type Props={data:Dashboard;run:Run;review:(id:string)=>void;initial:string}
type CaseProps={item:Dispute;run:Run;data:Dashboard}
type Result='paid'|'released'|'cancelled'|'unconfirmed'

const stateNames={open:'신고 접수',review:'검토 중',paid:'수령 확인',released:'연결 해제',cancelled:'신청 취소',unconfirmed:'미확인 종료',restored:'송금 알림 복원'}
const decisionNames={paid:'수령 확인 후 종결',released:'연결 해제 후 종결',cancelled:'신청 취소 후 종결',unconfirmed:'미확인 종료'}
const closedLabel=(c:Dispute)=>stateNames[c.state]+(c.state==='unconfirmed'||c.state==='restored'?'':' 종결')
const roles={auto:'48시간 자동 마감',student:'학생',donor:'후원자',operator:'운영자',legacy:'이전 신고 · 역할 미확인'}
const outcomes={
  paid:'학생이 확인한 전액을 수령액에 반영하고 신고를 종결합니다.',
  released:'이 연결을 해제합니다. 신청이 열려 있고 다른 신고가 없으면 해당 금액을 후원 대기로 돌립니다.',
  cancelled:'신청 전체를 취소합니다. 해당 금액을 다시 배정하지 않습니다.',
  unconfirmed:'입금 여부를 확인하지 못한 이 금액은 수령액에 포함하지 않고 다른 후원자에게도 배정하지 않습니다.'
}
const active=(c:Dispute)=>c.state==='open'||c.state==='review'
const ready=(c:Dispute)=>c.studentAnswer===c.donorAnswer && (c.studentAnswer==='none'||c.studentAnswer==='paid')
const issue=(c:Dispute)=>c.studentAnswer==='issue'||c.donorAnswer==='issue'||
  !!(c.studentAnswer&&c.donorAnswer&&c.studentAnswer!==c.donorAnswer)

function Reopen({item:c,run,data}:CaseProps){
  const request=data.queue.find(r=>r.id===c.parent)
  const connection=c.parent===c.ref?request:request?.parts?.find(p=>p.id===c.ref)
  const later=data.disputes?.some(d=>d.ref===c.ref&&d.id!==c.id&&(active(d)||d.closed>c.closed))
  if(later)return <p className="small">재검토 이력이 있습니다. 같은 연결의 최신 신고를 확인하세요.</p>
  if(!request||!['unconfirmed','ready'].includes(request.state)||connection?.state!=='unconfirmed')return null
  if(request.reconciliation?.checked)return <p className="small">대조가 끝난 신청입니다. 입금 제보를 재검토하려면 정산 관리에서 먼저 대조를 취소하세요.</p>
  return <OperatorNote label="재검토 사유" action="재검토 시작" context={'신고 '+showCode(c.id)+' · '+won(c.amount)}
    description={'기존 기록을 보존하고 양측에 입금 여부를 다시 확인합니다. '+disputePause}
    onConfirm={note=>void run('reopenDispute',{id:c.id,version:c.version,note,confirm:true},'새 신고로 재검토를 시작했습니다.')}/>
}

function ReleaseUnopened({item:c,run}:CaseProps){
  const [checked,setChecked]=useState(false)
  function release(){
    if(!checked||!confirm([
      '신고 '+showCode(c.id)+' · '+won(c.amount),
      '이 연결만 해제하고 신고 금액을 후원 대기로 돌립니다. 기존 수령액은 유지됩니다.',
      '학생과 후원자에게 처리 결과를 알립니다. 신고를 종결할까요?'
    ].join('\n')))return
    void run('releaseUnopenedDispute',{id:c.id,version:c.version,unopenedOnly:true,confirm:true},
      '신고를 종결하고 '+won(c.amount)+'을 후원 대기로 돌렸습니다.')
  }
  return <section className="dd-restore" aria-label="계좌 미열람 연결 해제">
    <h3>계좌 미열람 · 송금 표시 없음</h3>
    <p>계좌 제공 동의 후 30분 이상 지났습니다. 학생은 미수령으로 답했고 후원자는 아직 답변하지 않았습니다.</p>
    <p>이 연결의 <b>{won(c.amount)}</b>만 후원 대기로 돌립니다. 기존 수령액과 다른 연결은 유지되며 계좌 재등록이 필요하면 학생에게 자동으로 안내합니다.</p>
    <label className="agree">
      <input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>
      <span>신고 원문과 답변을 확인했습니다. 별도로 송금이나 입금이 있었다는 제보가 없습니다.</span>
    </label>
    <button type="button" className="btn main" disabled={!checked} onClick={release}>연결 해제 및 후원 대기 전환</button>
  </section>
}

function RestoreSent({item:c,run,data}:CaseProps){
  const [checked,setChecked]=useState(false)
  const senderName=c.category==='duplicate'
  const sentAt=data.queue.find(r=>r.id===c.parent)?.parts?.find(p=>p.id===c.ref)?.reportedAt
  function restore(){
    if(!checked||!confirm([
      '신고 '+showCode(c.id)+' · '+won(c.amount),
      ...(senderName?['입금자명 변경 문의로 처리합니다. 기존 입금 확인 팝업이 있다면 함께 종료됩니다.']:[]),
      '신고를 종결하고 홈 후원 진행액에 수령 확인 대기로 다시 포함합니다.',
      '학생 수령액과 기존 연결은 유지됩니다. 송금 알림을 복원하고 양측에 결과를 알릴까요?'
    ].join('\n')))return
    void run('restoreSentDispute',{id:c.id,version:c.version,confirm:true,
      ...(senderName?{senderNameOnly:true}:{delayOnly:true})},'신고를 종결하고 송금 알림을 복원했습니다.')
  }
  return <section className="dd-restore" aria-label="송금 알림 복원">
    <h3>{senderName?'입금자명 변경만 문의한 신고인가요?':'학생의 수령 확인만 늦어졌나요?'}</h3>
    {senderName&&<strong>‘중복 송금’으로 접수된 신고입니다. 실제로 두 번 보냈을 가능성이 있거나 내용이 불분명하면 복원을 보류하세요.</strong>}
    {c.donorAnswer==='issue'&&<strong>후원자가 ‘아직 문제가 있어요’를 선택했습니다. 다른 문제가 남아 있으면 처리를 보류하세요.</strong>}
    <p>홈 후원 진행액에 <b>{won(c.amount)}</b>을 ‘수령 확인 대기’로 다시 반영합니다. 수령을 확정하거나 다른 후원자에게 재배정하지 않습니다.</p>
    <small>{sentAt&&data.serverNow-sentAt>=48*3600000
      ?'기존 송금 알림 후 48시간이 지나 복원 직후 미확인으로 자동 마감될 수 있습니다.'
      :'기존 송금 알림 시각'+(sentAt?'('+koreaStamp(sentAt)+')':'')+'부터 48시간 동안 학생의 응답이 없으면 자동 마감됩니다.'}</small>
    <label className="agree">
      <input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>
      <span>{senderName
        ?'신고 원문과 답변에서 입금자명 변경만 문의한 것을 확인했습니다. 중복 송금, 미입금, 금액 차이를 의심할 내용은 없습니다.'
        :'신고 원문과 답변을 확인했습니다. 수령 확인 지연 외에 미입금, 금액 차이, 중복 송금 등 다른 문제는 없습니다.'}</span>
    </label>
    <button type="button" className="btn main" disabled={!checked} onClick={restore}>신고 종결 및 송금 알림 복원</button>
  </section>
}

function Decision({item:c,run,data}:CaseProps){
  const [reason,setReason]=useState('')
  const [error,setError]=useState('')
  const [contacted,setContacted]=useState(false)
  if(c.state==='open'){
    return <div className="row dd-action">
      <span>{disputePause}</span>
      <button type="button" className="btn main" onClick={()=>{
        if(confirm('신고 '+showCode(c.id)+' · '+won(c.amount)+'\n학생과 후원자에게 알림이 갑니다. 검토를 시작할까요?'))
          void run('startDispute',{id:c.id,version:c.version},'신고 검토를 시작했습니다.')
      }}>검토 시작</button>
    </div>
  }
  if(c.state!=='review')return <>
    <div className="dd-resolution">
      <b>처리 사유 · 양측 공개</b><p>{c.resolution||'기록된 처리 사유가 없습니다.'}</p>
    </div>
    {c.state==='unconfirmed'&&<Reopen item={c} run={run} data={data}/>}
  </>
  const unanswered=canCloseUnconfirmed(c,data.serverNow)
  const action=c.canReleaseUnopenedDispute?<ReleaseUnopened item={c} run={run} data={data}/>:
    c.canRestoreSent&&<RestoreSent item={c} run={run} data={data}/>
  if(c.canReleaseOnce&&!unanswered&&c.studentAnswer==='none'&&!c.donorAnswer)return <div className="dd-pause">
    <strong>후원자 미응답 · 송금 여부 미확인</strong>
    <p>{data.queue.find(r=>r.id===c.parent)?.parts?.find(p=>p.id===c.ref)?.reportedAt
      ?'후원자가 송금 완료를 표시했습니다.':'후원자가 계좌를 열었지만 송금 완료 표시는 없습니다.'} 기존 연결을 해제하면 중복 입금될 수 있습니다. 기존 답변과 이력을 보존하고 양측에 추가 송금 중단을 안내합니다.</p>
    <div className="row">
      <span>이 신고 한 건만 다른 후원자에게 연결될 수 있도록 합니다.</span>
      <button type="button" className="btn soft" onClick={()=>{
        if(confirm('신고 '+showCode(c.id)+' · '+won(c.amount)+'\n후원자 미응답으로 송금 여부가 확인되지 않았습니다. 중복 입금 위험이 있습니다.\n기존 연결을 해제하고 이 건만 후원 대기로 돌릴까요?'))
          void run('releaseDisputeOnce',{id:c.id,version:c.version,confirm:true},'기존 연결을 해제하고 후원 대기로 돌렸습니다.')
      }}>이번 건만 후원 대기로 전환</button>
    </div>
  </div>
  if(!ready(c)&&!unanswered)return action||<div className="dd-pause">
    <strong>{issue(c)?'추가 확인 필요':'양측 답변 대기'}</strong>
    <p>{issue(c)?'양측 답변이 다르거나 문제가 남았습니다. 계좌번호와 다른 거래를 가린 이체확인증과 입금 내역에서 거래 시각·금액·처리 결과를 대조하세요.':'학생과 후원자가 각각 입금 내역과 송금 여부를 확인해야 합니다.'} 양측이 같은 결과를 확인할 때까지 수령 처리와 재배정을 보류합니다.</p>
    {!issue(c)&&c.reviewed>0&&(!c.studentAnswer||!c.donorAnswer)&&
      <p>검토 시작 24시간 후({koreaStamp(c.reviewed+unansweredDelay)})에도 답변이 없으면 양측에 연락을 시도한 뒤 미확인 종료할 수 있습니다.</p>}
  </div>
  const parent=data.queue.find(r=>r.id===c.parent)
  const closedBalance=!!(parent?.parts?.length&&parent.remaining===0&&
    parent.parts.reduce((sum,p)=>sum+p.amount,0)<parent.amount)
  const allowed:Result[]=unanswered?['unconfirmed']:c.studentAnswer==='paid'?['paid']:c.legacyDirect?['released','cancelled']:
    closedBalance&&parent?.parts?.length===1?['cancelled']:['released']
  const explanation=(result:Result)=>result==='released'&&closedBalance?
    '이 연결만 해제하고 이전에 마감한 잔액은 다시 배정하지 않습니다.':outcomes[result]
  function finish(result:Result){
    if(result==='unconfirmed'&&!contacted)return
    const resolution=reason.normalize('NFKC').trim()
    if(resolution.length<2||resolution.length>160){setError('처리 사유를 2~160자로 입력하세요.');return}
    if(!validDisputeText(resolution)){
      setError('계좌번호, 연락처, 링크를 제외하고 입력하세요.');return
    }
    if(!confirm(['신고 '+showCode(c.id)+' · '+won(c.amount),explanation(result),
      '학생과 후원자에게 전달할 사유',resolution,'이 내용으로 처리할까요?'].join('\n')))return
    void run('finishDispute',{id:c.id,version:c.version,result,resolution,confirm:true,
      ...(result==='unconfirmed'?{contacted:true}:{})},stateNames[result]+' 처리로 신고를 종결했습니다.')
  }
  return <div className="dd-end">
    {action}
    {unanswered&&<>
      <div className="dd-pause">
        <strong>{action?'미확인 종료 · ':''}검토 시작 후 24시간 경과 · 답변 누락</strong>
        <p>한쪽 이상이 답변하지 않았습니다. 양측에 추가 송금 중단을 안내하고 거래 내역을 확인해 주세요.</p>
      </div>
      <label className="agree"><input type="checkbox" checked={contacted} onChange={e=>setContacted(e.target.checked)}/>
        <span>학생과 후원자 모두에게 연락을 시도했지만 입금 여부를 확인하지 못했습니다.</span>
      </label>
    </>}
    <label className="field">
      처리 사유 · 학생과 후원자에게 공개
      <input value={reason} required minLength={2} maxLength={160} autoComplete="off" aria-invalid={!!error}
        placeholder="개인정보를 제외한 확인 결과 (2~160자)" onChange={e=>{setReason(e.target.value);setError('')}}/>
      <span className="muted">신고 원문이나 이름, 계좌번호, 연락처, 링크를 적지 마세요.</span>
    </label>
    {error&&<p className="error" role="alert">{error}</p>}
    {allowed.map(result=><div key={result} className="row dd-action">
      <span>{explanation(result)}</span>
      <button type="button" className={result==='cancelled'||unanswered?'btn soft danger':'btn main'}
        disabled={unanswered&&!contacted} onClick={()=>finish(result)}>
        {decisionNames[result]}
      </button>
    </div>)}
  </div>
}

type HistoryProps={item:Dispute;history:HistoryIndex}

function PartyCard({item,history,role}:HistoryProps&{role:DisputeParty}){
  const [expanded,setExpanded]=useState(false)
  const rows=previousCases(history,item,role)
  const Icon=role==='student'?GraduationCap:Heart
  const title=roles[role]
  const target='dd-'+role+'-'+item.id
  return <div className="dd-party" data-role={role}>
    <div className="row dd-party-title">
      <b><Icon size={19} aria-hidden="true"/>{title}</b>
      {!!rows?.length&&<button type="button" className="dd-show-history" aria-expanded={expanded}
        aria-label={title+' 이전 신고 이력 '+(expanded?'접기':'보기')} aria-controls={target} onClick={()=>setExpanded(!expanded)}>
        {expanded?'접기':'이력 보기'}<ChevronDown aria-hidden="true" size={16}/>
      </button>}
    </div>
    {rows?<div className="dd-counts">
      <span>이전 신고 <strong>{rows.length}건</strong></span>
      <span>재연결 <strong>{rows.filter(r=>r.rematch).length}회</strong></span>
    </div>:<small>이력을 확인할 수 없습니다.</small>}
    {!!rows?.length&&<ol id={target} className="dd-party-details" hidden={!expanded}>
      {expanded&&rows.map(({first,last,rematch})=><li key={last.id}>
        <div className="row"><b>{disputeTitle(first)} · {won(first.amount)}</b><span>{stateNames[last.state]}</span></div>
        <small>{koreaStamp(first.opened).slice(0,16)} · {first.role==='legacy'||!first.role?'신고자 미확인':roles[first.role]+' 신고'}</small>
        <small>신고 {showCode(first.id)}{first!==last&&' · 재검토 '+showCode(last.id)}</small>
        {rematch&&<div className="dd-rematch">재연결 · {koreaStamp(rematch.at).slice(0,16)}
          {rematch.ref===item.ref?' (이번 연결)':' · '+showCode(rematch.ref)}</div>}
      </li>)}
    </ol>}
  </div>
}

function PartyHistories({item,history}:HistoryProps){
  const [explain,setExplain]=useState(false)
  return <section className="dd-parties" aria-label="학생과 후원자의 이전 이력">
    <div className="row dd-parties-head">
      <h3>양측 이력</h3>
      <button type="button" className="dd-show-rules" aria-expanded={explain} onClick={()=>setExplain(!explain)}>
        집계 기준<ChevronDown aria-hidden="true" size={16}/>
      </button>
    </div>
    {explain&&<div className="dd-rules">
      <p>같은 역할로 참여한 연결에서 본인이나 상대방 등이 접수한 신고를 셉니다. 같은 연결의 재검토는 한 건으로 묶고, 자동 마감과 계좌 미열람에 따른 운영자 해제는 제외합니다.</p>
      <p>신고로 연결이 해제된 뒤 학생은 같은 신청에 새 후원이 연결된 경우, 후원자는 다시 후원한 경우를 해제 한 건당 한 번 셉니다. 비회원은 같은 조회 키로 확인되는 기록만 포함합니다.</p>
    </div>}
    <div className="dd-party-grid">
      <PartyCard item={item} history={history} role="student"/>
      <PartyCard item={item} history={history} role="donor"/>
    </div>
    <small>이번 신고 접수 전까지 보관된 기록입니다. 신고 건수만으로 책임을 판단할 수 없습니다.</small>
  </section>
}

function CaseRow({item:c,run,review,data,history}:CaseProps&Pick<Props,'review'>&HistoryProps){
  const choice=c.canReleaseUnopenedDispute?'해제 검토':c.canRestoreSent?'복원 검토':''
  const badge=!active(c)?'closed':canCloseUnconfirmed(c,data.serverNow)?'unanswered':issue(c)?'issue':ready(c)||choice?'ready':'waiting'
  const labels=badge==='closed'?closedLabel(c):badge==='unanswered'?'24시간 무응답':badge==='issue'?'추가 확인':badge==='ready'?choice||'양측 일치':'답변 대기'
  return <details className="dd-case">
    <summary>
      <span className="dd-main"><strong>{disputeTitle(c)}</strong><small>신고 {showCode(c.id)}</small></span>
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
        <div className="row"><b>{c.role==='auto'?'마감 방식':'신고자'} · {roles[c.role||'legacy']}</b><span><LockKeyhole size={15} aria-hidden="true"/>운영자 전용</span></div>
        <p>{c.detail||'등록된 상세 내용이 없습니다.'}</p>
      </div>
      <div className="dd-answers">
        {(['student','donor'] as const).map(role=>{
          const student=role==='student'
          const answer=student?c.studentAnswer:c.donorAnswer
          const at=student?c.studentAt:c.donorAt
          const words={'':active(c)?'답변 대기':'답변 없음',paid:student?'전액 수령 확인':'전액 송금 확인',
            none:student?'미수령 · 이체 중단 확인':'미송금 · 이체 중단 확인',issue:'문제 미해결'}
          return <div key={role}><span>{roles[role]} 답변</span><b>{words[answer]}</b>
            {at>0&&<small>{koreaStamp(at)}</small>}
          </div>
        })}
      </div>
      <PartyHistories item={c} history={history}/>
      <div>
        <h3>처리 이력</h3>
        <ol className="dd-history">
          <li>신고 접수 <span>{koreaStamp(c.opened)}</span></li>
          {c.reviewed>0&&<li>검토 시작 <span>{koreaStamp(c.reviewed)}</span></li>}
          {c.closed>0&&<li>{closedLabel(c)} <span>{koreaStamp(c.closed)}</span></li>}
        </ol>
      </div>
      <Decision key={c.version} item={c} run={run} data={data}/>
    </div>
  </details>
}

export function DisputeDesk({data,run,review,initial}:Props){
  const [filter,setFilter]=useState(initial==='open'?'active':['ready','unopened','restore','restored','unanswered','unconfirmed'].includes(initial)?initial:'all')
  const [query,setQuery]=useState(initial.startsWith('ref:')?initial.slice(4):'')
  const [limit,setLimit]=useState(20)
  const history=useMemo(()=>historyIndex(data.disputes||[],data.disputeHistory),[data.disputes,data.disputeHistory])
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
      case 'unopened':return c.state==='review'&&c.canReleaseUnopenedDispute
      case 'restore':return c.state==='review'&&c.canRestoreSent
      case 'unanswered':return canCloseUnconfirmed(c,data.serverNow)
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
      <p>검토를 시작하면 신고별로 가능한 처리가 표시됩니다. 계좌 미열람 건은 연결 해제를, 수령 확인 지연이나 입금자명 변경 문의는 송금 알림 복원을 검토하세요. 답변이 다르거나 입금 문제가 남아 있으면 처리를 보류하세요.</p>
      <div className="dd-filters">
        <label><Search size={18} aria-hidden="true"/><input type="search" value={query} onChange={e=>{setQuery(e.target.value);setLimit(20)}}
          aria-label="신고·신청·연결 번호 검색" placeholder="신고·신청·연결 번호 검색"/></label>
        <select aria-label="신고 상태" value={filter} onChange={e=>{setFilter(e.target.value);setLimit(20)}}>
          <option value="all">전체 상태</option><option value="active">미종결 전체</option>
          <option value="open">신고 접수</option><option value="review">검토 중</option>
          <option value="issue">추가 확인</option><option value="ready">종결 검토 가능</option>
          <option value="unopened">미열람 연결 해제 검토</option>
          <option value="restore">송금 알림 복원 검토</option><option value="restored">송금 알림 복원 완료</option>
          <option value="unanswered">검토 후 24시간 무응답</option><option value="unconfirmed">미확인 종료</option>
          <option value="closed">종결 전체</option><option value="paid">수령 확인 종결</option>
          <option value="released">연결 해제 종결</option><option value="cancelled">신청 취소 종결</option>
        </select>
        <button className="link" type="button" onClick={()=>{setFilter('all');setQuery('');setLimit(20)}}>조건 초기화</button>
      </div>
    </div>
    <h3 aria-live="polite">신고 {rows.length}건</h3>
    {!rows.length?<div className="box dd-empty">{cases.length?'조건에 맞는 신고가 없습니다.':'접수된 신고가 없습니다.'}</div>
      :<div className="dd-list">{rows.slice(0,limit).map(item=>
        <CaseRow key={item.id} item={item} run={run} review={review} data={data} history={history}/>
      )}</div>}
    {limit<rows.length&&<button type="button" className="btn soft" onClick={()=>setLimit(v=>v+20)}>신고 더 보기</button>}
  </section>
}

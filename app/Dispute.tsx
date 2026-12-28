'use client'

import {useId,useState,type FormEvent} from 'react'
import {AlertCircle,CheckCircle2,MessageCircleWarning} from 'lucide-react'
import {
  disputeCategories,showCode,validDisputeText,won,
  type Answer,type Dashboard,type Dispute,type RecordView,
} from './data'
import {koreaStamp} from './ledger'
import type {Run} from './Ride'
import {Support} from './Support'
import './dispute.css'

export const disputePause='신고 처리 중에는 이 신청과 해당 후원자의 새 연결을 보류합니다. 다른 학생과 이미 연결된 후원은 별도로 진행됩니다.'

// Multiple reports can share a connection after a late correction. The current
// review is listed first. Expand the history only for a closed report.
export function focusDispute(ref:string){
  const section=document.getElementById('my-disputes')
  const target=Array.from(section?.querySelectorAll<HTMLElement>('[data-dispute-ref]')||[]).find(el=>el.dataset.disputeRef===ref)
  if(!target)return false
  const details=target.closest('details')
  if(details)details.open=true
  target.focus({preventScroll:true})
  target.scrollIntoView({block:'start'})
  return true
}

export function ReportForm({r,run}:{r:RecordView;run:Run}){
  const [open,setOpen]=useState(false)
  const [error,setError]=useState('')
  const [note,setNote]=useState('')
  const title=useId(),hint=useId(),warning=useId()
  if(!r.autoClosed&&!['authorized','overdue','sent'].includes(r.state))return null
  if(!open)return <button type="button" className="link dr-trigger" onClick={()=>setOpen(true)}>
    <MessageCircleWarning size={18} aria-hidden="true"/>송금·수령 문제 신고
  </button>

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const category=String(new FormData(event.currentTarget).get('category')||'')
    const detail=note.replace(/[\r\n]+/g,' ').trim().normalize('NFKC')
    if(!Object.hasOwn(disputeCategories,category))return
    if(!validDisputeText(detail)){
      setError('연락처, 계좌번호, 링크 등을 빼고 2~160자로 적어 주세요.')
      return
    }
    const summary='연결 '+showCode(r.id)+' · '+won(r.amount)+'\n'+disputeCategories[category as keyof typeof disputeCategories]
    if(!window.confirm(summary+' 문제를 신고할까요?\n'+disputePause+'\n이 건의 이체를 멈추고 은행 거래 내역을 확인해 주세요.'))return
    const saved=await run('report',{id:r.id,rev:r.rev,category,note:detail,confirm:true},'신고가 접수됐습니다. 신고 내역에서 진행 상황을 확인하세요.')
    if(saved){
      setNote('');setOpen(false)
      requestAnimationFrame(()=>{
        focusDispute(r.id)
      })
    }
  }
  return <form className="dr-form" onSubmit={submit} aria-labelledby={title}>
    <h3 id={title}>송금·수령 문제 신고</h3>
    <p className="dr-stop">{disputePause} 이 건에는 다시 송금하지 마세요.</p>
    <label className="field">신고 유형
      <select name="category" defaultValue="" required>
        <option value="" disabled>유형을 선택하세요</option>
        {Object.entries(disputeCategories).map(([id,text])=><option value={id} key={id}>{text}</option>)}
      </select>
    </label>
    <label className="field">상세 내용
      <textarea name="note" rows={3} maxLength={160} minLength={2} value={note} required autoComplete="off"
        onChange={e=>{setNote(e.target.value);setError('')}} aria-invalid={!!error}
        aria-describedby={error?hint+' '+warning:hint} placeholder="어떤 문제가 있었는지 적어 주세요."/>
    </label>
    <div className="dr-help small" id={hint}>
      <span>상세 내용은 운영자만 볼 수 있어요. 이름, 연락처, 계좌번호, 링크는 적지 마세요.</span>
      <span>{note.length}/160</span>
    </div>
    {error&&<span id={warning} role="alert" className="error">{error}</span>}
    <div className="dr-buttons">
      <button type="submit" className="btn main">신고하고 추가 연결 중지</button>
      <button type="button" className="btn soft" onClick={()=>{setOpen(false);setNote('');setError('')}}>취소</button>
    </div>
  </form>
}

const labels={open:'신고 접수',review:'운영자 확인 중',paid:'수령 완료',released:'연결 해제',cancelled:'신청 취소',unconfirmed:'미확인 종료',restored:'신고 종결 · 송금 알림 복원'}
export const disputeTitle=(c:Dispute)=>c.automatic?'수령 미확인 자동 마감':c.state==='released'&&!c.reviewed?'운영자 연결 해제':disputeCategories[c.category]
const isOpen=(c:Dispute)=>c.state==='open'||c.state==='review'
const when=(ms:number)=>koreaStamp(ms).slice(0,16)
const answerLabel=(answer:Answer,student:boolean)=>{
  if(answer==='paid')return student?'전액 수령':'전액 송금'
  if(answer==='none')return student?'미수령':'미송금'
  if(answer==='issue')return '문제 미해결'
  return '답변 대기'
}
function nextStep(c:Dispute){
  if(c.state==='paid')return '전액 수령으로 처리가 끝났어요. 다시 송금하지 마세요.'
  if(c.state==='cancelled')return '신청이 취소됐어요. 이 연결로는 송금하지 마세요.'
  if(c.state==='released')return '연결이 해제됐어요. 이 연결로는 송금하지 마세요.'
  if(c.state==='restored')return '신고 종결 이후의 최신 상태는 후원 내역에서 확인해 주세요.'
  if(c.automatic)return '마감 당시 수령 확인이 없어 재배정에서 제외했어요. 최신 상태는 후원 내역에서 확인하세요. 미입금이나 금액 차이는 해당 연결에서 신고할 수 있어요.'
  if(c.state==='unconfirmed')return '입금 여부를 확인하지 못해 수령액에서 제외했고 다시 배정하지 않아요. 추가 송금하지 마세요. 뒤늦게 입금이나 이체가 확인되면 운영진에게 신고 번호만 알려 주세요.'
  const mine=c.mine==='student'?c.studentAnswer:c.donorAnswer
  if(!mine)return '은행 앱에서 실제 거래 내역을 확인하고 아래에서 답변해 주세요.'
  if(c.studentAnswer==='issue'||c.donorAnswer==='issue'||(c.studentAnswer&&c.donorAnswer&&c.studentAnswer!==c.donorAnswer)){
    return '처리를 보류하고 있어요. 신고 번호를 운영자에게 알려 주세요. 잘못 답했다면 아래에서 정정하세요.'
  }
  if(!c.studentAnswer||!c.donorAnswer)return '상대방의 답변을 기다리고 있어요. 처리가 끝나기 전까지 답변을 바꿀 수 있어요.'
  if(mine==='paid')return '양쪽 모두 전액 송금과 수령을 확인했어요. 운영자가 확인하면 수령 완료로 처리돼요.'
  return '양쪽 모두 거래가 없다고 확인했어요. 운영자가 검토 후 연결을 해제할 수 있어요.'
}

function AnswerButtons({c,run}:{c:Dispute;run:Run}){
  const student=c.mine==='student'
  const current=student?c.studentAnswer:c.donorAnswer
  const amount=won(c.amount)
  const choices:[Exclude<Answer,''>,string,string][]=[
    ['issue','아직 문제가 있어요','중복 송금, 일부 입금, 오입금 등 해결되지 않은 문제가 있어요. 이체를 멈추고 운영자의 확인을 기다릴게요.'],
    ['none',student?'전혀 받지 않았어요':'보내지 않았어요',student?
      '한 푼도 받지 않았어요. 이 연결로는 더 이상 송금을 요청하지 않겠습니다.':
      '송금한 내역과 예약·처리 중인 이체가 없어요. 이 연결로는 더 이상 송금하지 않겠습니다.'],
    ['paid',amount+(student?' 전액을 받았어요':' 전액을 보냈어요'),
      amount+'을 한 번만 '+(student?'받았어요.':'보냈어요.')+' 모든 문제가 해결됐고 운영자의 수령 완료 처리에 동의합니다.']
  ]
  function answer(value:Answer,description:string){
    if(!window.confirm('신고 '+showCode(c.id)+' · '+amount+'\n\n'+description+'\n\n이 내용으로 '+(current?'답변을 바꿀까요?':'답변할까요?')))return
    void run('answerDispute',{id:c.id,version:c.version,answer:value,confirm:true},'답변을 저장했습니다.')
  }
  return <div className="dr-answers" role="group" aria-label="내 거래 확인 답변">
    <strong>{current?'내 답변 변경':'내 거래 확인'}</strong>
    {choices.map(([value,text,description])=><button type="button" disabled={value===current}
      aria-pressed={value===current} key={value} onClick={()=>answer(value,description)}>
      {text}{value===current&&<CheckCircle2 size={18} aria-hidden="true"/>}
    </button>)}
    <span className="small">답변은 상대방과 운영자에게 표시됩니다. 중복·일부·오입금이 남아 있으면 ‘아직 문제가 있어요’를 선택하세요.</span>
  </div>
}

function Case({c,run,superseded=false}:{c:Dispute;run:Run;superseded?:boolean}){
  const active=isOpen(c)
  return <article className="dr-case" id={'dispute-'+c.id} data-dispute-ref={c.ref} tabIndex={-1}>
    <div className="row">
      <span className={'tag '+(active?'hold':'off')}>{labels[c.state]}</span>
      <strong>{won(c.amount)}</strong>
    </div>
    <h3>{disputeTitle(c)} · {c.automatic?'기록':'신고'} {showCode(c.id)}</h3>
    <div className="small">연결 {showCode(c.ref)} · {when(c.opened)} {c.automatic?'마감':'접수'}
      {!!c.reviewed&&<div>{when(c.reviewed)} 검토 시작</div>}
      {!c.automatic&&!!c.closed&&<div>{when(c.closed)} 처리 완료</div>}
    </div>
    {!c.automatic&&<dl className="dr-status">
      {(['student','donor'] as const).map(who=>{
        const student=who==='student',at=student?c.studentAt:c.donorAt
        const answer=student?c.studentAnswer:c.donorAnswer
        return <div key={who}>
          <dt>{student?'학생':'후원자'}{c.mine===who?' (나)':''}</dt>
          <dd><b>{!active&&!answer?'답변 없음':answerLabel(answer,student)}</b>
            {!!at&&<span className="small">{when(at)}</span>}</dd>
        </div>
      })}
    </dl>}
    {!c.automatic&&!!c.resolution&&<p><strong>운영자 처리 내용</strong>　{c.resolution}</p>}
    <p>{superseded?'재검토 전 기록입니다. 이 연결의 최신 신고에서 진행 상황을 확인하세요. 추가 송금하지 마세요.':nextStep(c)}</p>
    {active&&<AnswerButtons c={c} run={run}/>}
  </article>
}

export function MyDisputes({data,run}:{data:Dashboard;run:Run}){
  const cases=(data.disputes||[]).filter(c=>c.mine==='student'||c.mine==='donor')
  if(!cases.length)return null
  const active=cases.filter(isOpen),closed=cases.filter(c=>!isOpen(c)).sort((a,b)=>b.closed-a.closed)
  const latest=new Map<string,string>()
  for(const c of [...active,...closed])if(!latest.has(c.ref))latest.set(c.ref,c.id)
  return <section id="my-disputes" tabIndex={-1} className="box dr-panel" aria-label="신고 내역">
    <div className="row"><h2>{cases.some(c=>c.automatic)?'신고·마감 내역':'신고 내역'}</h2><span className="small">한국 시각 기준</span></div>
    {!!active.length&&<p className="dr-stop"><AlertCircle size={19} aria-hidden="true"/>처리 중인 {active.length}건은 추가 송금을 멈춰 주세요. {disputePause}</p>}
    {active.map(c=><Case c={c} key={c.id} run={run}/>)}
    {!!closed.length&&<details><summary>처리 완료 {closed.length}건</summary>
      {closed.map(c=><Case c={c} key={c.id} run={run} superseded={c.state==='unconfirmed'&&latest.get(c.ref)!==c.id}/>)}
    </details>}
    {data.config.contact&&<div className="small dr-contact"><Support contact={data.config.contact} mode="link"/></div>}
  </section>
}

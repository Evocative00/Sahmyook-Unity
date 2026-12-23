'use client'

import {
  AlertCircle, CarTaxiFront, ClipboardCheck, Clock3, FileSpreadsheet,
  GraduationCap, ReceiptText, Settings2, Timer,
} from 'lucide-react'
import {matchStatus} from './Alerts'
import {phases, won, type Dashboard, type Phase} from './data'
import {ledger, totals} from './ledger'
import './operations-home.css'

const koreaTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone:'Asia/Seoul', month:'numeric', day:'numeric',
  hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'
})

type Props = {data:Dashboard; go:(tab:string, filter?:string)=>void}

export function OperationsHome({data, go}:Props){
  const {config, serverNow, queue, enrollment, taxi} = data
  const summary = totals(queue.map(ledger))
  const taxiCount = queue.filter(r=>r.settlement).length
  const matches = queue.flatMap(r=>r.parts?.length ? r.parts : [r])
  const activeTrips = taxi.slots.filter(t=>
    t.state==='open' && (t.opensAt||0)<=serverNow && (t.closesAt||t.departure)>serverNow
  ).length
  const actions = [
    {label:'학생 인증 검토', count:enrollment.queue?.filter(e=>e.state==='pending').length||0, icon:GraduationCap, tab:'mail'},
    {label:'영수증 검토', count:queue.filter(r=>r.state==='pending').length, icon:ReceiptText, tab:'review', filter:'pending'},
    {label:'입금 문제 신고', count:matches.filter(p=>p.state==='hold').length, icon:AlertCircle, tab:'disputes', filter:'open', tone:'danger'},
    {label:'동의 만료 5분 이내', count:matches.filter(p=>matchStatus(p,serverNow).soon).length, icon:Timer, tab:'review', filter:'soon', tone:'warn'},
    {label:'송금·수령 30분 경과', count:matches.filter(p=>matchStatus(p,serverNow).late).length, icon:Clock3, tab:'review', filter:'late', tone:'warn'},
    {label:'정산 미대조', count:summary.unchecked, icon:ClipboardCheck, tab:'settle', filter:'unchecked'},
  ]
  const amounts = [
    {label:'수령 확인', amount:summary.received, color:'#14559c'},
    {label:'연결 진행', amount:summary.active, color:'#57a6ed'},
    {label:'후원 대기', amount:summary.waiting, color:'#9dc4dd'},
    {label:'배정 보류', amount:summary.blocked, color:'#e8a53b'},
    {label:'마감 잔액', amount:summary.shortfall, color:'#8893a7'},
  ]
  const rate = summary.approved ? Math.floor(1000*summary.received/summary.approved)/10 : 0
  return <div className="op-home">
    {data.paymentReady===false&&<p className="error" role="alert">송금 정보 보호 설정을 확인하세요. 설정을 마치기 전까지 새 후원을 연결할 수 없습니다.</p>}
    <section className="op-event">
      <div className="row">
        <span className="op-stage">{phases[config.stage as Phase]||phases.pre}</span>
        <button type="button" onClick={()=>go('settings')}><Settings2 size={17} aria-hidden="true"/>행사 정보 수정</button>
      </div>
      <h2>{config.name}</h2>
      <div className="op-channels">
        <button type="button" onClick={()=>go('mail')}>사전 인증 <b data-open={data.mail.open}>{data.mail.open?'열림':'닫힘'}</b></button>
        <button type="button" onClick={()=>go('settings')}>학생 신청 <b data-open={!!config.accepting}>{config.accepting?'열림':'닫힘'}</b></button>
        <button type="button" onClick={()=>go('settings')}>후원 연결 <b data-open={!!config.funding}>{config.funding?'열림':'닫힘'}</b></button>
        <button type="button" onClick={()=>go('taxi')}><CarTaxiFront size={17} aria-hidden="true"/>택시 모집 <b data-open={!!activeTrips}>{activeTrips}회차</b></button>
      </div>
    </section>

    <section className="box op-tasks">
      <div className="row">
        <h2>확인할 업무</h2>
        <span className="small">{serverNow ? koreaTime.format(serverNow)+' 기준 · 한국 시각' : '갱신 중'}</span>
      </div>
      <div className="op-grid">
        {actions.map(({label, count, icon:Icon, tab, filter, tone})=>
          <button type="button" key={label} data-tone={count ? tone||'open' : undefined} onClick={()=>go(tab,filter)}>
            <span><Icon size={18} aria-hidden="true"/>{label}</span>
            <strong>{count.toLocaleString('ko-KR')}건</strong>
          </button>
        )}
      </div>
      <div className="row op-checks">
        <button type="button" className="link" onClick={()=>go('review','risk')}>영수증 추가 확인 {queue.filter(r=>r.risk?.length).length}건</button>
        <button type="button" className="link" onClick={()=>go('disputes','ready')}>종결 검토 가능 {data.disputes?.filter(c=>c.state==='review'&&c.studentAnswer===c.donorAnswer&&['none','paid'].includes(c.studentAnswer)).length||0}건</button>
      </div>
      <p className="small">신고와 대기 시간은 연결별로 집계합니다. 영수증 추가 확인 건은 검토 대기 수에 포함됩니다.</p>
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
      <p className="small">배정 보류는 신고로 추가 후원이 중단된 잔액입니다. 마감 잔액은 일부만 수령하고 마감한 금액 중 미지원분입니다.</p>
      <div className="row op-reconcile">
        <span>정산 대조 완료 <b>{summary.checked} / {summary.eligible}건</b></span>
        <button type="button" className="btn main" onClick={()=>go('settle','')}><FileSpreadsheet aria-hidden="true"/>정산 관리·엑셀 다운로드</button>
      </div>
    </section>
  </div>
}

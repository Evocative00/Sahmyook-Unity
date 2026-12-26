'use client'
import {useState} from 'react'
import {Activity,ChevronRight,TriangleAlert} from 'lucide-react'
import type {Dashboard} from './data'
import {bounceRate} from './auth/bounce-rate'
import {healthIssues,period,sumMetric} from './health'
import './service-health.css'

const clock=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const count=(n:number)=>n.toLocaleString('ko-KR')
export function ServiceHealth({data,open}:{data:Dashboard;open:()=>void}){
 const [series,select]=useState<'requests'|'signup'>('requests')
 const {health:h,serverNow:now,mail,enrollment:e}=data
 const m=mail.manager,usage=m?.capacity,delivery=usage?.delivery
 const issues=healthIssues(h,usage,now)
 if(!h)return <p className="box small" role="status">서버 상태 집계가 지연되고 있습니다. 회원 인증 탭에서 발송 현황을 확인하세요.</p>
 const {chart}=h
 const peak=Math.max(1,...chart.map(r=>r[series]))
 const start=clock.format(chart[0].start),end=clock.format(now)
 const requests=sumMetric(chart,'requests'),failed=sumMetric(chart,'errors')
 const reporting=!!sumMetric(chart.slice(-2),'requests')
 const window=chart.slice(-3)
 const auto=sumMetric(window,'auto'),manual=sumMetric(window,'manual')
 const timer=h.checked&&now-h.checked<=period*3
 const pills=[
  ['이메일 확인',count(m?.total||0)+'명'],
  ['재학 인증',count(e.approvedStudents||0)+'명'],
  ['최근 5분 로그인',count(h.signedIn)+'명'],
  ['발송 재시도 대기',usage?count(usage.queued||0)+'건':'—'],
  ['24시간 반송률',delivery?.configured?bounceRate(delivery.last24h).label:'집계 전'],
  ['서버 오류',requests||failed?count(failed)+'건':'—']
 ]
 return <section className="box sh-panel" aria-labelledby="sh-heading">
  <div className="row">
   <h2 id="sh-heading"><Activity aria-hidden="true" size={20}/>서비스 상태</h2>
   <strong className="sh-status" data-warn={issues.size>0}>{issues.size?'확인 필요 '+issues.size+'건':!reporting?'서버 집계 대기':!timer?'예약 점검 대기':'감지된 이상 없음'}</strong>
  </div>
  {issues.size>0&&<ul role="alert">{[...issues].map(([k,v])=><li key={k}><TriangleAlert size={16} aria-hidden="true"/>{v}</li>)}</ul>}
  <dl className="sh-numbers">{pills.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  <div className="row sh-split">
   <div>
    <strong>{series==='requests'?'서버 요청':'신규 가입'} {count(sumMetric(chart,series))}{series==='requests'?'건':'명'}</strong>
    <p className="small">{start} – {end} · 한국 시각 · 5분 단위</p>
   </div>
   <div className="sh-choice" role="group" aria-label="추이 선택">
    <button type="button" aria-pressed={series==='requests'} onClick={()=>select('requests')}>요청</button>
    <button type="button" aria-pressed={series==='signup'} onClick={()=>select('signup')}>가입</button>
   </div>
  </div>
  <div className="sh-graph" aria-hidden="true">
   {chart.map(row=><div key={row.start} title={clock.format(row.start)+'부터 '+count(row[series])}>
    {row[series]>0&&<i style={{height:Math.max(4,row[series]*100/peak)+'%'}}/>}
   </div>)}
  </div>
  <div className="sh-labels small"><span>{start}</span><span>최대 {count(Math.max(...chart.map(r=>r[series])))}</span><span>현재</span></div>
  <details>
   <summary>시간대별 집계와 감지 기준</summary>
   <div className="sh-scroll"><table>
    <thead><tr>{['시작','요청','서버 오류','한도 초과','3초 이상','가입'].map(k=><th key={k}>{k}</th>)}</tr></thead>
    <tbody>{chart.slice().reverse().map(r=><tr key={r.start}><th scope="row">{clock.format(r.start)}</th>
     <td>{count(r.requests)}</td><td>{r.errors}</td><td>{r.limits}</td><td>{r.slow}</td><td>{r.signup}</td>
    </tr>)}</tbody>
   </table></div>
   <p className="small">최근 12개 구간의 동적 요청을 집계합니다. 현재 구간은 집계 중입니다. 서버 오류에는 5xx 응답과 실행 실패가 포함됩니다. 로그인은 최근 5분 이내 로그인한 유효 계정을 중복 없이 셉니다.</p>
   <p className="small">최근 3개 구간에서 CPU·메모리 한도 초과 1건, 기타 서버 오류 3건, 3초 이상 지연 5건 및 10% 이상, 요청 15,000건 또는 CPU 300초에 도달하면 표시합니다. 집계가 지연되거나 누락될 수 있습니다.</p>
   <p className="small">수윙스 자동 승인 {auto}건 · 직접 검토 전환 {manual}건 · 최근 3개 구간 중 직접 검토가 5건 이상이면서 1/3 이상이면 알립니다.</p>
   <p className="small">집계 구간 CPU 합계 {(sumMetric(chart,'cpu')/1000).toLocaleString('ko-KR')}초 · 마지막 예약 점검 {h.checked?clock.format(h.checked):'대기 중'} · 장애 메일 {h.mailEnabled?'켜짐':'꺼짐'}</p>
  </details>
  <div className="row sh-bottom">
   <p className="small">{usage?'오늘 인증번호 '+count(usage.used)+' / '+count(usage.limit)+'회 사용':'학교 인증번호 집계 대기'} · 인증 검토 {e.queue?.filter(item=>item.state==='pending').length||0}건</p>
   <button type="button" className="link" onClick={open}>회원 인증 관리<ChevronRight aria-hidden="true" size={16}/></button>
  </div>
 </section>
}

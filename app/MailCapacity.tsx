'use client'
import {useState,type FormEvent} from 'react'
import {TriangleAlert} from 'lucide-react'
import type {MailCapacityState,MailDeliveryState} from './data'
import {bounceRate,bounceThreshold} from './auth/bounce-rate'
import {Field,time,type Run} from './Ride'

type Props={usage:MailCapacityState;run:Run}
const count=(n:number)=>n.toLocaleString('ko-KR')+'회'
const messages=(n:number)=>n.toLocaleString('ko-KR')+'건'
const day=86_400_000

export function MailCapacity({usage,run}:Props){
 if(!usage.hours||!usage.blocked)return <p className="small">학교 메일 발송 현황을 불러오지 못했습니다. 새로고침해 주세요.</p>
 return <>
  {usage.delivery?.last24h&&<MailBounces history={usage.delivery.last24h}/>}
  {usage.delivery!==undefined&&<MailDelivery stats={usage.delivery}/>}
  {usage.matchMail&&<MatchMail stats={usage.matchMail}/>}
  <MailLimits usage={usage} run={run}/>
 </>
}

function MatchMail({stats}:{stats:NonNullable<MailCapacityState['matchMail']>}){
 const {used,limit,accepted,failed,skipped,paused}=stats
 return <section className="mail-delivery" aria-labelledby="match-mail-title">
  <div className="row">
   <h3 id="match-mail-title">후원 연결·수령 확인 메일</h3>
   <span className="small">한도 사용 {count(used)} / 하루 {count(limit)}</span>
  </div>
  {(paused||used>=limit)&&<p className="mail-webhook" role="status">
   <TriangleAlert size={17} aria-hidden="true"/>
   {paused?'운영자 일시 중지 또는 Resend 대기로 알림 발송을 멈췄습니다.':'하루 한도에 도달해 추가 알림 발송을 중지했습니다.'}
  </p>}
  <dl className="member-counts">
   <div><dt>Resend 접수</dt><dd>{messages(accepted)}</dd></div>
   <div><dt>실패·미확인</dt><dd className={failed?'mail-failed':undefined}>{messages(failed)}</dd></div>
   <div><dt>발송 제외</dt><dd>{messages(skipped)}</dd></div>
  </dl>
  <p className="small">수신에 동의한 회원의 인증된 주소로만 보냅니다. Resend 접수 후에도 반송될 수 있습니다. 발송 제외 건은 한도에서 차감하지 않습니다.</p>
  <p className="small">수령 확인 안내에 {count(stats.receiptUsed??0)} 사용 · 공용 한도 중 하루 최대 {count(limit===300?100:2)}. 수령 확인 안내는 추가로 동의한 학생에게만 보내며 한도 부족 시 알림함에서 확인할 수 있어요.</p>
  <p className="small">연결과 수령 확인 안내를 합쳐 하루 5회까지, 인증번호 한도를 임시로 높인 동안만 300회까지 보냅니다. 인증번호와 별도로 관리하며 Resend 계정에서는 사용량을 합산합니다.</p>
 </section>
}

function MailDelivery({stats}:{stats:MailDeliveryState|null}){
 if(!stats)return <p className="small" role="status">인증번호 메일 결과를 불러오지 못했습니다. 새로고침해 주세요.</p>
 const {delivered,pending,failed,configured,reasons}=stats
 const failures=reasons.filter(r=>r.count>0).sort((a,b)=>b.count-a.count)
 return <section className="mail-delivery" aria-labelledby="mail-delivery-title">
  <div className="row">
   <h3 id="mail-delivery-title">오늘의 인증번호 메일 결과</h3>
   <span className="small">총 {messages(delivered+pending+failed)}</span>
  </div>
  <dl className="member-counts">
   <div><dt>전달 완료</dt><dd>{messages(delivered)}</dd></div>
   <div><dt>결과 대기</dt><dd>{messages(pending)}</dd></div>
   <div><dt>실패</dt><dd className={failed?'mail-failed':undefined}>{messages(failed)}</dd></div>
  </dl>
  <p className="small">오늘 0시(한국 시간)부터 학교 메일로 요청한 가입·비밀번호 재설정용 6자리 인증번호입니다. Resend 집계를 시작한 뒤의 요청만 최종 상태별로 한 번씩 셉니다.{delivered>0&&' 전달 완료는 수신 서버가 메일을 받은 상태입니다.'}</p>
  {!configured&&<p className="mail-webhook"><TriangleAlert size={17} aria-hidden="true"/>Resend 웹훅 인증 키가 설정되지 않아 전달 결과를 받을 수 없습니다.</p>}
  {failures.length>0&&<div className="mail-failures">
   <b>실패 사유</b>
   <dl className="member-states" aria-label="오늘의 인증번호 메일 실패 사유">
    {failures.map(({label,count})=><div key={label}><dt>{label}</dt><dd>{messages(count)}</dd></div>)}
   </dl>
  </div>}
 </section>
}

function MailBounces({history}:{history:MailDeliveryState['last24h']}){
 const {total,warning,label}=bounceRate(history)
 const reasons=history.reasons.slice().sort((a,b)=>b.count-a.count)
 return <section className="mail-delivery" aria-labelledby="mail-bounce-title">
  <div className="row">
   <h3 id="mail-bounce-title">학교 인증번호 반송률 · 최근 24시간</h3>
   <strong>{label}</strong>
  </div>
  {warning&&<div role="alert" className="mail-webhook">
   <TriangleAlert size={17} aria-hidden="true"/>
   <div><strong>반송률 {bounceThreshold}% 이상</strong> · 계정 통계와 반송 사유를 확인하세요. Resend 계정의 반송률이 {bounceThreshold}%를 계속 넘으면 메일 발송이 일시 중지될 수 있습니다.</div>
  </div>}
  <p className="small">{total?`결과가 확인된 ${messages(total)} 중 ${messages(history.bounced)} 반송 · ${messages(history.delivered)} 전달 완료`:'아직 전달 완료나 반송이 확인된 메일이 없습니다.'}</p>
  {reasons.length>0&&<details>
   <summary>최근 24시간 반송 사유</summary>
   <dl className="member-states member-reasons">
    {reasons.map(({label,count})=><div key={label}><dt>{label}</dt><dd>{messages(count)}</dd></div>)}
   </dl>
  </details>}
  <p className="small">삼육동행이 집계를 시작한 뒤 전달 완료와 반송이 확인된 메일만 셉니다. 대기·발송 차단·요청 실패는 제외합니다. <a href="https://resend.com/metrics" className="link" target="_blank" rel="noreferrer">Resend 계정 전체 통계 보기</a></p>
 </section>
}

function MailLimits({usage,run}:Props){
 const {used,limit,until,pausedUntil,resetAt,manualPaused,signupUsed,signupLimit,recent}=usage
 const left=Math.max(0,limit-used)
 const signupLeft=Math.max(0,Math.min(left,signupLimit-signupUsed))
 const percent=Math.floor(100*used/limit)
 const surge=recent>=100
 const level=!left||pausedUntil||manualPaused?'stop':percent>=80||surge||!signupLeft?'warn':'normal'
 return <section className="mail-capacity" data-level={level} aria-label="학교 메일 인증번호 발송 한도">
  <div className="row">
   <h3>학교 메일 인증번호 발송 한도</h3>
   <strong>{count(left)} 남음</strong>
  </div>
  <progress aria-label="오늘 인증번호 발송 한도 사용률" value={Math.min(used,limit)} max={limit}/>
  <div className="row small">
   <span>{count(used)} 사용 / {count(limit)} · {percent}%</span>
   <span>매일 오전 9시 초기화 (한국 시간)</span>
  </div>
  <div role="status">
   {!!usage.queued&&<p className="small">학교 가입 인증번호 재시도 예약 {messages(usage.queued)} · 탭을 닫으면 발송되지 않으며 예약 시각에 집계에서 빠집니다.</p>}
   {level!=='normal'&&<div className="mail-capacity-warning">
    <TriangleAlert size={18} aria-hidden="true"/>
    <div>
     {manualPaused&&<p>운영자가 학교 인증번호 발송을 중지했습니다. 직접 재개할 때까지 유지됩니다.</p>}
     {pausedUntil>0&&<p>Resend 발송은 {time(pausedUntil)}까지 기다려야 합니다. 재개하거나 한도를 바꿔도 대기는 유지됩니다.</p>}
     {surge&&<p>최근 5분간 인증번호 발송이 100회 이상입니다. 가입 추이와 차단 사유를 확인해 주세요.</p>}
     {!left?<p>오늘 한도를 모두 썼습니다. {time(resetAt)}에 한도가 초기화됩니다.</p>:
      !signupLeft?<p>가입 발송 한도를 모두 썼습니다. 남은 횟수는 비밀번호 재설정에만 쓸 수 있습니다.</p>:
      percent>=80&&<p>오늘 한도의 80% 이상을 썼습니다. 남은 발송량을 확인하세요.</p>}
    </div>
   </div>}
  </div>
  <dl className="member-states member-reasons">
   <div><dt>가입·재발송 사용</dt><dd>{count(signupUsed)} / {count(signupLimit)}</dd></div>
   <div><dt>가입·재발송 잔여</dt><dd>{count(signupLeft)}</dd></div>
   <div><dt>비밀번호 재설정 예비분</dt><dd>{count(left-signupLeft)} 남음</dd></div>
  </dl>
  <p className="small">하루 한도 중 {count(limit-signupLimit)}를 비밀번호 재설정용으로 남겨 둡니다. 재설정은 가입 잔여분도 쓸 수 있습니다.</p>
  {until>0&&<p className="small">임시 한도는 {time(until)}까지 적용되고 이후 하루 90회로 돌아갑니다.</p>}
  <p className="small">가입·재발송·비밀번호 재설정에 배정한 횟수로, 발송 실패도 포함됩니다. 실제 사용량은 <a href="https://resend.com/settings/usage" className="link" target="_blank" rel="noreferrer">Resend에서 확인</a>하세요.</p>
  <MailControl usage={usage} run={run}/>
  <MailActivity usage={usage}/>
  <CapacityEditor key={[limit,until,resetAt].join('-')} usage={usage} run={run}/>
 </section>
}

function MailControl({usage,run}:Props){
 const {manualPaused,pauseRevision,turnstile}=usage
 const [saving,setSaving]=useState(false)
 async function toggle(){
  const warning=manualPaused
   ?'학교 인증번호와 후원 연결·수령 확인 메일 발송을 재개할까요? 사용량과 기존 한도, Resend 대기 시간은 유지됩니다.'
   :'가입·재설정용 인증번호와 후원 연결·수령 확인 메일 발송을 중지할까요? 이미 발급된 번호 확인과 Firebase 링크는 계속 이용할 수 있습니다.'
  if(saving||!confirm(warning))return
  setSaving(true)
  try{
   await run('mailPause',{paused:!manualPaused,previousRevision:pauseRevision},
    manualPaused?'학교 인증번호와 후원 연결·수령 확인 메일 발송을 재개했습니다.':'학교 인증번호와 후원 연결·수령 확인 메일 발송을 일시 중지했습니다.')
  }finally{setSaving(false)}
 }
 return <div className="row mail-control">
  <div>
   <b>최근 5분 한도 사용 {count(usage.recent)}</b>
   <p className="small">Turnstile 봇 차단 {turnstile?'사용 중':'미연결'}</p>
  </div>
  <button type="button" className={'btn '+(manualPaused?'main':'soft danger')} disabled={saving} onClick={toggle}>
   {manualPaused?'인증번호 발송 재개':'인증번호 발송 일시 중지'}
  </button>
 </div>
}

function MailActivity({usage:{hours,blocked}}:Pick<Props,'usage'>){
 const peak=Math.max(0,...hours.map(h=>h.sent+h.blocked))
 const sent=hours.reduce((sum,h)=>sum+h.sent,0)
 const denied=hours.reduce((sum,h)=>sum+h.blocked,0)
 return <>
  <figure className="mail-history">
   <figcaption className="row small">
    <b>최근 24시간 · 한국 시간</b>
    <span><i className="mail-sent"/>한도 사용 {count(sent)} <i className="mail-blocked"/>차단 {count(denied)}</span>
   </figcaption>
   {peak>0?<div className="mail-plot" aria-hidden="true">
    {hours.map(({start,sent,blocked},i)=><div key={start} title={time(start)+'부터 한도 사용 '+count(sent)+' · 차단 '+count(blocked)}>
     {blocked>0&&<i className="mail-blocked" style={{height:100*blocked/peak+'%'}}/>}
     {sent>0&&<i className="mail-sent" style={{height:100*sent/peak+'%'}}/>}
     {i%6===0&&<span>{(new Date(start).getUTCHours()+9)%24}시</span>}
    </div>)}
    <span>현재</span>
   </div>:<p className="small">아직 집계된 발송이나 차단이 없습니다.</p>}
  </figure>
  <details>
   <summary>차단 사유와 시간대별 내역</summary>
   <dl className="member-states member-reasons" aria-label="최근 24시간 차단 사유">
    <div><dt>요청 횟수 제한</dt><dd>{count(blocked.rate)}</dd></div>
    <div><dt>봇 검증 미통과</dt><dd>{count(blocked.bot)}</dd></div>
    <div><dt>발송 한도 소진</dt><dd>{count(blocked.quota)}</dd></div>
    <div><dt>발송 중지·대기</dt><dd>{count(blocked.pause)}</dd></div>
    <div><dt>순간 혼잡</dt><dd>{count(blocked.burst)}</dd></div>
   </dl>
   <p className="small">자동 재시도 전의 일시 차단도 포함됩니다. 차단 횟수는 사용자 수와 다를 수 있습니다.</p>
   <table className="mail-hours">
    <caption>최근 24시간 · 한 시간 단위 (한국 시간)</caption>
   <thead><tr><th scope="col">시작 시각</th><th scope="col">한도 사용</th><th scope="col">차단</th></tr></thead>
    <tbody>{hours.slice().reverse().map(h=><tr key={h.start}>
     <th scope="row">{time(h.start)}</th><td>{count(h.sent)}</td><td>{count(h.blocked)}</td>
    </tr>)}</tbody>
   </table>
  </details>
 </>
}

function CapacityEditor({usage,run}:Props){
 const [limit,setLimit]=useState(usage.limit)
 const [days,setDays]=useState(0)
 const temporary=limit>90
 const end=days?time(usage.resetAt+(days-1)*day):''
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(temporary?!days:usage.limit===90)return
  const change=temporary
   ?'Resend 유료 플랜과 남은 발송량을 확인하셨나요? '+end+'까지 삼육동행 한도를 하루 '+count(limit)+'로 설정합니다.'
   :'삼육동행 한도를 지금부터 하루 90회로 되돌립니다.'
  const impact=usage.used>=limit?'오늘 사용량이 새 한도에 도달해 다음 초기화까지 발송이 중단됩니다.':
   usage.signupUsed>=limit*.9?'다음 초기화까지 비밀번호 재설정만 발송할 수 있습니다.':'오늘 사용한 횟수는 유지됩니다.'
  if(!confirm(change+'\n'+impact+'\nResend 요금제는 변경되지 않습니다. 적용할까요?'))return
  void run('mailCapacity',{limit,days:temporary?days:0,previousLimit:usage.limit,previousUntil:usage.until},'학교 메일 발송 한도를 저장했습니다.')
 }
 return <details>
  <summary>하루 발송 한도 변경</summary>
  <form onSubmit={submit}>
   <div className="pair">
    <Field label="하루 한도">
     <select value={limit} onChange={e=>setLimit(Number(e.target.value))}>
      {[90,500,1500,3000].map(n=><option key={n} value={n}>{count(n)}{n===90?' (기본)':''}</option>)}
     </select>
    </Field>
    {temporary&&<Field label="적용 기간">
     <select required value={days||''} onChange={e=>setDays(Number(e.target.value))}>
      <option value="" disabled>기간 선택</option>
      {[1,7,14,30].map(n=><option value={n} key={n}>{n===1?'다음 초기화까지':n+'일 (오늘 포함)'}</option>)}
     </select>
    </Field>}
   </div>
   <p className="small">{temporary&&end&&end+'까지 적용합니다. '}삼육동행의 발송 한도만 바뀝니다. 이 설정으로 결제가 진행되지 않습니다.</p>
   <button className="btn soft" disabled={temporary?!days:usage.limit===90} type="submit">한도 변경 확인</button>
  </form>
 </details>
}

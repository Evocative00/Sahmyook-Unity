'use client'
import {useState,type FormEvent} from 'react'
import {TriangleAlert} from 'lucide-react'
import type {MailCapacityState} from './data'
import {Field,time,type Run} from './Ride'

type Props={usage:MailCapacityState;run:Run}
const count=(n:number)=>n.toLocaleString('ko-KR')+'회'
const day=86_400_000

export function MailCapacity({usage,run}:Props){
 const {used,limit,until,pausedUntil,resetAt}=usage
 const left=Math.max(0,limit-used)
 const percent=Math.floor(100*used/limit)
 const level=!left||pausedUntil?'stop':percent>=80?'warn':'normal'
 return <section className="mail-capacity" data-level={level} aria-label="학교 메일 인증번호 발송 한도">
  <div className="row">
   <h3>학교 메일 인증번호</h3>
   <strong>오늘 {count(left)} 남음</strong>
  </div>
  <progress aria-label="오늘 인증번호 발송 한도 사용률" value={Math.min(used,limit)} max={limit}/>
  <div className="row small">
   <span>{count(used)} 사용 / {count(limit)} · {percent}%</span>
   <span>매일 오전 9시 초기화 (한국 시간)</span>
  </div>
  <div role="status">
   {level!=='normal'&&<div className="mail-capacity-warning">
    <TriangleAlert size={18} aria-hidden="true"/>
    <div>
     {pausedUntil>0&&<p>Resend 발송이 {time(pausedUntil)}까지 일시 중지됐습니다. 한도를 바꿔도 대기는 유지됩니다.</p>}
     {!left?<p>오늘 한도를 모두 썼습니다. {time(resetAt)}에 다시 시작합니다.</p>:
      percent>=80&&<p>오늘 한도의 80% 이상을 썼습니다. 남은 발송량을 확인하세요.</p>}
    </div>
   </div>}
  </div>
  {until>0&&<p className="small">임시 한도는 {time(until)}까지 적용되고 이후 하루 90회로 돌아갑니다.</p>}
  <p className="small">가입·재발송·비밀번호 재설정에 배정한 횟수로, 발송 실패도 포함됩니다. 실제 사용량은 <a href="https://resend.com/settings/usage" className="link" target="_blank" rel="noreferrer">Resend에서 확인</a>하세요.</p>
  <CapacityEditor key={[limit,until,resetAt].join('-')} usage={usage} run={run}/>
 </section>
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
  const impact=usage.used>=limit?'오늘 사용량이 새 한도에 도달해 다음 초기화까지 발송이 중단됩니다.':'오늘 사용한 횟수는 유지됩니다.'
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

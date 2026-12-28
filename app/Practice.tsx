'use client'

import {useCallback,useEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,CheckCircle2,ClipboardCheck,GraduationCap,HandHeart,RefreshCw,RotateCcw,ShieldCheck} from 'lucide-react'
import {Application} from './Application'
import {KakaoPractice} from './KakaoPractice'
import {DonateForm} from './DonateForm'
import {FundingBoard,MyFunding} from './FundingBoard'
import {Card,type Run} from './Ride'
import {Review} from './Administration'
import {Entry} from './Settlement'
import {ServerOffset} from './OfferClock'
import {transferMinutes} from './transfer-policy'
import {eligibility,type FareDraft} from './application-flow'
import {ledger} from './ledger'
import type {Dashboard} from './data'
import './practice.css'

const roles=[
  {key:'student',name:'학생',icon:GraduationCap},
  {key:'admin',name:'운영자',icon:ClipboardCheck},
  {key:'donor',name:'후원자',icon:HandHeart},
] as const
type Role=typeof roles[number]['key']
const steps=[
  {role:'student',title:'교통비 신청',tip:'카카오 T 캡처 또는 귀갓길 12,300원 예시 영수증 중 하나를 골라 신청하세요.'},
  {role:'admin',title:'영수증 검토',tip:'제출된 증빙과 신청 금액을 비교하고 승인하세요.'},
  {role:'donor',title:'후원 연결',tip:'후원 한도와 표시명을 확인하고 연결을 요청하세요. 분할 후원도 가능해요.'},
  {role:'student',title:'계좌 제공 동의',tip:'가상 계좌를 확인하고 연습 후원자에게 송금 정보를 전달하세요.'},
  {role:'donor',title:'가상 송금 알림',tip:'계좌를 확인하면 '+transferMinutes+'분 제한시간이 시작돼요. 실제 이체 없이 ‘보냈어요’를 누르세요.'},
  {role:'student',title:'수령 확인',tip:'연결 금액을 확인하고 ‘전액 받았어요’를 누르세요.'},
  {role:'admin',title:'정산 대조',tip:'정산 내역을 펼쳐 연결별 금액과 수령액을 비교한 뒤 대조 완료로 표시하세요.'},
  {role:'admin',title:'연습 완료',tip:'교통비 신청부터 수령액 대조까지 모두 마쳤어요. 다시 연습하려면 연습 내역을 초기화하세요.'},
] as const
type Snapshot={role:Role;data:Dashboard;step:number;remaining:number;offset:number}

function newClaim(data:Dashboard){
  return !eligibility(data).complete&&!data.mine.some(r=>!['cancelled','rejected'].includes(r.state))
}

// The operator view is the only one containing review and reconciliation states.
function progress(admin:Dashboard){
  const current=admin.queue.find(r=>r.state!=='cancelled'&&r.state!=='rejected')
  if(!current)return {step:0,remaining:0}
  const {connections,waiting,checked}=ledger(current)
  const active=connections.find(p=>p.state!=='done')
  const step=current.state==='pending'?1:active?.state==='offered'?3:active?.state==='authorized'||active?.state==='overdue'?4:
    active?.state==='sent'?5:waiting>0?2:checked?7:6
  return {step,remaining:waiting}
}

async function sampleReceipt(date:string){
  const canvas=document.createElement('canvas')
  canvas.width=800;canvas.height=480
  const ctx=canvas.getContext('2d')
  if(!ctx)throw Error('이 브라우저에서 예시 영수증을 만들 수 없어요.')
  ctx.fillStyle='#fff';ctx.fillRect(0,0,800,480)
  ctx.fillStyle='#1b64da';ctx.fillRect(0,0,800,14)
  ctx.font='bold 30px sans-serif';ctx.fillText('삼육동행   /   연습용 예시',54,83)
  ctx.fillStyle='#191f28';ctx.font='bold 42px sans-serif';ctx.fillText('택시 이용 영수증',54,164)
  ctx.font='30px sans-serif';ctx.fillText(date+'    20:30    귀갓길',54,222)
  ctx.fillStyle='#d1d6db';ctx.fillRect(54,265,692,2)
  ctx.fillStyle='#191f28';ctx.font='bold 38px sans-serif';ctx.fillText('결제 금액',54,353)
  ctx.textAlign='right';ctx.font='bold 58px sans-serif';ctx.fillText('12,300원',746,353)
  ctx.font='24px sans-serif';ctx.fillStyle='#4e5968';ctx.fillText('실제 결제 내역으로 사용할 수 없습니다.',746,430)
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',.94))
  if(!blob)throw Error('예시 영수증을 만들 수 없어요. 다시 시도해 주세요.')
  return new File([blob],'practice-receipt.jpg',{type:'image/jpeg'})
}

function RoleView({view,run}:{view:Snapshot;run:Run}){
  const {data,role,remaining}=view
  const [draft,save]=useState<FareDraft>()
  if(role==='admin'){
    if(!data.queue.length)return <p className="box">학생이 교통비를 신청하면 이곳에서 증빙을 확인할 수 있어요.</p>
    const final=data.queue.filter(r=>r.state==='done'||r.state==='partial')
    return <div className="stack">
      {!!final.length&&<section className="st-area st-book">
        <h2>정산 내역</h2>
        <div className="st-list">{final.map(r=><Entry key={r.id} row={ledger(r)} run={run}
          log={data.reconciliationLog?.filter(e=>e.id===r.id)||[]}
          review={id=>document.getElementById('practice-'+id)?.focus()}/>)}</div>
      </section>}
      {data.queue.map(r=><div key={r.id+r.rev} id={'practice-'+r.id} tabIndex={-1}>
        <Review r={r} now={data.serverNow} run={run} practice/>
      </div>)}
    </div>
  }
  const student=role==='student'
  const records=student?data.mine:data.giving
  const canGive=!student&&data.stats.waiting>0&&!records.some(r=>['offered','authorized','overdue','sent','hold'].includes(r.state))
  return <ServerOffset.Provider value={view.offset}>
    <div className="stack">
      {student&&newClaim(data)&&<Application data={data} run={run} draft={draft} save={save}
        practiceReceipt={()=>sampleReceipt(data.config.date)}/>}
      {canGive&&<DonateForm data={data} run={run} practiceLimit={remaining}/>}
      {!student&&<MyFunding data={data}/>}
      {!student&&!canGive&&!records.length&&<p className="box">운영자가 영수증을 승인하면 후원을 연결할 수 있어요.</p>}
      {records.map(r=><Card key={r.id+r.rev} r={r} run={run} student={student} approved={data.enrollment.state==='approved'} practice/>)}
    </div>
  </ServerOffset.Provider>
}

class RequestFailure extends Error{
  constructor(readonly status:number,message:string){super(message)}
}
type DashboardResult=(Dashboard&{ready?:true})|{ready:false}
async function request<T=DashboardResult>(role:Role,signal:AbortSignal,body?:Record<string,unknown>){
  const response=await fetch('/api/practice?role='+role,{
    credentials:'same-origin',cache:'no-store',redirect:'error',signal,
    ...(body?{method:'POST',headers:{'Content-Type':'application/json','X-Ride':'1'},body:JSON.stringify(body)}:{})
  })
  const result=await response.json().catch(()=>null)
  if(!response.ok)throw new RequestFailure(response.status,(result as {error?:string}|null)?.error||'연습 화면을 불러오지 못했습니다.')
  if(!result)throw Error()
  return result as T
}

export function Practice(){
  // undefined while loading or when a failed write needs a fresh server snapshot.
  const [view,setView]=useState<Snapshot|null>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [round,setRound]=useState(0)
  const pending=useRef<AbortController|null>(null)
  // Capture one role for the entire write and refresh. Commit both role and
  // dashboard together, including when a second tab resets the practice data.
  const change=useCallback(async(role?:Role,action?:string,values?:Record<string,unknown>,message='')=>{
    if(pending.current)return
    const controller=new AbortController()
    const {signal}=controller
    pending.current=controller
    setBusy(true);setNotice('');setError('')
    let written=false
    try{
      if(action&&role){
        const result=await request<unknown>(role,signal,{...values,action})
        if(action==='reveal')return result
        written=true
      }
      const admin=await request('admin',signal)
      if(signal.aborted)return
      if(admin.ready===false){setView(null);setRound(n=>n+1)}
      else{
        const {step,remaining}=progress(admin)
        const selected=action==='start'||!role?steps[step].role:role
        const data=selected==='admin'?admin:await request(selected,signal)
        if(signal.aborted)return
        setView(data.ready===false?null:{role:selected,data,step,remaining,offset:data.serverNow-Date.now()})
      }
      setNotice(message)
      window.scrollTo(0,0)
    }catch(e){
      if(signal.aborted)return
      if(e instanceof RequestFailure&&e.status===401){
        setView(undefined)
        window.location.replace('/admin/practice?expired=1')
        return
      }
      if(written||!(e instanceof RequestFailure)||e.status===409||e.status>=500)setView(undefined)
      setError(e instanceof RequestFailure?e.message:'연습 상태를 확인할 수 없어요. 새로고침해 내역을 먼저 확인하세요.')
      window.scrollTo(0,0)
    }finally{
      if(pending.current===controller){pending.current=null;setBusy(false)}
    }
  },[])
  useEffect(()=>{
    void change()
    const restored=(e:PageTransitionEvent)=>{if(e.persisted)window.location.reload()}
    window.addEventListener('pageshow',restored)
    return ()=>{
      window.removeEventListener('pageshow',restored)
      pending.current?.abort();pending.current=null
    }
  },[change])
  const run:Run=(action,values,message)=>change(view!.role,action,values,message)
  const next=steps[view?.step??0]
  const complete=view?.step===steps.length-1
  const existing=view?.role==='student'&&!newClaim(view.data)
  const panel=view&&<RoleView key={view.role} view={view} run={run}/>
  return <main className="wrap practice">
    <div className="row practice-bar">
      <a href="/admin"><ArrowLeft size={18} aria-hidden="true"/>운영 관리로 돌아가기</a>
      {view&&<button type="button" disabled={busy} onClick={()=>{
        if(confirm('연습용 신청, 영수증, 후원과 정산 내역을 모두 지울까요? 운영 내역은 그대로 유지됩니다.'))void change('admin','reset')
      }}><RotateCcw size={16} aria-hidden="true"/>연습 초기화</button>}
    </div>
    <div className="row practice-title">
      <h1>신청·후원 연습</h1>
      {(view||error)&&<button type="button" className="refresh" disabled={busy} onClick={()=>void change(view?.role)}><RefreshCw aria-hidden="true"/><span>새로고침</span></button>}
    </div>
    <p className="practice-safety"><ShieldCheck size={19} aria-hidden="true"/>운영과 분리된 연습입니다. 실제 송금과 개인정보 입력은 하지 마세요.</p>
    {error&&<p role="alert" className="error">{error}</p>}
    {view===undefined&&!error&&<p role="status">연습 내역을 확인하고 있어요…</p>}
    {view!==undefined&&<fieldset className="practice-room" disabled={busy} aria-busy={busy}>
    {view===null?<section className="box stack practice-intro">
      <h2>한 화면에서 세 역할을 맡아 보세요</h2>
      <p>예시 영수증이나 카카오 T 이용 내역으로 신청부터 정산까지 연습해요. 연습 내역은 초기화할 때까지 남아요.</p>
      <ol>{roles.map(({key,name,icon:Icon},i)=><li key={key}>
        <Icon aria-hidden="true"/><strong>{name}</strong>
        <span>{['교통비를 신청하고 수령을 확인해요.','영수증을 승인하고 정산 금액을 대조해요.','신청과 연결한 뒤 가상 송금을 알려요.'][i]}</span>
      </li>)}</ol>
      <button type="button" className="btn main" disabled={busy} onClick={()=>void change('admin','start')}>연습 시작<ArrowRight aria-hidden="true"/></button>
    </section>:<>
      <div className="practice-tabs" role="group" aria-label="연습 역할">
        {roles.map(({key,name,icon:Icon})=><button key={key} type="button" aria-pressed={key===view.role} onClick={()=>void change(key)}>
          <Icon size={19} aria-hidden="true"/>{name}
        </button>)}
      </div>
      <section className={'practice-next'+(complete?' complete':'')} aria-live="polite">
        <div className="row">
          <h2>{complete?<CheckCircle2 size={20} aria-hidden="true"/>:<small>{view.step+1} / {steps.length-1}</small>}{next.title}</h2>
          {next.role!==view.role&&<button type="button" onClick={()=>void change(next.role)}>
            {next.role==='student'?'학생으로':next.role==='admin'?'운영자로':'후원자로'} 전환<ArrowRight size={16} aria-hidden="true"/>
          </button>}
        </div>
        <p>{next.tip}</p>
      </section>
      {notice&&<p className="success" role="status">{notice}</p>}
    </>}
      {existing&&panel}
      {(view===null||view.role==='student')&&<KakaoPractice key={round+'-'+existing} data={view?.data} existing={existing} run={run}/>}
      {!existing&&panel}
      {view&&<FundingBoard data={view.data} practice/>}
    </fieldset>}
  </main>
}

export default Practice

'use client'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {Bell,X} from 'lucide-react'
import type {Dashboard} from './data'
import {healthIssues} from './health'
import {matchStatus} from './operations'
import {needsTransferCheck,openLate} from './transfer-policy'
import type {Run} from './Ride'

function activeEvents(d:Dashboard){
 const events=new Map<string,string>()
 for(const [key,label] of healthIssues(d.health,d.mail.manager?.capacity,d.serverNow))events.set('health:'+key,label)
 if((d.mail.manager?.capacity?.recent??0)>=100)events.set('mail:surge','학교 인증번호 급증 (최근 5분 100회 이상)')
 for(const r of d.queue){
  if(r.state==='pending')events.set('fare:'+r.id,'교통비 신청')
  for(const p of r.parts?.length?r.parts:[r]){
   const id=r.id+'/'+p.id
   const {soon,late}=matchStatus(p,d.serverNow)
   if(p.state==='offered'||(p.parent&&['authorized','sent'].includes(p.state)))events.set('match:'+id,'새 후원 연결')
   if(soon)events.set('soon:'+id,'동의 만료 임박')
   if(late)events.set('late:'+p.state+':'+id,p.state==='sent'?'수령 확인 30분 경과':'송금 대기 30분 경과')
   if(p.state==='hold')events.set('hold:'+id,'입금 문제 신고')
   if(needsTransferCheck(p))events.set('transfer:'+id,'송금 여부 확인 필요')
  }
  for(const t of r.timeouts||[])if(openLate(t))events.set('latepay:'+t.id,'연결 종료 후 송금 신고')
 }
 for(const c of d.disputes||[]){
  if(!c.closed&&(c.studentAt||c.donorAt))events.set('answers:'+c.id+':'+c.studentAt+':'+c.donorAt,'신고 답변 도착')
 }
 for(const row of d.enrollment.queue||[]){
  if(row.state==='pending')events.set('review:'+row.id+':'+row.updated,row.kind==='alumni'?'동문 인증 요청':'자동 판독 불가')
 }
 for(const g of d.taxi.groups){
  if(g.confirmed)events.set('taxi:'+g.trip+':'+g.team,'택시 출발 확정')
 }
 return events
}

export function Alerts({data,run,showSettings}:{data:Dashboard;run:Run;showSettings:boolean}){
 const previous=useRef<{events:Map<string,string>;expired:number}|null>(null)
 const [notice,setNotice]=useState('')
 const [desktop,setDesktop]=useState(false)
 const [info,setInfo]=useState('')
 const [error,setError]=useState('')
 useEffect(()=>{
  if(!notice)return
  const timer=setTimeout(()=>setNotice(''),8000)
  return ()=>clearTimeout(timer)
 },[notice])
 useEffect(()=>{
  if(!data.admin){previous.current=null;return}
  const before=previous.current
  const next=activeEvents(data)
  const expired=data.matchOps?.expired??0
  previous.current={events:next,expired}
  if(!before){
   if(next.has('mail:surge'))setNotice(next.get('mail:surge')!)
   return
  }
  const counts=new Map<string,number>()
  for(const [id,label] of next)if(!before.events.has(id))counts.set(label,(counts.get(label)||0)+1)
  if(expired>before.expired)counts.set('기한 만료로 연결 자동 해제',expired-before.expired)
  if(!counts.size)return
  const line=[...counts].map(([label,n])=>(label.startsWith('학교 인증번호')||label.includes(' · '))?label:label+' '+n+'건').join(' · ')
  setNotice(line)
  if(desktop){
   try{
    if(!('Notification' in window)||Notification.permission!=='granted')throw Error()
    const toast=new Notification('삼육동행 운영 알림',{body:line,tag:'samyook-operator'})
    toast.onclick=()=>{window.focus();toast.close()}
   }catch{
    setDesktop(false)
    setInfo('브라우저 알림을 표시하지 못해 화면 알림만 유지합니다.')
   }
  }
 },[data,desktop])
 async function toggle(){
  setInfo('')
  if(desktop){setDesktop(false);return}
  try{
   if(!('Notification' in window))throw Error()
   const permission=Notification.permission==='default'?await Notification.requestPermission():Notification.permission
   if(permission==='granted')setDesktop(true)
   else setInfo('브라우저에서 이 사이트의 알림을 허용해 주세요.')
  }catch{setInfo('이 브라우저에서 알림을 켤 수 없습니다. 화면 알림은 계속 표시됩니다.')}
 }
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const form=e.currentTarget,f=new FormData(form)
  const url=String(f.get('webhook')||'').trim()
  if(!/^https:\/\/discord\.com\/api\/webhooks\/[0-9]+\/[A-Za-z0-9._-]+$/.test(url)){
   setError('Discord 채널에서 복사한 웹후크 주소를 확인하세요.')
   return
  }
  if(!f.has('consent'))return
  setError('')
  form.reset()
  await run('alertSave',{url,consent:true},'Discord 운영 알림을 연결했습니다.')
 }
 if(!data.admin)return null
 return <>
  {notice&&<div role="status" className="toast op-toast"><Bell size={20}/><span>{notice}</span>
   <button type="button" aria-label="운영 알림 닫기" onClick={()=>setNotice('')}><X/></button></div>}
  {showSettings&&<details className="box op-alert-settings">
   <summary>운영 알림 설정　<span className="small" style={{display:'inline'}}>화면 알림 켜짐{desktop?' · 브라우저 켜짐':''}{data.alerts?' · Discord 연결됨':''}</span></summary>
   <div className="box stack" style={{marginTop:8}}>
    <h3>운영자 화면 알림</h3>
    <p className="small">학교 인증번호 발송이 5분간 100회에 도달하면 알려 드립니다. 회원 인증 탭에서 발송량을 확인하고 필요할 때 중지할 수 있어요.</p>
    <p className="small">이 화면에서 교통비 신청, 학생 인증 검토 요청, 입금 문제 신고, 택시 출발 확정을 알려 드립니다. 새 후원 연결과 학생 동의 만료 5분 전, 동의·계좌 확인 기한 만료로 인한 자동 해제, 송금 제한시간 초과, 송금·수령 확인 30분 경과도 화면과 브라우저에서 알립니다. 탭이 비활성화되면 확인이 늦어질 수 있습니다.</p>
    <button type="button" className="btn soft" aria-pressed={desktop} onClick={toggle}><Bell/>{desktop?'브라우저 알림 끄기':'이 탭에서 브라우저 알림 켜기'}</button>
    {info&&<span className="small" role="status">{info}</span>}
    {data.health&&<HealthMail data={data} run={run}/>}
    <div className="row"><h3>Discord 알림 선택 설정</h3><span className={'tag '+(data.alerts?'':'off')}>{data.alerts?'연결됨':'미연결'}</span></div>
    <form className="stack" onSubmit={save} autoComplete="off">
     <label className="field"><span>{data.alerts?'새 웹후크 주소':'채널 웹후크 주소'}</span>
      <input name="webhook" type="password" autoComplete="new-password" required maxLength={512} placeholder="https://discord.com/api/webhooks/…"/>
     </label>
     <span className="small">운영진만 보는 채널을 사용하세요. 저장한 주소는 다시 표시하지 않습니다.</span>
     <label className="agree"><input type="checkbox" name="consent" required/><span>저장 이후 교통비 신청, 학생 인증 검토 요청, 입금 문제 신고, 택시 출발 확정 사실이 이 Discord 채널에 자동 전송되는 데 동의합니다. 개인 정보와 증빙 사진은 보내지 않습니다.</span></label>
     {error&&<span className="error" role="alert">{error}</span>}
     <button className="btn main">{data.alerts?'웹후크 교체':'Discord 알림 연결'}</button>
    </form>
    {data.alerts&&<button type="button" className="link danger" onClick={()=>{if(confirm('자동 발송을 중지하고 저장된 웹후크 주소를 삭제할까요?')){setError('');run('alertSave',{url:'',consent:true},'Discord 알림을 해제했습니다.')}}}>연결 해제 및 주소 삭제</button>}
   </div>
  </details>}
 </>
}

function HealthMail({data,run}:{data:Dashboard;run:Run}){
 const h=data.health!
 const [saving,save]=useState(false)
 async function change(address:string){
  if(saving)return
  save(true)
  try{await run('healthMail',{address,consent:true},address?'장애 알림 이메일을 등록했습니다.':'장애 알림 이메일을 해제했습니다.')}
  finally{save(false)}
 }
 return <section className="stack">
  <div className="row"><h3>장애 알림 이메일</h3><span className={'tag '+(h.mailEnabled?'':'off')}>{h.mailEnabled?'등록됨':'미등록'}</span></div>
  <p className="small">5분마다 서버 오류, 발송 한도·반송률, 수윙스 검토 증가를 확인합니다. 같은 항목은 한 시간에 한 번만 보냅니다. 서버나 메일 서비스 장애 시 알림이 지연될 수 있습니다.</p>
  {h.mailEnabled&&h.lastMail>0&&<p className="small">최근 24시간 내 마지막 발송 요청 성공 · {new Date(h.lastMail).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</p>}
  {h.canNotify?<form className="stack" autoComplete="off" onSubmit={e=>{
   e.preventDefault()
   const form=e.currentTarget,f=new FormData(form),address=String(f.get('address')||'').trim()
   if(!address||!f.has('consent')||!confirm('입력한 운영자 주소로 장애 알림을 받을까요?'))return
   form.reset()
   void change(address)
  }}>
   <label className="field"><span>{h.mailEnabled?'수신 주소 변경':'운영자 수신 주소'}</span>
    <input name="address" type="email" autoComplete="off" required maxLength={254} placeholder="운영자 본인 이메일"/>
   </label>
   <label className="agree"><input name="consent" type="checkbox" required/><span>본인 주소를 암호화해 저장하고 장애 발생 시 Resend로 주소와 경고 내용을 전송하는 데 동의합니다. 회원 정보는 포함하지 않습니다.</span></label>
   <button disabled={saving} className="btn soft">{h.mailEnabled?'수신 주소 변경':'장애 알림 이메일 받기'}</button>
  </form>:<p className="small">메일 발송 설정을 확인하세요.</p>}
  {h.mailEnabled&&<button className="link danger" type="button" disabled={saving} onClick={()=>{if(confirm('수신 주소를 삭제하고 장애 알림 메일을 중지할까요?'))void change('')}}>장애 알림 이메일 해제</button>}
 </section>
}

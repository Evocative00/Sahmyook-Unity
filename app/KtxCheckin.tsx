'use client'

import {useCallback,useContext,useEffect,useRef,useState} from 'react'
import {ArrowLeft,Camera,CheckCircle2,ChevronRight,Clock3} from 'lucide-react'
import {ktxConsent,type Dashboard} from './data'
import {type Run,time} from './Ride'
import {ServerOffset} from './OfferClock'
import {currentLogin} from './student-session'
import {Support} from './Support'
import {ktxEvent} from './ktx'
import {inWindow,ktxDuration,ktxHours,ktxWindow,ktxGestures,ktxMaxAttempts,ktxPhotoMode,type KtxMission} from './ktx-checkin'
import {missionFrame} from './ktx-camera'
import './ktx-checkin.css'
import './ktx-apply.css'

type Props={data:Dashboard;run:Run}

function eligible(d:Dashboard){
 return d.config.date===ktxEvent&&d.mail.verified&&d.mail.school&&d.enrollment.state==='approved'
}

export function KtxCheckin({data:d,run,onBack}:Props&{onBack?:()=>void}){
 if(!onBack)return eligible(d)?<CheckinContent data={d} run={run}/>:null
 return <section className="box ktx-apply-screen">
  <div className="ktx-apply-title">
   <button type="button" onClick={onBack} aria-label="신청 화면으로 돌아가기"><ArrowLeft size={23} aria-hidden="true"/></button>
   <h1>총회 현장 인증</h1>
  </div>
  {eligible(d)?<CheckinContent data={d} run={run} standalone/>:<p>현재 총회 현장 인증을 이용할 수 없어요.</p>}
 </section>
}

function CheckinContent({data:d,run,standalone}:Props&{standalone?:boolean}){
 const mission=d.ktxMission
 if(d.ktxCheckinAt)return <section className="box ktx-checkin ktx-result" role="status">
  <CheckCircle2 size={21} aria-hidden="true"/>
  <div><h3>총회 현장 인증 완료</h3><p>{time(d.ktxCheckinAt)} 제출 · 오는 길과 귀갓길에 모두 적용돼요.</p></div>
 </section>
 if(mission?.state==='pending')return <section className="box ktx-checkin ktx-result" role="status">
  <Clock3 size={21} aria-hidden="true"/>
  <div><h3>총회 현장 사진 검토 중</h3>
   <p>{mission.submitted&&time(mission.submitted)+' 제출 · '}운영진이 확인하고 있어요. 승인되면 왕복 모두 적용돼요.</p>
  </div>
 </section>
 if(d.config.ktxMode!==ktxPhotoMode){
  if(mission?.state!=='rejected')return standalone?<p>현재 총회 현장 인증이 중지되어 있어요.</p>:null
  return <section className="box ktx-checkin">
   <h3>총회 현장 사진 반려</h3><p>{mission.note}</p><p>현재 새 미션 발급은 중지되어 있어요.</p>
   <Support contact={d.config.contact} mode="link"/>
  </section>
 }
 return <CheckinForm key={d.config.rev} data={d} run={run} standalone={standalone}/>
}

function useMissionClock(d:Dashboard){
 const m=d.ktxMission
 // Switching between the form and the mission must not restart the server clock.
 const offset=useContext(ServerOffset)
 const now=useCallback(()=>Date.now()+offset,[offset])
 const [clock,tick]=useState(now)
 const issued=m?.state==='issued'
 const expiry=issued?Math.min(m.expires,ktxWindow.end):0
 useEffect(()=>{
  let timer:number
  function update(){
   const t=now()
   tick(t)
   const next=t<ktxWindow.start?ktxWindow.start:t<expiry?Math.min(expiry,t+1000):ktxWindow.end
   if(t<next)timer=window.setTimeout(update,Math.min(next-t,2_147_483_647))
  }
  update()
  const visibility=()=>{
   if(!document.hidden){clearTimeout(timer);update()}
  }
  document.addEventListener('visibilitychange',visibility)
  return ()=>{
   clearTimeout(timer)
   document.removeEventListener('visibilitychange',visibility)
  }
 },[now,expiry])
 const active=issued&&clock<expiry
 const exhausted=!active&&(m?.attempts??0)>=ktxMaxAttempts
 const open=inWindow(clock),ended=clock>=ktxWindow.end
 const hasClaim=d.mine.some(r=>r.state==='pending'&&r.ktx)
 const seconds=Math.max(0,Math.ceil((expiry-clock)/1000))
 const status=ended?'인증 마감':exhausted?'발급 종료':!open?'시작 전':active?'미션 진행 중':'인증 가능'
 return {now,clock,expiry,active,exhausted,open,ended,hasClaim,seconds,status}
}

export function KtxEntry({data:d,onOpen,inline=false}:{data:Dashboard;onOpen:()=>void;inline?:boolean}){
 const {active,ended,seconds,status,open,exhausted}=useMissionClock(d)
 const m=d.ktxMission
 const complete=!!d.ktxCheckinAt,pending=m?.state==='pending',rejected=m?.state==='rejected'
 const paused=d.config.ktxMode!==ktxPhotoMode
 if(!eligible(d)||paused&&!complete&&!pending&&!rejected)return null
 const Icon=complete?CheckCircle2:pending||active?Clock3:Camera
 const action=complete?'인증 완료':pending?'검토 중':rejected?'반려 확인':
  active?'이어서 하기':open&&!exhausted?'인증하기':status
 const hint=complete?'왕복 모두 적용돼요.':pending?'운영진이 사진을 확인하고 있어요.':
  active?'남은 시간 '+Math.floor(seconds/60)+'분 '+String(seconds%60).padStart(2,'0')+'초':
  paused?'현재 미션 발급이 중지됐어요.':ended||exhausted?'미인증 시 운영진에게 문의해 주세요.':
  rejected?'반려 사유를 확인해 주세요.':inline?ktxHours.replace(' (한국 시간)',''):'택시 외 교통수단은 왕복 1회'
 const tone=complete?'done':pending?'pending':rejected||ended||exhausted?'closed':'ready'
 return <button type="button" className={'ktx-entry ktx-'+tone+(inline?' ktx-inline':'')} onClick={onOpen}>
  <span className="ktx-entry-icon"><Icon size={21} aria-hidden="true"/></span>
  <span className="ktx-entry-text">
   <strong>총회 현장 인증</strong>
   <small>{hint}</small>
  </span>
  <span className="ktx-entry-action">{action}<ChevronRight size={17} aria-hidden="true"/></span>
 </button>
}

function CheckinForm({data:d,run,standalone}:Props&{standalone?:boolean}){
 const m=d.ktxMission
 const [expanded,expand]=useState(false)
 const [session,consent]=useState('')
 const [issuing,setIssuing]=useState(false)
 const {now,clock,active,exhausted,open,ended,expiry,seconds,status,hasClaim}=useMissionClock(d)
 useEffect(()=>{
  if(session&&session!==currentLogin()?.session)consent('')
 },[clock,session])
 useEffect(()=>{
  const hide=()=>consent('')
  const visibility=()=>{if(document.hidden)hide()}
  document.addEventListener('visibilitychange',visibility)
  window.addEventListener('pagehide',hide)
  return ()=>{
   document.removeEventListener('visibilitychange',visibility)
   window.removeEventListener('pagehide',hide)
  }
 },[])
 if(!standalone&&ended&&!m&&!hasClaim)return null
 const visible=standalone||expanded||hasClaim||!!m
 const valid=()=>!!session&&session===currentLogin()?.session&&!document.hidden&&inWindow(now())
 async function issue(){
  if(!valid()||issuing)return
  setIssuing(true)
  try{await run('ktxIssue',{configRev:d.config.rev,consent:true},'미션을 받았어요. 남은 시간 안에 사진을 제출해 주세요.')}
  finally{setIssuing(false)}
 }
 const instructions=standalone&&!active&&!ended&&!exhausted
 return <section className={standalone?'ktx-checkin ktx-standalone':'box ktx-checkin'} aria-label="총회 현장 인증">
  {(!standalone||ended||exhausted)&&<div className="ktx-head"><Camera size={20} aria-hidden="true"/><h3>총회 현장 인증</h3><span>{status}</span></div>}
  {instructions?<MissionSteps attempts={m?.attempts??0} open={open}/>:
   !active&&<p>{ktxHours}<br/>택시비만 신청하면 인증이 필요 없어요. 다른 교통수단은 신청 전후 한 번만 인증하면 왕복에 적용돼요.</p>}
  {m?.state==='rejected'&&<p className="ktx-reason" role="alert"><strong>사진이 반려됐어요.</strong> {m.note}</p>}
  {m?.state==='issued'&&!active&&<p role="status">미션 시간이 끝났어요. 제출하지 않은 사진은 사라져요.</p>}
  {exhausted&&<p>미션 발급 {ktxMaxAttempts}회를 모두 사용했어요.</p>}
  {open&&!exhausted&&(!visible?
   <button type="button" className="btn soft" onClick={()=>expand(true)}>현장 미션 시작</button>:
   <>
    {active&&m&&<div className="ktx-task">
     <div className="row"><b>미션 {m.attempts} / {ktxMaxAttempts}</b>
      <span role="timer" aria-label="남은 제출 시간" className={seconds<=30?'ktx-soon':''}>{Math.floor(seconds/60)}분 {String(seconds%60).padStart(2,'0')}초</span>
     </div>
     <strong>{ktxGestures[m.gesture]}</strong>
     <p>손동작과 오늘 총회 현수막이나 무대가 함께 보이게 찍어 주세요.</p>
    </div>}
    {!active&&!standalone&&<p>총회 현수막이나 무대 앞에서 안내된 손동작과 배경을 함께 촬영해요. 미션을 받으면 <b>{ktxDuration/60_000}분 이내</b>에 제출하세요. 20시에는 남은 시간과 관계없이 마감돼요. (발급 {m?.attempts??0}/{ktxMaxAttempts}회)</p>}
    {!instructions&&<p className="small">촬영이 허용된 곳에서만 찍어 주세요. 얼굴, 명찰, 투표 내용이 나오지 않도록 해 주세요.</p>}
    {standalone?<details>
     <summary>현장 사진 수집 및 이용 안내</summary><p className="small">{ktxConsent}</p>
    </details>:(!active||!session)&&<p className="small">{ktxConsent}</p>}
    <label className="agree"><input type="checkbox" checked={!!session} disabled={issuing}
     onChange={e=>consent(e.target.checked?currentLogin()?.session||'':'')}/>
     <span>현장 사진 수집 및 이용에 동의합니다.</span></label>
    {active&&m?session&&<MissionCamera key={m.id+'-'+m.rev} mission={m} configRev={d.config.rev}
      valid={()=>valid()&&now()<expiry} run={run}/>:
     <button type="button" className="btn main" disabled={!session||issuing} onClick={issue}>
      {standalone&&<Camera size={19} aria-hidden="true"/>}
      {issuing?'미션 받는 중…':m?'새 미션 받기':'미션 받기'}</button>}
    {!standalone&&active&&session&&<details>
     <summary>현장 사진 수집·이용 동의 내용</summary>
     <p className="small">{ktxConsent}</p>
    </details>}
   </>)}
  {(standalone||ended||exhausted||open&&visible)&&<div className="ktx-help">
   {!instructions&&<p className="small">{ended||exhausted?'인증을 마치지 못했다면':'촬영이나 손동작이 어렵다면'} 사진을 보내지 말고 운영진에게 문의해 주세요.</p>}
   <Support contact={d.config.contact} mode="link"/>
  </div>}
 </section>
}

function MissionSteps({attempts,open}:{attempts:number;open:boolean}){
 const day=new Date(ktxWindow.start).toLocaleDateString('ko-KR',{month:'long',day:'numeric',weekday:'short',timeZone:'Asia/Seoul'})
 const clock=(ms:number)=>new Date(ms).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Seoul'})
 return <div className="ktx-instructions">
  <h2>총회 현장에서 한 번만 인증해요</h2>
  <p>택시만 타셨다면 인증이 필요 없어요. 다른 교통수단은 신청 전후 한 번만 인증하면 왕복에 적용돼요.</p>
  <div className="ktx-times"><span>{day}</span><strong>{clock(ktxWindow.start)}~{clock(ktxWindow.end)}</strong></div>
  {!open&&<p role="status">인증 시작 전이에요. 위 시간에 미션을 받을 수 있어요.</p>}
  <ol>
   <li><b>현장에서 미션을 받으세요</b>
    <p>화면에 따라 할 손동작이 나와요. {attempts?'미션을 '+(ktxMaxAttempts-attempts)+'번 더 받을 수 있어요.':'미션은 최대 '+ktxMaxAttempts+'번까지 받을 수 있어요.'}</p></li>
   <li><b>손동작과 총회 현장을 함께 찍으세요</b>
    <p>현수막이나 무대가 보이는 곳에서 찍어 주세요. 얼굴, 명찰, 투표 내용은 나오지 않게 해 주세요.</p></li>
   <li><b>미션을 받은 뒤 {ktxDuration/60_000}분 안에 제출하세요</b>
    <p>시간이 남아 있어도 오후 8시에 마감돼요.</p></li>
  </ol>
  <p className="ktx-safety">촬영이 허용된 곳에서만 찍어 주세요. 촬영이나 손동작이 어렵다면 운영진에게 문의해 주세요.</p>
 </div>
}

function MissionCamera({mission,configRev,valid,run}:{mission:KtxMission;configRev:number;valid:()=>boolean;run:Run}){
 const video=useRef<HTMLVideoElement>(null)
 const stream=useRef<MediaStream|null>(null)
 const request=useRef(0)
 const [mode,setMode]=useState<'idle'|'starting'|'ready'>('idle')
 const [frame,setFrame]=useState<ReturnType<typeof missionFrame>>()
 const [error,fail]=useState('')
 const [sending,send]=useState(false)
 useEffect(()=>{
  if(mode==='ready'||frame)video.current?.parentElement?.scrollIntoView({block:'nearest'})
 },[mode,frame])
 const stop=useCallback(()=>{
  request.current++
  stream.current?.getTracks().forEach(track=>track.stop())
  stream.current=null
  if(video.current)video.current.srcObject=null
 },[])
 useEffect(()=>{
  const hide=()=>{if(document.hidden)stop()}
  window.addEventListener('pagehide',stop)
  document.addEventListener('visibilitychange',hide)
  return ()=>{
   window.removeEventListener('pagehide',stop)
   document.removeEventListener('visibilitychange',hide)
   stop()
  }
 },[stop])
 function close(){
  stop()
  setMode('idle')
 }
 async function start(){
  if(!valid())return
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){
   fail('카메라를 사용할 수 없어요. Safari나 Chrome에서 삼육동행을 열어 주세요.')
   return
  }
  close()
  fail('')
  setFrame(undefined)
  setMode('starting')
  const id=request.current
  try{
   const media=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:960}}})
   const player=video.current
   if(id!==request.current||!player||!valid()){
    media.getTracks().forEach(track=>track.stop())
    return
   }
   stream.current=media
   media.getVideoTracks()[0].onended=()=>{
    if(id===request.current){close();fail('카메라가 중단됐어요. 다시 열어 주세요.')}
   }
   player.srcObject=media
   await player.play()
   if(id===request.current)setMode('ready')
  }catch(e){
   if(id!==request.current)return
   close()
   fail(e instanceof DOMException&&e.name==='NotAllowedError'?
    '카메라 권한이 꺼져 있어요. 브라우저의 사이트 설정에서 카메라를 허용하고 다시 시도해 주세요.':
    '카메라를 열지 못했어요. 다른 카메라 앱을 닫고 Safari나 Chrome에서 다시 시도해 주세요.')
  }
 }
 function capture(){
  if(!valid()||mode!=='ready'||!video.current)return
  try{
   setFrame(missionFrame(video.current))
   fail('')
   close()
  }catch{fail('사진이 찍히지 않았어요. 잠시 후 다시 촬영해 주세요.')}
 }
 async function submit(){
  if(!frame||!valid()||sending)return
  send(true)
  try{
   const result=await run('ktxSubmit',{id:mission.id,rev:mission.rev,configRev,consent:true,...frame},'현장 사진을 제출했어요. 운영진이 검토할게요.')
   if(result?.ok)setFrame(undefined)
  }finally{send(false)}
 }
 return <div className="ktx-camera">
  <video hidden={mode==='idle'} ref={video} muted playsInline autoPlay aria-label="현장 카메라 화면"/>
  {frame?<><img src={frame.photo} alt="제출할 현장 사진"/>
   <p className="small">미션과 배경이 선명하고 얼굴이나 개인정보가 없는지 확인하세요.</p>
   <div className="ktx-actions">
    <button type="button" className="btn soft" disabled={sending} onClick={start}>다시 촬영</button>
    <button type="button" className="btn main" disabled={sending} onClick={submit}>{sending?'제출 중…':'사진 제출'}</button>
   </div>
  </>:mode==='idle'?<button type="button" className="btn main" onClick={start}><Camera size={19} aria-hidden="true"/>카메라 열기</button>:
   <div className="ktx-actions">
    <button type="button" className="btn soft" onClick={close}>닫기</button>
    <button type="button" className="btn main" disabled={mode!=='ready'} onClick={capture}>{mode==='starting'?'준비 중…':'촬영하기'}</button>
   </div>}
  {error&&<p className="error" role="alert">{error}</p>}
 </div>
}

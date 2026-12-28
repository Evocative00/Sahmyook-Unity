'use client'

import {useCallback,useContext,useEffect,useRef,useState} from 'react'
import {Camera,Check,CheckCircle2,ChevronLeft,ChevronRight,Clock3,ShieldCheck,X} from 'lucide-react'
import {ktxConsent,type Dashboard} from './data'
import {type Run,time} from './Ride'
import {ServerOffset} from './OfferClock'
import {currentLogin} from './student-session'
import {Support} from './Support'
import {ktxEvent} from './ktx'
import {checkinClosesAt,checkinRange,inWindow,ktxDuration,ktxHours,ktxWindow,ktxGestures,ktxMaxAttempts,ktxPhotoMode,type KtxMission} from './ktx-checkin'
import {missionFrame} from './ktx-camera'
import {MissionConsent,MissionExample,MissionHelp,MissionTimer} from './KtxExample'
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
   <button type="button" onClick={onBack} aria-label="신청 화면으로 돌아가기"><ChevronLeft size={23} aria-hidden="true"/></button>
   <h1>총회 현장 인증</h1>
   <MissionHelp contact={d.config.contact}/>
  </div>
  {eligible(d)?<CheckinContent data={d} run={run} standalone/>:<p>현재 총회 현장 인증을 이용할 수 없어요.</p>}
 </section>
}

function CheckinContent({data:d,run,standalone}:Props&{standalone?:boolean}){
 const mission=d.ktxMission
 if(d.ktxCheckinAt)return <section className="box ktx-checkin ktx-result" role="status">
  <CheckCircle2 size={21} aria-hidden="true"/>
  <div><h3>총회 현장 인증 완료</h3><p>{time(d.ktxCheckinAt)} 제출 · 추가로 인증할 필요가 없어요.</p></div>
 </section>
 if(mission?.state==='pending')return <Submitted submitted={mission.submitted}/>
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
 const hint=complete?'현장 사진이 승인됐어요.':pending?'운영진이 사진을 확인하고 있어요.':
  active?'남은 시간 '+Math.floor(seconds/60)+'분 '+String(seconds%60).padStart(2,'0')+'초':
  paused?'현재 미션 발급이 중지됐어요.':ended||exhausted?'미인증 시 운영진에게 문의해 주세요.':
  rejected?'반려 사유를 확인해 주세요.':inline?ktxHours.replace(' (한국 시간)',''):'택시비만 신청하면 면제'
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

function VenueGuide(){
 return <div className="ktx-venue">
  <div><b>실외</b><span>70주년기념관 건물이 잘 보이게 찍어 주세요.</span></div>
  <div><b>실내</b><span>총회 현수막, 무대, 총회 안내판 중 하나를 담아 주세요.</span></div>
 </div>
}

function Submitted({submitted}:{submitted:number|null}){
 return <section className="box ktx-checkin ktx-result ktx-submitted" role="status">
  <Clock3 size={34} aria-hidden="true"/>
  <div><b>{submitted?time(submitted)+' · ':''}사진 제출 완료</b>
   <h3>운영진 검토 중이에요</h3>
   <p>검토 중에도 영수증을 제출할 수 있어요.<br/>검토 결과는 마이페이지에서 확인하세요.</p>
  </div>
 </section>
}

function CheckinForm({data:d,run,standalone}:Props&{standalone?:boolean}){
 const m=d.ktxMission
 const [expanded,expand]=useState(false)
 const [session,consent]=useState('')
 const [issuing,setIssuing]=useState(false)
 const [submitted,setSubmitted]=useState<string>()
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
 const valid=()=>!!session&&session===currentLogin()?.session&&!document.hidden&&inWindow(now())
 // A successful POST can be followed by a failed dashboard refresh.
 if(m&&submitted===m.id)return <Submitted submitted={null}/>
 if(active&&open&&m){
  const checked=!!session&&session===currentLogin()?.session
  return <section id={standalone?undefined:'onsite-photo'} tabIndex={-1} className={standalone?'ktx-checkin ktx-standalone':'box ktx-checkin'} aria-label="총회 현장 인증">
   {!standalone&&<div className="ktx-head"><Camera size={20} aria-hidden="true"/><h3>총회 현장 인증</h3><MissionHelp contact={d.config.contact}/></div>}
   <MissionCamera key={m.id+'-'+m.rev} mission={m} seconds={seconds} configRev={d.config.rev}
    checked={checked} onConsent={value=>consent(value?currentLogin()?.session||'':'')}
    valid={()=>valid()&&now()<expiry} onSubmitted={()=>setSubmitted(m.id)} run={run}/>
  </section>
 }
 const visible=standalone||expanded||hasClaim||!!m
 async function issue(){
  if(!valid()||issuing)return
  setIssuing(true)
  try{await run('ktxIssue',{configRev:d.config.rev,consent:true},'')}
  finally{setIssuing(false)}
 }
 const instructions=standalone&&!ended&&!exhausted
 return <section id={standalone?undefined:'onsite-photo'} tabIndex={-1} className={standalone?'ktx-checkin ktx-standalone':'box ktx-checkin'} aria-label="총회 현장 인증">
  {!standalone?<div className="ktx-head"><Camera size={20} aria-hidden="true"/><h3>총회 현장 인증</h3><span>{status}</span></div>:
   (ended||exhausted)&&<h2>{status}</h2>}
  {instructions?<MissionSteps attempts={m?.attempts??0} open={open}/>:
   <p>{ktxHours}<br/>택시비만 신청하면 인증이 필요 없어요. 교내 주차비는 신청 전에 현장 사진을 제출해 주세요.</p>}
  {m?.state==='rejected'&&<p className="ktx-reason" role="alert"><strong>사진이 반려됐어요.</strong> {m.note}</p>}
  {m?.state==='issued'&&!active&&<p role="status">미션 시간이 끝났어요. 제출하지 않은 사진은 사라져요.</p>}
  {exhausted&&<p>미션 발급 {ktxMaxAttempts}회를 모두 사용했어요.</p>}
  {open&&!exhausted&&(!visible?
   <button type="button" className="btn soft" onClick={()=>expand(true)}>현장 미션 시작</button>:
   <>
    {!standalone&&<>
     <p>70주년기념관 안이나 밖에서 지정된 손동작과 아래 배경 중 하나를 함께 찍어 주세요.</p>
     <VenueGuide/>
     <p>미션을 받으면 <b>{ktxDuration/60_000}분 이내</b>에 제출하세요. {checkinClosesAt}에 마감돼요. (발급 {m?.attempts??0}/{ktxMaxAttempts}회)</p>
    </>}
    {!instructions&&<p className="small">촬영이 허용된 곳에서만 찍어 주세요. 얼굴, 명찰, 투표 내용이 나오지 않도록 해 주세요.</p>}
    {standalone?<details>
     <summary>현장 사진 수집 및 이용 안내</summary><p className="small">{ktxConsent}</p>
    </details>:<p className="small">{ktxConsent}</p>}
    <label className="agree"><input type="checkbox" checked={!!session} disabled={issuing}
     onChange={e=>consent(e.target.checked?currentLogin()?.session||'':'')}/>
     <span>현장 사진 수집 및 이용에 동의합니다.</span></label>
    <button type="button" className="btn main" disabled={!session||issuing} onClick={issue}>
      {standalone&&<Camera size={19} aria-hidden="true"/>}
      {issuing?'미션 받는 중…':m?'새 미션 받기':'미션 받기'}</button>
   </>)}
  {(standalone||ended||exhausted||open&&visible)&&<div className="ktx-help">
   {!instructions&&<p className="small">{ended||exhausted?'인증을 마치지 못했다면':'촬영이나 손동작이 어렵다면'} 사진을 보내지 말고 운영진에게 문의해 주세요.</p>}
   <Support contact={d.config.contact} mode="link"/>
  </div>}
 </section>
}

function MissionSteps({attempts,open}:{attempts:number;open:boolean}){
 const day=new Date(ktxWindow.start).toLocaleDateString('ko-KR',{month:'long',day:'numeric',weekday:'short',timeZone:'Asia/Seoul'})
 return <div className="ktx-instructions">
  <h2>총회 현장에서 한 번만 인증해요</h2>
  <p>택시비만 신청하면 면제예요. 교내 주차비는 신청 전, 나머지는 신청 전후 한 번만 인증하세요.</p>
  <div className="ktx-times"><span>{open?'현장 인증 마감':day}</span><strong>{open?checkinClosesAt:checkinRange}</strong></div>
  {!open&&<p role="status">인증 시작 전이에요. 위 시간에 미션을 받을 수 있어요.</p>}
  <ol>
   <li><b>현장에서 미션을 받으세요</b>
    <p>브이, 따봉 등 손동작 하나가 무작위로 나와요. {attempts?'남은 발급 횟수는 '+(ktxMaxAttempts-attempts)+'회예요.':'미션은 최대 '+ktxMaxAttempts+'회까지 받을 수 있어요.'}</p></li>
   <li><b>손동작과 배경을 한 장에 담으세요</b>
    <VenueGuide/>
    <p>‘사진 찍기’를 눌러 바로 촬영해요. 사진첩에 저장된 사진은 사용할 수 없어요.</p></li>
   <li><b>미션을 받은 뒤 {ktxDuration/60_000}분 안에 제출하세요</b>
    <p>시간이 남아 있어도 {checkinClosesAt}에 마감돼요.</p></li>
  </ol>
  <p className="ktx-safety">촬영이 허용된 곳에서 얼굴·명찰·투표 내용이 나오지 않게 찍어 주세요. 촬영이나 손동작이 어렵다면 운영진에게 문의해 주세요.</p>
 </div>
}

type CameraProps={
 mission:KtxMission;seconds:number;configRev:number;valid:()=>boolean;run:Run
 checked:boolean;onConsent:(checked:boolean)=>void;onSubmitted:()=>void
}

function MissionCamera({mission,seconds,configRev,valid,run,checked,onConsent,onSubmitted}:CameraProps){
 const [indoor,select]=useState(false)
 const viewfinder=useRef<HTMLDialogElement>(null)
 const preview=useRef<HTMLImageElement>(null)
 const video=useRef<HTMLVideoElement>(null)
 const stream=useRef<MediaStream|null>(null)
 const request=useRef(0)
 const starting=useRef<number|undefined>(undefined)
 const [mode,setMode]=useState<'idle'|'starting'|'ready'>('idle')
 const [frame,setFrame]=useState<ReturnType<typeof missionFrame>>()
 const [error,fail]=useState('')
 const [sending,send]=useState(false)
 useEffect(()=>{
  if(frame)preview.current?.closest('.ktx-camera')?.scrollIntoView({block:'nearest'})
 },[frame])
 const stop=useCallback(()=>{
  request.current++
  clearTimeout(starting.current)
  stream.current?.getTracks().forEach(track=>track.stop())
  stream.current=null
  if(video.current)video.current.srcObject=null
  if(viewfinder.current?.open)viewfinder.current.close()
 },[])
 const close=useCallback(()=>{
  stop()
  setMode('idle')
 },[stop])
 const discard=useCallback(()=>{
  close()
  setFrame(undefined)
  fail('')
 },[close])
 useEffect(()=>{
  if(!checked)discard()
 },[checked,discard])
 useEffect(()=>{
  const hide=()=>{if(document.hidden)discard()}
  window.addEventListener('pagehide',discard)
  document.addEventListener('visibilitychange',hide)
  return ()=>{
   window.removeEventListener('pagehide',discard)
   document.removeEventListener('visibilitychange',hide)
   stop()
  }
 },[stop,discard])
 async function start(){
  if(!valid()||mode!=='idle'||sending)return
  const dialog=viewfinder.current
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia||!dialog?.showModal){
   fail('카메라를 사용할 수 없어요. Safari나 Chrome에서 삼육동행을 열어 주세요.')
   return
  }
  close()
  fail('')
  // Keep the last capture until a replacement is ready, even if permission fails.
  setMode('starting')
  const id=request.current
  try{
   dialog.showModal()
   const media=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:960}}})
   const player=video.current
   if(id!==request.current||!player||!valid()){
    media.getTracks().forEach(track=>track.stop())
    if(id===request.current)close()
    return
   }
   stream.current=media
   media.getVideoTracks()[0].onended=()=>{
    if(id===request.current){close();fail('카메라가 중단됐어요. 다시 열어 주세요.')}
   }
   starting.current=window.setTimeout(()=>{
    if(id===request.current){close();fail('카메라 영상이 시작되지 않았어요. 카메라를 다시 열어 주세요.')}
   },12000)
   player.srcObject=media
   await player.play()
   if(id===request.current){
    clearTimeout(starting.current)
    if(!valid()){close();return}
    setMode('ready')
   }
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
   setFrame(missionFrame(video.current,stream.current))
   fail('')
   close()
  }catch{
   close()
   fail('카메라의 현재 화면을 확인할 수 없어요. 사진 찍기를 다시 눌러 주세요.')
  }
 }
 async function submit(){
  if(!frame||!valid()||sending)return
  send(true)
  try{
   const result=await run('ktxSubmit',{id:mission.id,rev:mission.rev,configRev,consent:true,...frame},'현장 사진을 제출했어요. 운영진이 검토할게요.')
   if(result?.ok)onSubmitted()
  }finally{send(false)}
 }
 return <>
  {!frame&&<>
   <MissionExample mission={mission} seconds={seconds} indoor={indoor} select={select}/>
   <MissionConsent checked={checked} onChange={onConsent}/>
  </>}
  <div className="ktx-camera">
  <dialog ref={viewfinder} className="ktx-viewfinder" aria-label="현장 사진 찍기"
   onCancel={e=>{e.preventDefault();close()}}>
   <div className="ktx-lens-head">
    <button type="button" onClick={close} aria-label="카메라 닫기"><X aria-hidden="true"/></button>
    <b>현장 인증</b>
    <MissionTimer seconds={seconds}/>
   </div>
   <div className="ktx-lens-pose">
    <strong>{ktxGestures[mission.gesture]}</strong>
    <p>{indoor?'총회 현수막·무대·안내판 중 하나를 함께 담아 주세요.':'손동작과 70주년기념관 건물을 함께 담아 주세요.'}</p>
   </div>
   <div className="ktx-lens-video">
    <video ref={video} muted playsInline autoPlay disablePictureInPicture aria-label="현장 카메라 화면"/>
    {mode==='starting'&&<span role="status">카메라를 준비하고 있어요</span>}
   </div>
   <div className="ktx-shutter">
    <button type="button" aria-label="촬영하기" disabled={mode!=='ready'} onClick={capture}><Camera size={25} aria-hidden="true"/></button>
    <span>{mode==='starting'?'준비 중…':'촬영하기'}</span>
   </div>
  </dialog>
  {frame?<>
   <div className="ktx-mission-meta"><b>사진 확인</b><MissionTimer seconds={seconds}/></div>
   <h3>이 사진으로 제출할까요?</h3>
   <img ref={preview} src={frame.photo} alt="제출할 현장 사진"/>
   <div className="ktx-tip"><Check size={17} aria-hidden="true"/><span>손동작이 <b>‘{ktxGestures[mission.gesture]}’</b>와 일치하고 현장 배경이 잘 보이는지 확인해 주세요.</span></div>
   <div className="ktx-tip"><ShieldCheck size={17} aria-hidden="true"/><span>얼굴·명찰·투표 내용이 보이면 다시 찍어 주세요.</span></div>
   <div className="ktx-actions">
    <button type="button" className="btn soft" disabled={sending||mode!=='idle'||!checked} onClick={start}>다시 찍기</button>
    <button type="button" className="btn main" disabled={sending||mode!=='idle'||!checked} onClick={submit}>{sending?'제출 중…':'사진 제출'}</button>
   </div>
  </>:<>
   <button type="button" className="btn main" disabled={!checked||mode!=='idle'||!ktxGestures[mission.gesture]} onClick={start}><Camera size={19} aria-hidden="true"/>사진 찍기</button>
   <p className="small ktx-live-note">{checked?'촬영이 허용된 곳에서 카메라로 직접 찍어 주세요.':'촬영하려면 현장 사진 수집·이용에 동의해 주세요.'}</p>
  </>}
  {error&&<p className="error" role="alert">{error}</p>}
  </div>
 </>
}

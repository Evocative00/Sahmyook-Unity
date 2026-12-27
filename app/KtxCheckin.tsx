'use client'

import {useEffect,useRef,useState} from 'react'
import {CheckCircle2,MapPin} from 'lucide-react'
import {ktxConsent,type Dashboard} from './data'
import {type Run,time} from './Ride'
import {currentLogin} from './student-session'
import {Support} from './Support'
import {ktxEvent} from './ktx'
import {inWindow,ktxHours,ktxWindow,positionError} from './ktx-checkin'
import './ktx-checkin.css'

export function KtxCheckin({data:d,run}:{data:Dashboard;run:Run}){
 if(d.config.date!==ktxEvent||!d.config.ktxPolicy?.trim()||!d.mail.verified||!d.mail.school||d.enrollment.state!=='approved')return null
 const pending=d.mine.some(r=>r.state==='pending'&&r.ktx)
 if(d.ktxCheckinAt)return <section className="box ktx-location ktx-done" role="status">
  <CheckCircle2 size={21} aria-hidden="true"/>
  <div><h3>KTX 현장 인증 완료</h3><p>{time(d.ktxCheckinAt)} · 상경편과 귀가편 모두 적용돼요.</p></div>
 </section>
 if(!pending&&d.serverNow>=ktxWindow.end)return null
 // A changed policy invalidates consent and any pending location callback.
 return <CheckinForm key={d.config.ktxPolicy} data={d} run={run} pending={pending}/>
}

function CheckinForm({data:d,run,pending}:{data:Dashboard;run:Run;pending:boolean}){
 const [agree,consent]=useState(false)
 const [busy,locating]=useState(false)
 const [error,fail]=useState('')
 const [expanded,expand]=useState(false)
 const attempt=useRef(0)
 const [clock,tick]=useState(d.serverNow)
 // Re-render only at the window boundaries or when the server sends a new clock.
 useEffect(()=>{
  tick(d.serverNow)
  const timers=[ktxWindow.start,ktxWindow.end]
   .filter(t=>t>d.serverNow&&t-d.serverNow<=2147483647)
   .map(t=>setTimeout(()=>tick(t),t-d.serverNow))
  return ()=>timers.forEach(t=>clearTimeout(t))
 },[d.serverNow])
 useEffect(()=>()=>{attempt.current++},[])
 const open=inWindow(clock),ended=clock>=ktxWindow.end
 const visible=expanded||pending
 function locate(){
  if(!agree||!open||busy)return
  const session=currentLogin()?.session
  if(!session){fail('다시 로그인한 뒤 시도해 주세요.');return}
  if(!window.isSecureContext||!navigator.geolocation){
   fail('위치를 사용할 수 없어요. Safari나 Chrome에서 삼육동행을 열어 주세요.');return
  }
  const id=++attempt.current
  fail('');locating(true)
  const stop=(message:string)=>{
   if(id===attempt.current){locating(false);fail(message)}
  }
  try{
   navigator.geolocation.getCurrentPosition(async ({coords,timestamp})=>{
    if(id!==attempt.current)return
    if(session!==currentLogin()?.session){stop('계정이 변경됐어요. 다시 시도해 주세요.');return}
    const position={latitude:coords.latitude,longitude:coords.longitude,accuracy:coords.accuracy,measuredAt:timestamp}
    // Keep inaccurate or out-of-area measurements on this device. The API checks again.
    const problem=positionError(position,Date.now())
    if(problem){stop(problem);return}
    const result=await run('ktxCheckin',{consent:true,position,configRev:d.config.rev},'KTX 현장 인증을 완료했어요.')
    stop(result?.ok?'':'인증 결과를 확인하지 못했어요. 새로고침 후 다시 시도해 주세요.')
   },err=>stop(err.code===1?'위치 권한이 꺼져 있어요. 기기와 브라우저 설정에서 이 사이트의 정확한 위치를 허용해 주세요.':
    err.code===3?'위치 확인 시간이 초과됐어요. 건물 입구나 창가에서 다시 시도해 주세요.':
    '현재 위치를 찾지 못했어요. 정확한 위치를 켜고 Safari나 Chrome에서 다시 시도해 주세요.'),
    {enableHighAccuracy:true,maximumAge:0,timeout:15000})
  }catch{stop('이 브라우저에서 위치를 확인할 수 없어요. Safari나 Chrome에서 다시 시도해 주세요.')}
 }
 return <section className="box ktx-location" aria-label="KTX 현장 인증">
  <div className="ktx-head"><MapPin size={20} aria-hidden="true"/><h3>KTX 현장 인증</h3>
   <span>{ended?'인증 마감':open?'인증 가능':'시작 전'}</span></div>
  <p>{ktxHours}<br/>70주년기념관 대강당 반경 {ktxWindow.radius}m 이내</p>
  {!ended&&<p>{pending?'KTX를 신청했어요. 현장 인증 후에 승인받을 수 있어요.':'KTX 이용자만 신청 전후 한 번 인증하세요. 왕복 모두 적용돼요.'}</p>}
  {open&&!visible&&<button type="button" className="btn soft" onClick={()=>expand(true)}>현장 인증 안내 및 시작</button>}
  {open&&visible&&<>
   <strong>KTX 위치정보 이용약관</strong>
   <p className="small" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{d.config.ktxPolicy}</p>
   <p className="small">{ktxConsent}</p>
   <label className="agree"><input type="checkbox" checked={agree} disabled={busy} onChange={e=>consent(e.target.checked)}/>
    <span>위치정보 이용약관을 확인하고 위치정보 수집 및 이용에 동의합니다.</span></label>
   <button type="button" className="btn main" disabled={!agree||busy} onClick={locate}>
    {busy?'현재 위치 확인 중…':error?'위치 다시 확인하기':'내 위치로 인증하기'}</button>
   {error&&<p className="error" role="alert">{error}</p>}
  </>}
  {(ended||error)&&<div><p className="small">인증하지 못했다면 운영진에게 문의해 주세요. 좌표나 위치 화면은 보내지 마세요.</p><Support contact={d.config.contact} mode="link"/></div>}
 </section>
}

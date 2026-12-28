'use client'

import {useEffect,useRef,useState} from 'react'
import {CircleHelp,MapPin,ShieldCheck,Timer,X} from 'lucide-react'
import {Support} from './Support'
import {ktxConsent} from './data'
import {ktxMaxAttempts,type KtxMission} from './ktx-checkin'
import {gestureExample} from './ktx-gesture'

export function MissionTimer({seconds}:{seconds:number}){
 const pad=(n:number)=>String(n).padStart(2,'0')
 return <span className={'ktx-timer'+(seconds<=30?' ktx-soon':'')} role="timer">
  <Timer size={16} aria-hidden="true"/>제출까지 <strong>{pad(Math.floor(seconds/60))}:{pad(seconds%60)}</strong>
 </span>
}

export function MissionHelp({contact}:{contact:string}){
 const ref=useRef<HTMLDialogElement>(null)
 return <>
  <button className="ktx-help-open" type="button" aria-label="인증 도움말" aria-haspopup="dialog" onClick={()=>ref.current?.showModal()}>
   <CircleHelp size={21} aria-hidden="true"/>
  </button>
  <dialog ref={ref} className="ktx-info" aria-label="인증 도움말">
   <div><h2>인증 도움말</h2><button type="button" aria-label="도움말 닫기" onClick={()=>ref.current?.close()}><X size={22}/></button></div>
   <h3>몇 장 찍어야 하나요?</h3>
   <p>지정된 손동작과 배경을 한 장에 담으면 돼요. 미션은 최대 {ktxMaxAttempts}번까지 받을 수 있어요. 같은 미션에서 다시 찍어도 발급 횟수는 그대로예요.</p>
   <h3>카메라가 안 열려요</h3>
   <p>브라우저의 카메라 권한을 허용해 주세요. 카카오톡 등 앱 안에서 열었다면 Safari나 Chrome에서 다시 시도해 주세요. 사진첩에 있는 사진은 제출할 수 없어요.</p>
   <h3>촬영이나 손동작이 어려워요</h3>
   <p>사진을 따로 보내지 말고 운영진에게 문의해 주세요.</p>
   <Support contact={contact} mode="link"/>
  </dialog>
 </>
}

export function MissionConsent({checked,onChange}:{checked:boolean;onChange:(value:boolean)=>void}){
 const ref=useRef<HTMLDialogElement>(null)
 return <div className="ktx-consent">
  <label className="agree"><input type="checkbox" checked={checked} onChange={e=>onChange(e.target.checked)}/>
   <span>현장 사진 수집·이용 동의</span></label>
  <button className="ktx-read" type="button" aria-label="현장 사진 수집 및 이용 안내 보기" aria-haspopup="dialog" onClick={()=>ref.current?.showModal()}>보기</button>
  <dialog ref={ref} className="ktx-info" aria-label="현장 사진 수집 및 이용 안내">
   <div><h2>현장 사진 수집 및 이용 안내</h2><button type="button" aria-label="안내 닫기" onClick={()=>ref.current?.close()}><X size={22}/></button></div>
   <p>{ktxConsent}</p>
   <button type="button" className="btn main" onClick={()=>ref.current?.close()}>확인</button>
  </dialog>
 </div>
}

export function MissionExample({mission,seconds,indoor,select}:{mission:KtxMission;seconds:number;indoor:boolean;select:(inside:boolean)=>void}){
 const example=gestureExample(mission.gesture)
 const task=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  const el=task.current
  if(el&&el.getBoundingClientRect().top<0)(el.closest('.ktx-apply-screen')||el).scrollIntoView({block:'start'})
 },[])
 const [failed,setFailed]=useState<string[]>([])
 if(!example)return <p role="alert">손동작을 확인할 수 없어요. 새로고침 후 다시 확인해 주세요.</p>
 const place=indoor?'/checkin-stage.svg':'/checkin-building.png'
 function unavailable(src:string){setFailed(list=>list.includes(src)?list:[...list,src])}
 return <div className="ktx-task" ref={task}>
  <div className="ktx-mission-meta"><span>미션 발급 <b>{mission.attempts} / {ktxMaxAttempts}회</b></span><MissionTimer seconds={seconds}/></div>
  <h3 aria-live="polite"><em>{example.pose}</em>{example.instruction}</h3>
  <p>손동작과 배경을 한 장에 담아 주세요.</p>
  <div className="ktx-example">
   {!failed.includes(place)&&<img key={place} className="ktx-scenery" src={place} alt={indoor?'총회 무대 예시 그림':'70주년기념관 외관'} onError={()=>unavailable(place)}/>}
   {!failed.includes(example.src)&&<img className="ktx-gesture" src={example.src} alt={example.label} onError={()=>unavailable(example.src)}/>}
   <div role="group" aria-label="촬영 예시 선택">
    <button type="button" aria-pressed={!indoor} onClick={()=>select(false)}>실외 예시</button>
    <button type="button" aria-pressed={indoor} onClick={()=>select(true)}>실내 예시</button>
   </div>
  </div>
  <div className="ktx-tip" aria-live="polite"><MapPin size={17} aria-hidden="true"/>
   {indoor?<span><b>총회 현수막, 무대, 안내판</b> 중 하나를 담아 주세요.</span>:
    <span><b>70주년기념관 건물</b>이 잘 보이게 찍어 주세요.</span>}
  </div>
  <div className="ktx-tip"><ShieldCheck size={17} aria-hidden="true"/><span>얼굴·명찰·투표 내용은 나오지 않게 해 주세요.</span></div>
 </div>
}

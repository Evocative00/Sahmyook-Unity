import {CircleCheck} from 'lucide-react'
import {assemblyHours,assemblyStart,type assemblyPhase} from './assembly-time'
import {checkinClosesAt,checkinRange} from './ktx-checkin'
import './assembly-notice.css'

function AssemblyBus(){
 return <svg viewBox="0 0 410 111" className="road" aria-hidden="true">
  <g fill="#fff"><path opacity=".16" d="M358 24a9 9 0 0 1 10-9 14 14 0 0 1 27 2 8 8 0 0 1 9 7z"/><path opacity=".15" d="M13 51a11 11 0 0 1 13-10 17 17 0 0 1 33 2 10 10 0 0 1 12 8z"/></g>
  <path fill="#90d2ff" opacity=".38" d="M0 83Q41 61 88 84T187 77T308 76T410 45V111H0Z"/>
  <path fill="#2164da" d="M0 101Q48 82 98 91T212 88T309 84T410 65V111H0Z"/>
  <path d="M-20 105C70 103 64 55 136 69S215 109 270 80S307 61 338 65" stroke="#deefff" strokeLinecap="round" strokeWidth="2.6" strokeDasharray="5 7" fill="none"/>
  <g transform="translate(88 28) rotate(-3 36 28)">
   <rect x="1" y="7" width="73" height="40" rx="9" fill="#ffdd78"/>
   <path d="M1 18Q1 7 11 7H63Q74 7 74 18V32H1Z" fill="#fff"/>
   <path d="M6 15q0-3 3-3h10v15H6zm17-3h13v15H23zm17 0h10v15H40zm15 0h7q7 0 7 7v8H55z" fill="#174688"/>
   <path d="M58 12h4q7 0 7 7v4Z" fill="#488bed"/><rect x="69" y="34" width="6" height="5" rx="1.5" fill="white"/>
   <rect y="35" width="4" height="6" rx="1" fill="#fa6045"/><path d="M8 37h30" stroke="#fff7d6" strokeWidth="3" strokeLinecap="round"/>
   <g fill="#0b326f"><circle cx="16" cy="46" r="8"/><circle cx="59" cy="46" r="8"/></g>
   <g fill="#e9f4ff"><circle cx="16" cy="46" r="3.6"/><circle cx="59" cy="46" r="3.6"/></g>
  </g>
  <g fill="#fff"><path d="M264 28q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9M188 48q1 6 6 7-5 1-6 7-1-6-6-7 5-1 6-7"/></g>
  <circle cx="330" cy="68" r="9" fill="#1864e1" stroke="#fff" strokeWidth="3"/>
  <path d="M330 64V18" stroke="white" strokeWidth="3" strokeLinecap="round"/><path d="M331 18q11-6 19 0t19-1v21q-7 7-19 1t-19 0Z" fill="#ffe681"/>
 </svg>
}

type Props={photos:boolean;phase:NonNullable<ReturnType<typeof assemblyPhase>>;onHide:()=>void;onClose:()=>void}
export function AssemblyCard({photos,phase,onHide,onClose}:Props){
 const extended=phase==='extended'
 const finished=phase==='finished'
 const poster=extended||finished
 const startLabel=new Date(assemblyStart).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'numeric',hour12:true})
 return <>
  <div className={poster?'assembly-poster':'sky'}>
   {poster?<img src="/assembly-slogan-2026.png" width="1280" height="746" alt="2026 삼육대학교 학생총회 · 삼육으로 단결하여 세상을 이롭게"/>:<div className="kicker">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
     <path d="M3 6.3h18v4a2.35 2.35 0 0 0 0 4v3.6H3v-3.6a2.35 2.35 0 0 0 0-4Z"/><path d="M14 6.5v2m0 2.7v2m0 2.7v2"/>
    </svg>
    삼육동행 · 총회 안내
   </div>}
   <button className="assembly-dismiss" type="button" aria-label="총회 안내 닫기" onClick={onClose}>
    <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
     <path d="m6 6 12 12M6 18 18 6"/>
    </svg>
   </button>
   {!poster&&<>
   <h2 id="assembly-title">{phase==='started'
    ?<>지금 <em>학생총회</em>가<br/>열리고 있어요</>
    :<>오늘 <em>{startLabel},</em><br/>학생총회에서 만나요</>}</h2>
   <AssemblyBus/>
   </>}
  </div>
  {finished?<div className="assembly-thanks">
   <h2 id="assembly-title"><CircleCheck aria-hidden="true" size={23}/>학생총회가 끝났어요</h2>
   <p id="assembly-where">늦은 시간까지 함께해 주셔서 감사합니다.<br/>집까지 안전하게 돌아가세요.</p>
  </div>:<>
  {extended&&<h2 id="assembly-title">학생총회 진행 중</h2>}
  <div className="facts" id="assembly-where">
   {!extended&&<>
   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2"/>
   </svg>
   <span>12월 28일 (월) {assemblyHours}</span>
   </>}
   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/>
   </svg>
   <span>선교70주년기념관 대강당</span>
   {photos&&<>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true">
     <path d="M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="3.5"/>
    </svg>
    <span>현장 사진 인증 {extended?checkinClosesAt+'까지':checkinRange}</span>
   </>}
  </div>
  </>}
  <div className="actions">
   <button type="button" className="assembly-hide" onClick={onHide}>24시간 보지 않기</button>
   <button type="button" className="assembly-close" onClick={onClose}>닫기</button>
  </div>
 </>
}

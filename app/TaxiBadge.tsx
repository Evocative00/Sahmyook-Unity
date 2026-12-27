import {useRef} from 'react'
import {Maximize2,X} from 'lucide-react'
import type {MyTrip} from './data'
import {routeName,when} from './taxi-time'

const animals=[
 {alias:'고래',name:'파란고래',fill:'#62bcff',shadow:'#228bee',bg:'#e2f3ff'},
 {alias:'토끼',name:'분홍토끼',fill:'#ffb9d3',shadow:'#f886ad',bg:'#fff0f7'},
 {alias:'곰',name:'노란곰',fill:'#ffcf66',shadow:'#efad3c',bg:'#fff4d9'},
 {alias:'고양이',name:'보라고양이',fill:'#cbb2ff',shadow:'#9e80f2',bg:'#f2ecff'}
]

export function Portrait({alias}:{alias:string}){
 const a=animals.find(item=>item.alias===alias)||animals[0]
 const whale=a.alias==='고래',bear=a.alias==='곰'
 return <svg viewBox="0 0 96 96" role="presentation" aria-hidden="true" className="tx-portrait">
  <circle cx="48" cy="48" r="47" fill={a.bg}/>
  {whale?<g fill={a.fill}>
   <path d="M45 31Q39 19 34 21Q24 21 29 14T47 29Q48 12 58 13T59 21Q51 22 50 31Z"/>
   <path d="M70 63Q81 59 80 49Q70 47 72 36Q80 36 82 42Q85 37 91 38Q93 48 85 50Q85 69 67 76Z" fill={a.shadow}/>
   <ellipse cx="44" cy="56" rx="34" ry="29" fill={a.shadow}/>
   <ellipse cx="44" cy="54" rx="34" ry="28"/>
   <path d="M12 60Q46 71 76 60C70 89 19 91 12 60Z" fill="white"/>
   <path d="M51 62Q69 61 66 73Q60 79 51 62" fill={a.shadow}/>
  </g>:<>
   {[false,true].map(right=><g key={String(right)} transform={right?'translate(96) scale(-1 1)':undefined}>
    {a.alias==='토끼'?<g transform="rotate(-12 32 32)">
      <ellipse cx="32" cy="28" rx="11" ry="23" fill={a.fill}/><ellipse cx="32" cy="27" rx="6" ry="15" fill={a.shadow}/>
    </g>:bear?<><circle cx="23" cy="32" r="14" fill={a.fill}/><circle cx="23" cy="32" r="8" fill={a.shadow}/></>:<>
     <path d="M12 50L14 20Q15 14 21 17L43 32Z" fill={a.fill}/>
     <path d="M18 43L19 24L35 33Z" fill={a.shadow}/>
    </>}
   </g>)}
   <ellipse cx="48" cy="56" rx="36" ry="29" fill={a.shadow}/>
   <ellipse cx="48" cy="54" rx="36" ry="29" fill={a.fill}/>
   <ellipse cx="48" cy="64" rx="23" ry="13" fill="white" opacity=".93"/>
  </>}
  <g transform={whale?'translate(-7 -1)':undefined}>
   {[32,64].map(x=><g key={x}><ellipse cx={x} cy="51" rx="3.8" ry="4.7" fill="#192943"/>
    <circle cx={x-1} cy="49" r="1.3" fill="white"/><ellipse cx={x+(x>48?4:-4)} cy="60" rx="5" ry="3" fill="#ff8190" opacity=".76"/></g>)}
   {whale?<path d="M43 55Q48 62 53 55" stroke="#192943" strokeWidth="2.8" strokeLinecap="round" fill="none"/>:<>
    <ellipse cx="48" cy="58" rx="4" ry="3" fill="#192943"/>
    <path d="M41 62Q44 67 48 61Q52 67 55 62" stroke="#192943" strokeWidth="2.3" strokeLinecap="round" fill="none"/>
   </>}
  </g>
 </svg>
}

export function TaxiBadge({trip:t}:{trip:MyTrip}){
 const ref=useRef<HTMLDialogElement>(null)
 const index=Array.from(t.sign).reduce((n,c)=>n+c.charCodeAt(0),t.team)
 const {alias,name}=animals[index%animals.length]
 return <>
  <div className="tx-pass">
   <div className="tx-mark">
    <Portrait alias={alias}/>
    <div><h2>{name} {t.team}조</h2><p>조 표식 <b>{t.sign}</b></p></div>
   </div>
   <div className="tx-route">{routeName(t)}<span>{when(t.departure)} 출발</span></div>
   <div className="tx-meeting"><span>모일 곳</span><strong>{t.meeting}</strong></div>
   <button className="btn" type="button" aria-haspopup="dialog" onClick={()=>ref.current?.showModal()}>
    <Maximize2 aria-hidden="true"/>일행 찾기 크게 보기
   </button>
  </div>
  <dialog ref={ref} className="tx-sign" aria-label="일행 찾기">
   <div>
    <button type="button" aria-label="일행 찾기 닫기" onClick={()=>ref.current?.close()}><X/></button>
    <Portrait alias={alias}/>
    <h2>{name}</h2>
    <strong>{t.team}조</strong>
    <b>{t.sign}</b>
    <p>캐릭터와 조 번호, 조 표식을<br/>서로 맞춰 보세요.</p>
   </div>
  </dialog>
 </>
}

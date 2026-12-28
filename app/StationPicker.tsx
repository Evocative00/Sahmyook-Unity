import {useMemo,useRef,useState} from 'react'
import {ArrowRight,ChevronRight,Search,TrainFront} from 'lucide-react'
import type {Station} from './taxi-stations'
import {searchStations} from './taxi-station-choices'
import {directionOf} from './taxi-areas'
import './station-picker.css'

type Props={
 choices:Station[];value:string;inbound:boolean;onPick:(name:string)=>void
 initialQuery:string;initialArea:string;other?:string;busy:boolean
}

export function StationPicker({choices,value,inbound,onPick,initialQuery,initialArea,other,busy}:Props){
 const [query,search]=useState(initialQuery)
 const [area,setArea]=useState(initialArea)
 const [line,setLine]=useState('')
 const [limit,setLimit]=useState(25)
 const list=useRef<HTMLDivElement>(null)
 const label=inbound?'출발역':'도착역'
 const current=choices.find(s=>s.name===value)
 const lines=useMemo(()=>[...new Set(choices.flatMap(s=>s.lines))].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true})),[choices])
 const results=useMemo(()=>searchStations(choices,query,line).filter(s=>!area||area===s.region||directionOf(s.region)===area),[choices,query,line,area])
 const filtered=!!(query.trim()||line||area)
 function reset(){
  setLimit(25)
  if(list.current)list.current.scrollTop=0
 }
 function clear(){search('');setLine('');setArea('');reset()}
 function select(name:string){
  onPick(name)
  requestAnimationFrame(()=>{
   const el=document.getElementById(name?'station-change':'station-query')
   el?.focus({preventScroll:true})
   el?.scrollIntoView({block:'nearest'})
  })
 }
 if(value)return <div className="tx-stations">
  <b>{label}</b>
  <button className="station-selected" type="button" id="station-change" onClick={()=>{clear();select('')}} disabled={busy} aria-label={label+' 변경'}>
   <TrainFront size={21} aria-hidden="true"/>
   <span><b>{value===other?'기타 지역':value}</b>{current&&<small>{[current.district,...current.lines].filter(Boolean).join(' · ')}</small>}</span>
   변경
  </button>
 </div>
 return <div className="tx-stations">
  <div className="station-heading"><b>{label} 선택</b>
   <span>{choices.length>100?'수도권 전철 ':''}{choices.length}개 역</span>
  </div>
  <div className="station-fields">
   <label className="trip-search"><Search size={18} aria-hidden="true"/>
    <input type="search" id="station-query" value={query} placeholder="역 이름, 초성, 지역" maxLength={40} autoComplete="off"
     aria-label="역 이름, 초성 또는 지역 검색" onChange={e=>{search(e.target.value);reset()}}
     onKeyDown={e=>{
      if(e.key==='Enter'&&!e.nativeEvent.isComposing){
       e.preventDefault()
       if(results.length===1)select(results[0].name)
       else list.current?.querySelector('button')?.focus()
      }
     }}/>
   </label>
   <select aria-label="노선 선택" value={line} onChange={e=>{setLine(e.target.value);reset()}}>
    <option value="">전체 노선</option>
    {lines.map(l=><option key={l}>{l}</option>)}
   </select>
  </div>
  {filtered?<div className="station-heading"><span role="status">{area&&area+' · '}검색 결과 {results.length}개</span>
   <button type="button" className="link" onClick={clear}>초기화</button></div>
   :<div className="station-heading"><span>{choices.length>100?'학교 주변 역':'모집 중인 역'}</span></div>}
  {!filtered&&<div className="station-quick">
   {results.slice(0,6).map(s=><button key={s.name} type="button" aria-label={s.name+' 선택'} onClick={()=>select(s.name)}>{s.name}</button>)}
  </div>}
  {results.length>(filtered?0:6)&&<>
   {!filtered&&<div className="station-heading"><span>다른 역 찾기</span></div>}
   <div className="station-list" ref={list}>
    {results.slice(filtered?0:6,limit).map(s=><button key={s.name} type="button" aria-label={s.name+' 선택'} onClick={()=>select(s.name)}>
     <span><b>{s.name}</b><small>{s.district}</small></span>
     <span className="station-lines">{s.lines.join(' · ')}</span><ChevronRight size={16} aria-hidden="true"/>
    </button>)}
    {results.length>limit&&<button type="button" className="link" onClick={()=>setLimit(limit+40)}>역 더 보기 <ArrowRight size={15} aria-hidden="true"/></button>}
   </div>
  </>}
  {!results.length&&<p className="small" role="status">{filtered?'조건에 맞는 역이 없어요. 노선이나 검색어를 바꿔 보세요.':'지금 모집할 수 있는 역이 없어요.'}</p>}
  {other&&<button type="button" className="link" onClick={()=>select(other)}>기타 지역 직접 입력 (테스트)</button>}
 </div>
}

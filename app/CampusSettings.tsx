'use client'
import {useState} from 'react'
import {campusNames} from './campus-names'

export function CampusSettings(){
 const [version,setVersion]=useState<string>()
 const [text,edit]=useState('')
 const [message,show]=useState('')
 const [busy,setBusy]=useState(false)
 async function sync(save=false){
  if(busy)return
  const names=campusNames(text.split(/\r?\n/).map(v=>v.trim()).filter(Boolean))
  if(save){
   if(!names)return show('기본 목록에 없는 삼육대 교내 지점명만 입력하세요. 주소, 상가, 정류장, 긴 숫자 및 특수 문자는 사용할 수 없어요.')
   if(!confirm('확인한 추가 지점 '+names.length+'개를 저장할까요? 새로 판독하는 영수증부터 적용됩니다.'))return
  }
  setBusy(true)
  try{
   const res=await fetch('/api?campus=1',{cache:'no-store',redirect:'error',headers:{'x-ride-console':'1','x-ride':'1','Content-Type':'application/json'},
    ...(save?{method:'POST',body:JSON.stringify({action:'campusNames',names,version})}:{})})
   const body=await res.json() as {names?:string[];version?:string;error?:string}
   if(!res.ok||!Array.isArray(body.names))return show(body.error||'지점 목록을 확인하지 못했습니다.')
   setVersion(body.version)
   edit(body.names.join('\n'))
   show(save?'추가 지점을 저장했습니다.':body.names.length+'개 등록됨')
  }catch{show('목록을 다시 불러와 저장 상태를 확인하세요.')}
  finally{setBusy(false)}
 }
 return <details className="box op-publish" onToggle={e=>{if(e.currentTarget.open&&version===undefined)void sync()}}>
  <summary>카카오 T 학교 지점 관리</summary>
  <div className="stack">
   <p>학교명, 화랑로 815, 정문·후문과 주요 교내 건물은 기본으로 인식합니다. 실제 승하차 장소를 확인했지만 학교 인근으로 분류되는 표기만 추가하세요.</p>
   <label className="field"><span>추가 지점명 · 한 줄에 하나씩 최대 20개</span>
    <textarea rows={4} maxLength={1220} value={text} disabled={busy||version===undefined} onChange={e=>{edit(e.target.value);show('')}} placeholder="삼육대학교 또는 Sahmyook University로 시작하는 교내 지점명"/>
   </label>
   <p className="small">영수증의 지점명 전체가 일치해야 합니다. 공백과 영문 대소문자는 구분하지 않습니다. 신청 학생에게 제공하는 목록이므로 개인정보를 입력하지 마세요. 줄을 지운 뒤 저장하면 해당 표기가 해제됩니다. 최종 승인은 운영자가 합니다.</p>
   {message&&<span role="status">{message}</span>}
   <div className="pair">
    <button className="btn soft" type="button" disabled={busy} onClick={()=>void sync()}>다시 불러오기</button>
    <button className="btn main" type="button" disabled={busy||version===undefined} onClick={()=>void sync(true)}>추가 지점 저장</button>
   </div>
  </div>
 </details>
}

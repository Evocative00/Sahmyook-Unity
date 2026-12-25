'use client'
import {useState} from 'react'
import {NoticeDialog} from './NoticeBar'

export function UrgentField({value}:{value:string}){
 const [message,setMessage]=useState(value)
 const [preview,view]=useState(false)
 return <div className="urgent-editor">
  <div className="row"><label htmlFor="urgent-text">긴급 공지 팝업 (선택)</label><span className="small">{message.length} / 240</span></div>
  <textarea id="urgent-text" name="urgent" value={message} rows={3} maxLength={240} placeholder="예시 · 택시 동행 모집 시간이 변경됐습니다. 참여할 회차를 확인하세요." onChange={e=>setMessage(e.target.value)}/>
  <p className="small">설정을 저장하면 모든 참여자 화면에 표시됩니다. 공지 내용을 바꾸면 다시 표시되고, 비워서 저장하면 내려갑니다. 개인정보나 비공개 집결 표식은 적지 마세요.</p>
  <div className="row"><button className="link" type="button" disabled={!message.trim()} onClick={()=>view(true)}>미리보기</button>
  <button className="link danger" type="button" disabled={!message} onClick={()=>setMessage('')}>내용 비우기</button></div>
  {preview&&<NoticeDialog preview notice={{id:'',level:'urgent',body:message.trim()}} onClose={()=>view(false)}/>}
 </div>
}

'use client'

import {useRef,useState} from 'react'
import {ChevronRight,Copy,ExternalLink,Headphones,MessageCircle,ShieldCheck,X} from 'lucide-react'
import {supportContact} from './support-contact'
import './support.css'

// Do not navigate away from an unfinished signup or collect a screenshot.
// An external link only ever receives the operator's public destination.
export function Support({contact,mode='panel',unread=false}:{contact:string;unread?:boolean;mode?:'menu'|'panel'|'link'|'button'|'tile'}){
 const ref=useRef<HTMLDialogElement>(null)
 const [copy,setCopy]=useState<'done'|'manual'|null>(null)
 const {kind,value,href}=supportContact(contact)
 const chat=kind==='chat',ready=!!href||kind==='text'
 const title=ready?'운영진 문의':'도움말'
 async function copyLink(){
  if(!chat||!href)return
  try{await navigator.clipboard.writeText(href);setCopy('done')}
  catch{setCopy('manual')}
 }
 return <>
  <button type="button" className={mode==='menu'?'menu-row help-menu':mode==='button'?'btn main':mode==='tile'?'act-tile':'help-'+mode}
   aria-haspopup="dialog" onClick={()=>{setCopy(null);ref.current?.showModal()}}>
   {mode==='tile'?<><b>{ready?'운영진 문의하기':'도움말 보기'}</b><span>궁금한 점을 확인해 주세요</span></>:<><Headphones size={mode==='link'?17:22} aria-hidden="true"/>
   {mode==='link'?title:mode==='button'?ready?'운영진 문의하기':'도움말 보기':<><span className="help-name"><strong>{title}</strong>
    <span>{chat?'카카오톡 1:1 채팅으로 문의해 주세요':'가입·인증과 교통비 관련 도움을 받아요'}</span>
   </span><ChevronRight size={19} aria-hidden="true"/></>}</>}
  </button>
  <dialog className="help-dialog" aria-label={title} ref={ref}>
   <div className="help-head">
    <h2>{title}</h2>
    <button type="button" aria-label="문의창 닫기" onClick={()=>ref.current?.close()}><X size={22}/></button>
   </div>
   <p>어느 화면에서 막혔는지, 오류 문구와 발생 시각, 기기 종류만 알려 주세요.</p>
   <div className="help-privacy"><ShieldCheck size={19} aria-hidden="true"/>학번, 학적 화면, 인증번호, 비밀번호, 계좌번호와 개인 조회키는 보내지 마세요.</div>
   {href?<a href={href} target={chat?'_blank':undefined} referrerPolicy="no-referrer" rel="noopener noreferrer"
     className={'btn '+(chat?'help-chat':'main')}>
     {chat?<><MessageCircle size={20} fill="currentColor" aria-hidden="true"/>카카오톡 1:1 문의하기<ExternalLink size={16} aria-hidden="true"/></>:kind==='email'?'이메일 보내기':'전화 걸기'}
    </a>:<p className="help-address">{kind==='text'?value:unread?'운영진 문의처를 아직 불러오지 못했어요. 아래 도움말을 먼저 확인해 주세요.':'운영진 문의처를 준비하고 있어요. 아래 도움말을 먼저 확인해 주세요.'}</p>}
   {chat?<div className="help-copy">
    <button type="button" className="link" onClick={copyLink}><Copy size={16} aria-hidden="true"/>문의 링크 복사</button>
    <span role="status">{copy==='done'?'링크를 복사했어요.':copy==='manual'?'주소를 길게 눌러 복사해 주세요.':''}</span>
    {copy==='manual'&&<input readOnly aria-label="카카오톡 문의 주소" value={value} onFocus={e=>e.currentTarget.select()}/>}
   </div>:href&&<p className="help-address">{value}</p>}
   <div className="help-answers">
    <details><summary>학교 인증번호를 받지 못했어요</summary><p>학교 이메일 주소와 정크 메일함을 확인해 주세요. 여러 번 요청했다면 가장 최근에 받은 번호를 입력해 주세요.</p></details>
    <details><summary>수윙스 화면이 인식되지 않아요</summary><p>학적기본에서 학번부터 학적상태까지 왼쪽 표 7줄을 담아 주세요. 표를 못 찾으면 직접 범위를 지정해 검토를 요청할 수 있어요. 인증 오류 신고는 검토 요청과 별개예요.</p></details>
    <details><summary>송금이나 수령에 문제가 있어요</summary><p>추가로 송금하지 마세요. 마이페이지에서 해당 연결의 ‘송금·수령 문제 신고’를 누르고, 문의할 때는 신고 번호만 알려 주세요.</p></details>
   </div>
  </dialog>
 </>
}

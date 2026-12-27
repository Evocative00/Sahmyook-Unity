'use client'
import {useLayoutEffect,useRef,useState,type FormEvent} from 'react'
import {X} from 'lucide-react'
import {OutlookLink} from './AccountCode'
import {numericAddressCheck} from './auth/school-address'

type Props={
 address:string
 action:string
 onCancel:()=>void
 onEdit:()=>void
 onConfirm:()=>void
}

export function NumericEmailDialog({address,action,onCancel,onEdit,onConfirm}:Props){
 const ref=useRef<HTMLDialogElement>(null)
 const [entry,setEntry]=useState('')
 const result=numericAddressCheck(address,entry)
 useLayoutEffect(()=>{
  const dialog=ref.current!
  dialog.showModal()
  return()=>dialog.close()
 },[])
 function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(result==='match')onConfirm()
 }
 return <dialog className="numeric-email-dialog" ref={ref} aria-labelledby="numeric-title" aria-describedby="numeric-guide"
  onCancel={e=>{e.preventDefault();onCancel()}}>
  <div className="row">
   <h2 id="numeric-title">학교 이메일 확인</h2>
   <button type="button" aria-label="확인 창 닫기" onClick={onCancel}><X size={21} aria-hidden="true"/></button>
  </div>
  <p id="numeric-guide">아이디가 숫자 10자리예요. 학번과 학교 메일 아이디는 다를 수 있어요. <OutlookLink/> 프로필에서 내 메일 주소를 확인해 주세요.</p>
  <form method="dialog" className="stack" onSubmit={submit}>
   <label className="field">
    학교 이메일 전체 주소
    <input name="confirmSchoolEmail" value={entry} onChange={e=>setEntry(e.target.value)}
     inputMode="email" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
     placeholder="아이디@syuin.ac.kr" maxLength={254} required aria-describedby="numeric-result"
     aria-invalid={result==='different'}/>
   </label>
   <p id="numeric-result" className="small" data-check={result} role="status">
    {result==='match'?'처음 입력한 주소와 일치해요.':result==='different'?'처음 입력한 주소와 달라요. 주소 수정을 눌러 확인해 주세요.':'@syuin.ac.kr까지 포함해 입력하거나 붙여 넣어 주세요.'}
   </p>
   <button type="submit" className="btn main" disabled={result!=='match'}>{action}</button>
   <button type="button" className="btn soft" onClick={onEdit}>주소 수정</button>
  </form>
 </dialog>
}

'use client'

import {useState} from 'react'
import {validDisputeText} from './data'

type Props={
  label:string
  action:string
  context:string
  description:string
  onConfirm:(note:string)=>void
}

export function OperatorNote({label,action,context,description,onConfirm}:Props){
  const [error,setError]=useState(false)
  return <form className="ops-note" onSubmit={e=>{
    e.preventDefault()
    const note=String(new FormData(e.currentTarget).get('note')||'').normalize('NFKC').trim()
    if(!validDisputeText(note)){setError(true);return}
    if(window.confirm([context,description,label+' · '+note,'이대로 진행할까요?'].join('\n')))onConfirm(note)
  }}>
    <p>{description}</p>
    <label className="field">{label} · 운영자 전용
      <input name="note" required minLength={2} maxLength={160} autoComplete="off" aria-invalid={error}
        onChange={()=>setError(false)} placeholder="개인정보를 제외한 사유 (2~160자)"/>
    </label>
    {error&&<p className="error" role="alert">이름, 연락처, 계좌번호, 링크 없이 2~160자로 입력하세요.</p>}
    <button className="btn soft" type="submit">{action}</button>
  </form>
}

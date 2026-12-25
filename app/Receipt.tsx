'use client'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {Copy,KeyRound} from 'lucide-react'
import type {Dashboard} from './data'
import './receipt.css'
const storageKey='samyook.receipt.v1'
const valid=/^[0-9a-f]{40}$/
export function storedKey(){
 try{const k=localStorage.getItem(storageKey)||'';return valid.test(k)?k:''}catch{return ''}
}
function saveKey(key:string){
 if(!valid.test(key))throw Error('조회키를 확인해 주세요.')
 try{localStorage.setItem(storageKey,key);if(storedKey()!==key)throw Error()}
 catch{throw Error('브라우저 저장소에 접근할 수 없어요. 일반 브라우저에서 열어 주세요.')}
}
export function readKey(issue=false,retired=false){
 const key=retired?'':storedKey()
 if(key||!issue)return key
 const value=Array.from(crypto.getRandomValues(new Uint8Array(20)),n=>n.toString(16).padStart(2,'0')).join('')
 saveKey(value)
 return value
}
export function receiptHeaders(key:string):Record<string,string>{
 return key?{'x-ride-receipt':key}:{}
}
function SavedKey(){
 const [key]=useState(storedKey)
 const [show,reveal]=useState(false),[status,setStatus]=useState('')
 if(!key)return null
 const pretty=key.match(/.{5}/g)!.join('-').toUpperCase()
 async function copy(){
  try{await navigator.clipboard.writeText(pretty);setStatus('개인 조회키를 복사했어요.')}
  catch{setStatus('자동 복사가 지원되지 않아요. 보기 버튼을 눌러 직접 선택해 복사해 주세요.')}
 }
 function forget(){
  if(!confirm('조회키를 보관했나요? 이 기기에서만 키를 지웁니다. 별도 사본이 없으면 내역에 다시 접근할 수 없습니다.'))return
  try{localStorage.removeItem(storageKey);location.reload()}
  catch{setStatus('조회키를 지울 수 없어요. 브라우저 저장소 설정을 확인해 주세요.')}
 }
 return <section className="box personal-key">
  <h2><KeyRound size={21} aria-hidden="true"/> 개인 조회키 보관하기</h2>
  <p>다른 브라우저나 기기에서 비회원 후원 내역을 다시 확인할 때 필요해요.</p>
  <div className="key-line">
   <code className="secret" aria-label={show?undefined:'가려진 개인 조회키'}>{show?pretty:'•'.repeat(12)}</code>
   <button type="button" className="btn soft" aria-label={show?'개인 조회키 숨기기':'개인 조회키 보기'} onClick={()=>reveal(!show)}>{show?'숨기기':'보기'}</button>
   <button type="button" className="btn soft" aria-label="개인 조회키 복사하기" onClick={copy}><Copy aria-hidden="true"/>복사하기</button>
  </div>
  <p role="status">{status}</p>
  <p className="small">조회키를 아는 사람은 내 내역과 송금 정보를 볼 수 있어요. 운영진을 포함해 누구에게도 알려 주지 마세요.</p>
  <button type="button" className="link danger" onClick={forget}>이 기기에서 내역 숨기기</button>
 </section>
}
export function Receipt({hasData}:{hasData:boolean}){
 const [show,reveal]=useState(false),[err,setErr]=useState(''),[busy,setBusy]=useState(false)
 const input=useRef<HTMLInputElement>(null),pending=useRef<AbortController|null>(null)
 useEffect(()=>()=>pending.current?.abort(),[])
 function problem(message:string){setErr(message);input.current?.focus()}
 async function restore(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(pending.current||!input.current)return
  setErr('')
  const value=input.current.value.replace(/[-\s]/g,'').toLowerCase()
  if(!value)return problem('개인 조회키를 입력해 주세요.')
  if(!valid.test(value))return problem('개인 조회키 40자리를 확인해 주세요. 신청 번호로는 조회할 수 없어요.')
  const request=new AbortController()
  pending.current=request;setBusy(true)
  const failed='조회하지 못했어요. 잠시 후 다시 시도해 주세요.'
  try{
   const response=await fetch('/api',{cache:'no-store',headers:receiptHeaders(value),signal:request.signal}).catch(()=>null)
   if(request.signal.aborted)return
   if(!response)return problem('인터넷 연결을 확인하고 다시 시도해 주세요.')
   if(!response.ok)return problem(failed)
   const data:Dashboard=await response.json()
   if(request.signal.aborted)return
   if(data.mail.legacyKey)return problem('회원 계정에 연결된 내역이에요. 로그인해서 확인해 주세요.')
   if(!data.inbox.length&&!data.mine.length&&!data.giving.length&&!data.disputes?.length&&!data.taxi.current&&!data.taxi.settlement&&!data.mail.verified)return problem('일치하는 내역이 없어요. 입력한 조회키를 다시 확인해 주세요.')
   if(hasData&&storedKey()!==value&&!confirm('이 브라우저의 기존 조회키를 교체합니다. 현재 조회키를 따로 보관하셨나요?'))return
   try{saveKey(value)}catch(ex){return problem((ex as Error).message)}
   location.reload()
  }catch{if(!request.signal.aborted)problem(failed)}
  finally{pending.current=null;setBusy(false)}
 }
 const form=<form onSubmit={restore} className="stack" noValidate>
  <div className="field">
   <label htmlFor="receipt-key">개인 조회키</label>
   <input ref={input} id="receipt-key" name="receipt" type={show?'text':'password'} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} required readOnly={busy} maxLength={60} placeholder="개인 조회키 40자리" aria-invalid={!!err} aria-describedby={err?'receipt-error':undefined} onChange={()=>setErr('')}/>
   {err&&<p role="alert" id="receipt-error" className="error">{err}</p>}
  </div>
  <button type="button" className="link" aria-controls="receipt-key" aria-pressed={show} onClick={()=>reveal(!show)}>{show?'입력한 조회키 숨기기':'입력한 조회키 보기'}</button>
  <button type="submit" className={'btn '+(hasData?'soft':'main')} disabled={busy} aria-busy={busy}>{busy?'확인 중…':'후원 내역 확인하기'}</button>
 </form>
 if(hasData)return <>
  <SavedKey/>
  <section className="box personal-key"><details><summary>다른 개인 조회키로 내역 찾기</summary>{form}</details></section>
 </>
 return <section className="box personal-key">
  <h2><KeyRound size={21} aria-hidden="true"/> 비회원 후원 내역 찾기</h2>
  <p>후원할 때 보관한 조회키를 입력해 주세요. 다른 사람에게는 알려 주지 마세요.</p>
  {form}
  <details className="receipt-help"><summary>조회키가 없거나 기억나지 않아요</summary>
   <p>후원할 때 사용한 기기와 브라우저에서 로그아웃한 상태로 비회원 내역을 열어 보세요. 내역이 남아 있다면 개인 조회키를 다시 보거나 복사할 수 있어요.</p>
   <p>회원으로 후원했다면 후원할 때 사용한 계정으로 로그인해 주세요.</p>
  </details>
 </section>
}

'use client'
import {useEffect,useRef,useState, type FormEvent} from 'react'
import {Check,Copy,KeyRound} from 'lucide-react'
import {BusyButton} from './Busy'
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
const notFound='조회키를 확인할 수 없어요. 입력한 내용을 다시 확인해 주세요.'
const manualCopy='자동 복사가 지원되지 않아요. 조회키를 직접 선택해 복사해 주세요.'
/** Shown only next to this browser's own records, where the key was already available. */
export function ReceiptKey(){
 const [key]=useState(storedKey)
 const [show,reveal]=useState(false),[copied,setCopied]=useState<'done'|'failed'>()
 const timer=useRef<ReturnType<typeof setTimeout>>(undefined)
 useEffect(()=>()=>clearTimeout(timer.current),[])
 if(!key)return null
 const pretty=key.match(/.{5}/g)!.join('-').toUpperCase()
 async function copy(){
  clearTimeout(timer.current)
  try{
   await navigator.clipboard.writeText(pretty);setCopied('done')
   timer.current=setTimeout(()=>setCopied(undefined),4000)
  }catch{reveal(true);setCopied('failed')}
 }
 return <section className="box personal-key" id="guest-key" tabIndex={-1}>
  <h2><KeyRound size={21} aria-hidden="true"/> 개인 조회키를 안전하게 보관해 주세요</h2>
  <p>다른 브라우저나 기기에서 비회원 후원 내역을 다시 확인할 때 필요해요.</p>
  <div className="key-line">
   <code className={'secret '+(show?'':'is-hidden')} aria-label={show?undefined:'가려진 개인 조회키'}>{show?pretty:'•'.repeat(16)}</code>
   <button type="button" className="btn soft" aria-label={show?'개인 조회키 숨기기':'개인 조회키 보기'} onClick={()=>reveal(!show)}>{show?'숨기기':'보기'}</button>
   <button type="button" className="btn soft" aria-label="개인 조회키 복사하기" onClick={copy}><Copy aria-hidden="true"/>복사하기</button>
  </div>
  <p role="status" className={copied==='failed'?'error':'success'}>{copied==='done'?<><Check aria-hidden="true"/>개인 조회키를 복사했어요.</>:copied==='failed'?manualCopy:null}</p>
  <p className="key-warn">개인 조회키를 다른 사람에게 공유하지 마세요.</p>
  <p className="small">키를 아는 사람은 내 내역과 송금 정보를 볼 수 있어요. 운영진에게도 알려 주지 마세요.</p>
  <a className="rs-help" href="#guide/guest">조회키 사용 방법 보기</a>
  <button className="link danger" onClick={()=>{if(confirm('조회키를 보관했나요? 이 기기에서만 키를 지웁니다. 별도 사본이 없으면 내역에 다시 접근할 수 없습니다.')){localStorage.removeItem(storageKey);location.reload()}}}>이 기기에서 내역 숨기기</button>
 </section>
}
export function ReceiptRestore({hasData,first=false}:{hasData:boolean;first?:boolean}){
 const [err,setErr]=useState(''),[wait,setWait]=useState(false),[show,reveal]=useState(false)
 const pending=useRef(false),input=useRef<HTMLInputElement>(null)
 const problem=(text:string)=>{setErr(text);input.current?.focus()}
 async function restore(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(pending.current)return
  setErr('')
  // The key is shown with dashes and capitals. Both are only formatting.
  const value=input.current!.value.replace(/[-\s]/g,'').toLowerCase()
  if(!value)return problem('개인 조회키를 입력해 주세요.')
  if(!valid.test(value))return problem(notFound+' 조회키는 40자리이며 신청 번호로는 조회할 수 없어요.')
  pending.current=true;setWait(true)
  let leaving=false
  try{
   const response=await fetch('/api',{cache:'no-store',headers:receiptHeaders(value)}).catch(()=>{throw Error('인터넷 연결이 원활하지 않아 조회하지 못했어요. 연결을 확인하고 다시 시도해 주세요.')})
   if(!response.ok)throw Error('조회하지 못했어요. 잠시 후 다시 확인해 주세요.')
   const data=await response.json().catch(()=>{throw Error('조회하지 못했어요. 잠시 후 다시 확인해 주세요.')}) as {inbox:unknown[],mine:unknown[],giving:unknown[],taxi:{current?:unknown;settlement?:unknown},mail:{verified:boolean;legacyKey?:boolean}}
   if(data.mail.legacyKey)return problem('회원 계정에 연결된 내역이에요. 로그인 후 확인해 주세요.')
   if(!data.inbox.length&&!data.mine.length&&!data.giving.length&&!data.taxi.current&&!data.taxi.settlement&&!data.mail.verified)return problem(notFound)
   if(hasData&&storedKey()!==value&&!confirm('이 브라우저의 기존 조회키를 교체합니다. 현재 조회키를 따로 보관하셨나요?'))return
   saveKey(value);leaving=true;location.reload()
  }catch(ex){problem((ex as Error).message)}
  finally{if(!leaving){pending.current=false;setWait(false)}}
 }
 const form=<form onSubmit={restore} className="stack" noValidate>
  <p>{first?'후원 참여 시 발급받은 개인 조회키를 입력해 주세요.':'비회원으로 참여할 때 보관한 조회키를 입력해 주세요.'} 회원 내역은 로그인해서 확인해 주세요.</p>
  <div className="field"><label htmlFor="receipt-key">개인 조회키</label>
   <input ref={input} id="receipt-key" type={show?'text':'password'} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} name="receipt" maxLength={60} placeholder="개인 조회키 40자리" aria-invalid={!!err} aria-describedby={err?'receipt-error':undefined} onChange={()=>setErr('')}/>
   {err&&<p role="alert" id="receipt-error" className="error">{err}</p>}
  </div>
  <button type="button" className="link" aria-pressed={show} onClick={()=>reveal(!show)}>{show?'입력한 조회키 숨기기':'입력한 조회키 보기'}</button>
  <BusyButton busy={wait} text="확인 중…" className={'btn '+(first?'main':'soft')} disabled={wait}>후원 내역 확인하기</BusyButton>
 </form>
 if(first)return <section className="box personal-key">
  <h2><KeyRound size={21} aria-hidden="true"/> 비회원 후원 내역 찾기</h2>
  <p>이 브라우저에서 확인할 수 있는 비회원 후원 내역이 없어요. 개인 조회키가 있다면 기존 내역을 다시 확인할 수 있어요.</p>
  {form}
  <a className="rs-help" href="#guide/guest">조회키 사용 방법 보기</a>
 </section>
 return <section className="box personal-key"><details><summary>다른 개인 조회키로 내역 찾기</summary>{form}</details></section>
}

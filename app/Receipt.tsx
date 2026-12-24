'use client'
import {useState, type FormEvent} from 'react'
import {Copy,KeyRound} from 'lucide-react'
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
export function Receipt({hasData}:{hasData:boolean}){
 const [key]=useState(storedKey)
 const [show,reveal]=useState(false),[err,setErr]=useState(''),[copied,setCopied]=useState(false)
 async function restore(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setErr('')
  const value=String(new FormData(e.currentTarget).get('receipt')).replace(/[-\s]/g,'').toLowerCase()
  if(!valid.test(value))return setErr('개인 조회키 40자리를 입력해 주세요. 신청 번호로는 조회할 수 없어요.')
  try{
   const response=await fetch('/api',{cache:'no-store',headers:receiptHeaders(value)})
   if(!response.ok)throw Error('조회하지 못했어요. 잠시 후 다시 확인해 주세요.')
   const data=await response.json() as {inbox:unknown[],mine:unknown[],giving:unknown[],taxi:{current?:unknown;settlement?:unknown},mail:{verified:boolean;legacyKey?:boolean}}
   if(data.mail.legacyKey)return setErr('회원 계정에 연결된 내역이에요. 로그인 후 확인해 주세요.')
   if(!data.inbox.length&&!data.mine.length&&!data.giving.length&&!data.taxi.current&&!data.taxi.settlement&&!data.mail.verified)return setErr('일치하는 내역을 찾지 못했어요. 조회키를 다시 확인해 주세요.')
   if(hasData&&key!==value&&!confirm('이 브라우저의 기존 조회키를 교체합니다. 현재 조회키를 따로 보관하셨나요?'))return
   saveKey(value);location.reload()
  }catch(ex){setErr((ex as Error).message)}
 }
 const pretty=key.match(/.{5}/g)?.join('-').toUpperCase()
 return <section className="box personal-key">
  <h2><KeyRound size={21}/> 비회원 내역 보관과 복원</h2>
  {key&&hasData&&<>
   <p>다른 기기에서도 보려면 개인 조회키를 따로 보관해 주세요. 키를 아는 사람은 내 내역과 송금 정보를 볼 수 있어요. 운영진에게도 알려 주지 마세요.</p>
   <div className="row"><button className="link" onClick={()=>reveal(!show)}>{show?'조회키 숨기기':'개인 조회키 보기'}</button>
   <button className="link" onClick={async()=>{try{await navigator.clipboard.writeText(pretty!);setCopied(true)}catch{reveal(true)}}}><Copy size={16}/> {copied?'복사됨':'키 복사'}</button></div>
   {show&&<code className="secret">{pretty}</code>}
   <button className="link danger" onClick={()=>{if(confirm('조회키를 보관했나요? 이 기기에서만 키를 지웁니다. 별도 사본이 없으면 내역에 다시 접근할 수 없습니다.')){localStorage.removeItem(storageKey);location.reload()}}}>이 기기에서 내역 숨기기</button>
  </>}
  <details open={!hasData}><summary>보관한 조회키로 내역 불러오기</summary>
   <form onSubmit={restore} className="stack">
    <p>비회원으로 참여할 때 보관한 조회키를 입력해 주세요. 회원 내역은 로그인해서 확인해 주세요.</p>
    <input type="password" autoComplete="off" name="receipt" aria-label="개인 조회키" required maxLength={60} placeholder="개인 조회키 40자리"/>
    {err&&<p role="alert" className="error">{err}</p>}
    <button className="btn soft">내역 복원</button>
   </form>
  </details>
 </section>
}

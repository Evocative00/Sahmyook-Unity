'use client'
import {useEffect,useState,type FormEvent} from 'react'
import {MailCheck,Mail,ShieldCheck,KeyRound} from 'lucide-react'
import {Agree,Field,Note,type Run} from './Ride'
import type {Dashboard} from './data'
import {Enrollment} from './Enrollment'

type Props={data:Dashboard;run:Run}
type Mode='signup'|'login'|'reset'
export function MailLink({data:d}:{data:Dashboard}){
 const {verified,open}=d.mail
 const state=d.enrollment.state
 const [title,subtitle,label]=state==='approved'?['학생 확인 완료','이 브라우저에서 교통비 신청과 택시 동행을 이용하세요.','확인하기']:
  state==='pending'?['학적 증빙 검토 중','운영자가 제출한 자료를 확인하고 있어요.','진행 상황']:
  state==='rejected'?['학적 증빙을 다시 확인해 주세요','검토 의견을 확인하고 자료를 보완해 주세요.','의견 보기']:
  verified?['학교 메일 확인됨 · 학적 증빙 필요','학적 증빙을 제출하고 운영자의 승인을 받으세요.','증빙 제출']:
  ['학교 이메일로 사전 인증',open?'학교 메일 확인과 학적 증빙을 미리 마치세요.':'@syuin.ac.kr 학생 메일을 미리 준비해 주세요.',open?'인증하기':'준비 중']
 return <a className="mail-entry" href="#verify">
  {state==='approved'?<ShieldCheck/>:<MailCheck/>}
  <div><strong>{title}</strong><span>{subtitle}</span></div><b>{label}</b>
 </a>
}

type Reply={idToken?:string;users?:{emailVerified?:boolean}[];error?:{message?:string}}
const errors:Record<string,string>={
 EMAIL_EXISTS:'이미 가입한 이메일입니다. 로그인하거나 비밀번호를 재설정하세요.',
 INVALID_EMAIL:'삼육대 학생 이메일 주소를 확인하세요.',
 USER_DISABLED:'사용이 중지된 계정입니다. 운영자에게 문의해 주세요.',
 OPERATION_NOT_ALLOWED:'운영자가 Firebase 이메일 가입 설정을 확인해야 합니다.',
 WEAK_PASSWORD:'더 긴 비밀번호를 사용하세요.',
 PASSWORD_DOES_NOT_MEET_REQUIREMENTS:'비밀번호에 대문자, 소문자, 숫자와 특수문자를 포함해 다시 시도해 주세요.',
 TOO_MANY_ATTEMPTS_TRY_LATER:'요청이 많습니다. 잠시 후 다시 시도하세요.',
 QUOTA_EXCEEDED:'발송 한도를 초과했습니다. 운영자에게 문의하거나 현장 코드를 이용하세요.',
 INVALID_ID_TOKEN:'인증 시간이 지났습니다. 다시 로그인하세요.',
 TOKEN_EXPIRED:'인증 시간이 지났습니다. 다시 로그인하세요.'
}
async function firebase(key:string,action:'signUp'|'signInWithPassword'|'sendOobCode'|'lookup',payload:Record<string,unknown>){
 let r:Response,j:Reply
 try{
  r=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:'+action+'?key='+encodeURIComponent(key),{
   method:'POST',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(15000),
   headers:{'Content-Type':'application/json','X-Firebase-Locale':'ko'},body:JSON.stringify(payload)
  })
  j=await r.json()
 }catch{throw Error('Firebase에 연결하지 못했습니다. 네트워크를 확인하고 다시 시도하세요.')}
 if(!r.ok){
  const code=j.error?.message?.split(/[ :]/)[0]||''
  if(payload.requestType==='PASSWORD_RESET'&&code==='EMAIL_NOT_FOUND')return {}
  throw Error(errors[code]||(action==='signInWithPassword'?'이메일과 삼육동행 비밀번호를 확인하세요.':'요청을 처리하지 못했습니다. 잠시 후 다시 시도하거나 운영자에게 문의하세요.'))
 }
 return j
}
function FirebaseForm({apiKey,run}:{apiKey:string;run:Run}){
 const [mode,setMode]=useState<Mode>('signup'),[email,setEmail]=useState(''),[token,setToken]=useState('')
 const [message,say]=useState(''),[error,fail]=useState(''),[busy,wait]=useState(false),[seconds,count]=useState(0)
 useEffect(()=>{
  if(!seconds)return
  const handle=setTimeout(()=>count(seconds-1),1000)
  return()=>clearTimeout(handle)
 },[seconds])
 function show(next:Mode){setMode(next);setToken('');say('');fail('')}
 async function handle(task:()=>Promise<void>){
  if(busy)return
  wait(true);fail('');say('')
  try{await task()}catch(e){fail((e as Error).message)}finally{wait(false)}
 }
 async function send(idToken:string){
  await firebase(apiKey,'sendOobCode',{requestType:'VERIFY_EMAIL',idToken})
  say('인증 메일을 보냈습니다. 스팸함도 확인해 주세요.');count(60)
 }
 async function complete(idToken:string){
  await run('mailConfirm',{idToken,consent:true},'학교 이메일 확인을 마쳤습니다. 학적 증빙을 제출하세요.')
 }
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const form=e.currentTarget
  const address=email.trim().toLowerCase()
  if(!/^[a-z0-9][a-z0-9._-]{0,63}@syuin\.ac\.kr$/.test(address)||address.includes('..')||address.includes('.@'))return fail('삼육대 학생 메일 주소(@syuin.ac.kr)를 입력하세요. 별칭은 사용할 수 없습니다.')
  handle(async()=>{
   if(mode==='reset'){
    await firebase(apiKey,'sendOobCode',{requestType:'PASSWORD_RESET',email:address})
    show('login');say('가입한 주소라면 재설정 메일이 도착합니다. 메일의 링크에서 새 비밀번호를 정한 뒤 이 브라우저로 돌아와 로그인하세요.');return
   }
   const field=form.elements.namedItem('password') as HTMLInputElement
   const password=field.value
   field.value=''
   const result=await firebase(apiKey,mode==='signup'?'signUp':'signInWithPassword',{email:address,password,returnSecureToken:true})
   if(!result.idToken)throw Error('로그인 정보를 확인할 수 없습니다. 다시 로그인하세요.')
   const idToken=result.idToken
   setToken(idToken)
   if(mode==='login'){
    const user=await firebase(apiKey,'lookup',{idToken})
    if(user.users?.[0]?.emailVerified===true)return complete(idToken)
    say('아직 이메일 인증 전입니다. 이전에 받은 링크를 열거나 인증 메일을 다시 받으세요.');return
   }
   await send(idToken)
  })
 }
 return <fieldset disabled={busy} className="stack">
  {token?<><h2>메일의 인증 링크를 열어 주세요</h2>
   <p>{email}에서 링크를 열고 Firebase 화면에서 확인을 마치세요. 이 브라우저로 돌아와 아래 버튼을 누르세요. 이 화면을 닫았다면 다시 로그인하면 됩니다.</p>
   <button className="btn main" onClick={()=>handle(()=>complete(token))}>메일 확인 후 계속하기</button>
   <div className="row"><button className="link" onClick={()=>show('login')}>다시 로그인</button><button className="link" disabled={seconds>0} onClick={()=>handle(()=>send(token))}>인증 메일 다시 받기{seconds?' ('+seconds+'초)':''}</button></div>
  </>:<form className="stack" method="post" onSubmit={submit}>
   <h2>{mode==='signup'?'학교 메일로 사전 인증':mode==='login'?'삼육동행 계정으로 로그인':'삼육동행 비밀번호 재설정'}</h2>
   {mode!=='reset'&&<div className="pair">{(['signup','login'] as const).map(k=><button className={'btn '+(mode===k?'main':'soft')} type="button" key={k} aria-pressed={mode===k} onClick={()=>show(k)}>{k==='signup'?'처음 가입하기':'이미 가입했어요'}</button>)}</div>}
   <Field label="삼육대 학생 이메일"><input name="email" type="email" value={email} required autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={76} placeholder="아이디@syuin.ac.kr" onChange={e=>setEmail(e.target.value)}/></Field>
   {mode!=='reset'&&<Field label="삼육동행 전용 비밀번호"><input key={mode} name="password" type="password" autoComplete={mode==='signup'?'new-password':'current-password'} required minLength={mode==='signup'?8:1} maxLength={256} placeholder={mode==='signup'?'새 비밀번호 8자 이상':'삼육동행에서 만든 비밀번호'}/></Field>}
   {mode!=='reset'&&<Note>학교 포털이나 메일 비밀번호를 입력하지 마세요. 삼육동행 전용 비밀번호는 브라우저에서 Firebase로 직접 전송됩니다.</Note>}
   <Agree>Google Firebase의 계정 및 이메일 인증 처리에 동의합니다. {mode!=='reset'&&'이 브라우저에 개인 조회키를 저장합니다.'}</Agree>
   <button type="submit" className="btn main"><Mail/>{mode==='signup'?'가입하고 인증 메일 받기':mode==='login'?'로그인하고 메일 확인':'재설정 메일 요청'}</button>
   <button className="link" type="button" onClick={()=>show(mode==='reset'?'login':'reset')}>{mode==='reset'?'로그인으로 돌아가기':'비밀번호를 잊으셨나요?'}</button>
  </form>}
  {busy&&<p role="status">처리 중입니다…</p>}{error&&<p role="alert" className="error">{error}</p>}{message&&<p role="status" className="success">{message}</p>}
 </fieldset>
}
export function Verify({data:d,run}:Props){
 if(d.mail.verified)return <Enrollment data={d} run={run}/>
 return <div className="stack">
  <section className="box stack verify">
   <div className="mail-emblem"><MailCheck/></div>
   {d.mail.open&&d.mail.apiKey?<FirebaseForm key={d.mail.apiKey} apiKey={d.mail.apiKey} run={run}/>:<><h2>지금은 사전 인증을 받지 않아요</h2><p>사전 인증이 열리면 삼육대 학생 메일로 받은 링크를 열고 학적 증빙을 제출하세요. 운영진이 승인하면 현장 코드 없이 참여할 수 있어요.</p></>}
   <p className="small">이미 다른 기기에서 인증했다면 <a href="#me">내역에서 조회키를 복원하세요.</a></p>
  </section>
  <section className="box guide">
   <details><summary>학교 메일은 어디서 만드나요?</summary><p>SU-WINGs의 학생 서비스에서 기타 → 오피스365를 찾아 가입한 뒤 <a href="https://outlook.com/syuin.ac.kr" target="_blank" rel="noreferrer">Outlook</a>에서 메일을 확인하세요.</p></details>
   <details><summary>학생 확인이 꼭 필요한가요?</summary><p>택시 동행은 학교 메일과 학적 증빙을 확인하거나 현장 코드를 받아야 합니다. 교통비 신청은 행사 설정에 따릅니다. 후원자는 가입하지 않아도 됩니다.</p></details>
   <details><summary>인증 정보는 어떻게 관리되나요?</summary><p>삼육동행은 학교 이메일의 변환값과 인증 상태를 기록합니다. 행사 마감과 이의 처리가 끝나면 운영자가 개인 기록을 삭제합니다. Firebase 계정은 별도로 관리됩니다. 계정 삭제는 운영진에게 요청하세요. 온라인 인증에 동의하지 않으면 현장 코드를 이용할 수 있습니다.</p></details>
   <Note>운영 문의　{d.config.contact||'행사 전 공지 예정'}</Note>
  </section>
 </div>
}

export function MailManager({data:d,run}:Props){
 const m=d.mail.manager
 if(!m)return null
 function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const f=e.currentTarget,apiKey=new FormData(f).get('apiKey')
  run('mailConnect',{apiKey,rev:m!.rev},'프로젝트를 확인했습니다. 준비되면 사전 인증을 열어 주세요.').then(ok=>{if(ok)f.reset()})
 }
 return <div className="stack">
  <section className="box stack">
   <div className="row"><h2>Firebase 학교 메일 인증</h2><span className={'tag '+(d.mail.open?'':'off')}>{d.mail.open?'접수 중':m.connected?'연결됨 · 닫힘':m.preset?'기본 키 준비됨':'연결 대기'}</span></div>
   <div className="bank">학교 메일 확인 완료 <b>{m.total}명</b></div>
   {m.legacy&&<Note>이전 발송 설정은 비활성 상태입니다. Firebase를 연결하거나 기존 설정을 삭제해 주세요.</Note>}
   {m.preset&&<><p>서버에 등록된 Firebase 웹 API 키를 사용할 수 있습니다. 연결할 프로젝트를 확인한 뒤 사전 인증을 엽니다.</p>
    <button className="btn main" onClick={()=>run('mailToggle',{rev:m.rev,open:true},'기본 프로젝트에 연결하고 사전 인증을 열었습니다.')}>기본 연결 확인 후 사전 인증 열기</button></>}
   {m.connected&&<><p>연결된 프로젝트　{m.project}</p>
    <button className={'btn '+(d.mail.open?'soft':'main')} onClick={()=>run('mailToggle',{rev:m.rev,open:!d.mail.open},d.mail.open?'새 메일 인증을 닫았습니다.':'사전 인증을 열었습니다.')}>{d.mail.open?'사전 인증 닫기':'사전 인증 열기'}</button></>}
   <Note>메일 확인 후 학적 증빙을 별도로 검토하세요. 교통비 신청과 동행 모집은 각각 따로 열 수 있습니다. 마감 시 이 사이트의 개인 기록 삭제와 별도로 Firebase 계정도 정리하세요.</Note>
   <a className="link" href="/#verify" target="_blank" rel="noreferrer">학생용 인증 화면 보기</a>
  </section>
  <section className="box stack">
   <h2>{m.connected?'Firebase 프로젝트 변경':'Firebase 연결하기'}</h2>
   <p>1. <a className="mail-doc" href="https://console.firebase.google.com/" target="_blank" rel="noreferrer">Firebase 콘솔</a>에서 행사 전용 프로젝트와 웹 앱을 만들고, Authentication → Sign-in method에서 이메일/비밀번호를 켜세요.</p>
   <p>2. 이메일 인증과 비밀번호 재설정에는 Firebase의 기본 링크를 사용합니다. 학생이 메일에서 확인한 뒤 원래 브라우저로 돌아오도록 안내하세요.</p>
   <p>3. 프로젝트 설정에서 웹 앱의 <b>apiKey</b> 값만 입력하세요. 사전 인증을 열면 이 키는 학생 브라우저에도 공개됩니다. 서비스 계정이나 비공개 키는 절대 입력하지 마세요.</p>
   <form onSubmit={save} className="stack" autoComplete="off">
    <Field label="Firebase 웹 API 키"><input name="apiKey" autoComplete="off" spellCheck={false} placeholder="웹 앱 구성의 apiKey" required maxLength={60}/></Field>
    <button className="btn main"><KeyRound/>프로젝트 확인 후 연결</button>
   </form>
   <p className="small">연결 시 이메일을 발송하지 않습니다. 연결 후 사전 인증을 열고 본인 학교 메일로 먼저 확인하세요. 다른 프로젝트로 변경하면 접수가 닫힙니다.</p>
   {(m.connected||m.legacy)&&<button className="link danger" onClick={()=>{if(confirm('이 사이트의 연결 설정을 삭제하고 사전 인증을 닫을까요? Firebase 계정과 완료된 인증은 유지됩니다.'))run('mailDisconnect',{rev:m.rev},'연결 설정을 삭제했습니다.')}}>연결 설정 삭제</button>}
  </section>
 </div>
}

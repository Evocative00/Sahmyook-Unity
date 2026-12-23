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
 const state=verified?d.enrollment.state:'none'
 const [title,subtitle,label]=state==='approved'?['재학 인증 완료','마이페이지에서 신청과 합승 내역을 확인하세요.','확인하기']:
  state==='pending'?['재학 인증 검토 중','제출한 화면을 운영자가 확인하고 있어요.','진행 상황']:
  state==='rejected'?['수윙스 화면을 다시 확인해 주세요','보완 사유를 확인하고 다시 제출해 주세요.','의견 보기']:
  verified?['학교 메일 확인 완료',open?'수윙스 학적 화면으로 재학을 확인해 주세요.':'지금은 수윙스 인증 접수가 닫혀 있어요.',open?'재학 인증':'안내 보기']:
  !open&&d.mail.apiKey?['학교 이메일로 로그인','기존 회원은 마이페이지에서 내역을 확인하세요.','로그인']:
  ['학생 사전 인증',open?'학교 메일을 확인하고 수윙스 학적 화면을 제출하세요.':'@syuin.ac.kr 학생 메일을 미리 준비해 주세요.',open?'인증하기':'준비 중']
 return <a className="mail-entry" href={verified&&state==='approved'?'#me':!verified&&!open&&d.mail.apiKey?'#login':'#verify'}>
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
 QUOTA_EXCEEDED:'발송 한도를 초과했습니다. 잠시 후 다시 시도하거나 운영자에게 문의하세요.',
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
function FirebaseForm({apiKey,run,login,open}:{apiKey:string;run:Run;login:boolean;open:boolean}){
 const [mode,setMode]=useState<Mode>(login||!open?'login':'signup'),[email,setEmail]=useState(''),[token,setToken]=useState('')
 const [message,say]=useState(''),[error,fail]=useState(''),[busy,wait]=useState(false),[seconds,count]=useState(0)
 useEffect(()=>{
  if(!seconds)return
  const handle=setTimeout(()=>count(seconds-1),1000)
  return()=>clearTimeout(handle)
 },[seconds])
 useEffect(()=>{if(!open&&mode==='signup'){setMode('login');setToken('');say('');fail('')}},[open,mode])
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
  const joining=mode==='signup'
  try{
   await run('mailConfirm',{idToken,consent:true},joining?'학교 이메일을 확인했습니다. 수윙스 학적정보조회 화면을 제출하세요.':'로그인했습니다.',joining?'verify':'me')
  }finally{
   setToken('');setMode('login')
  }
 }
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const form=e.currentTarget
  const user=email.trim().toLowerCase()
  const address=user.includes('@')?user:user+'@syuin.ac.kr'
  if(mode==='signup'&&!open)return fail('신규 사전 인증이 닫혔습니다. 기존 회원만 로그인할 수 있어요.')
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
   if(mode==='login'){
    const user=await firebase(apiKey,'lookup',{idToken})
    if(user.users?.[0]?.emailVerified===true)return complete(idToken)
    if(!open)return fail('학교 이메일 확인을 마친 기존 회원만 로그인할 수 있어요. 받은 인증 링크를 확인하거나 운영자에게 문의하세요.')
    setToken(idToken)
    say('아직 이메일 인증 전입니다. 이전에 받은 링크를 열거나 인증 메일을 다시 받으세요.');return
   }
   setToken(idToken)
   await send(idToken)
  })
 }
 return <fieldset disabled={busy} className="stack">
  {token?<><h2>메일의 인증 링크를 열어 주세요</h2>
   <p>{email}로 받은 가장 최근 메일의 링크를 열어 인증하세요. 완료 후 이 화면으로 돌아오세요. 창을 닫았다면 다시 로그인하면 됩니다.</p>
   <Note>오류가 뜨면 메일의 링크를 우클릭하거나 길게 눌러 주소를 복사하세요. 아래 화면에 붙여넣고 ‘링크 확인’ → ‘학교 이메일 확인하기’를 누르세요. 링크는 공유하지 마세요.</Note>
   <a className="btn soft" href="/auth/email" target="_blank" rel="noreferrer">인증 링크 직접 붙여넣기</a>
   <p className="small">메일이 없으면 Outlook의 정크 메일함도 확인하세요. 직접 요청한 삼육동행 메일은 ‘정크 메일 아님’으로 표시하세요. 링크가 만료됐다면 아래에서 새 메일을 받으세요.</p>
   <button className="btn main" onClick={()=>handle(()=>complete(token))}>메일 확인 후 계속하기</button>
   <div className="row"><button className="link" onClick={()=>show('login')}>다시 로그인</button><button className="link" disabled={seconds>0} onClick={()=>handle(()=>send(token))}>인증 메일 다시 받기{seconds?' ('+seconds+'초)':''}</button></div>
  </>:<form className="stack" method="post" onSubmit={submit}>
   <h2>{mode==='signup'?'학교 메일로 사전 인증':mode==='login'?'삼육동행 계정으로 로그인':'삼육동행 비밀번호 재설정'}</h2>
   {mode==='signup'&&<p className="small">교통비 신청은 학교 메일 인증 후 수윙스 학적 화면에서 재학을 확인하면 가능해요. 후원만 하려면 가입 없이 <a className="link" href="#give">후원하기</a>로 이동하세요.</p>}
   {open&&mode!=='reset'&&<div className="pair">
    <a className={'btn '+(mode==='signup'?'main':'soft')} aria-current={mode==='signup'?'page':undefined} href="#verify" onClick={()=>show('signup')}>처음 가입하기</a>
    <a className={'btn '+(mode==='login'?'main':'soft')} aria-current={mode==='login'?'page':undefined} href="#login" onClick={()=>show('login')}>이미 가입했어요</a>
   </div>}
   {!open&&mode==='login'&&<p>신규 사전 인증은 닫혀 있습니다. 기존 회원은 로그인해 마이페이지를 이용할 수 있어요.</p>}
   <Field label="삼육대 학생 이메일">
    <input name="email" type="text" inputMode="email" value={email} required autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={76} placeholder="아이디 또는 학교 이메일" aria-label="삼육대 학생 이메일" aria-describedby="mail-address-hint" onChange={e=>setEmail(e.target.value)}/>
    <span id="mail-address-hint" className="muted">{email.trim()&&!email.includes('@')?'사용할 주소 · '+email.trim().toLowerCase()+'@syuin.ac.kr':'아이디만 입력하면 @syuin.ac.kr이 붙어요.'}</span>
   </Field>
   {mode!=='reset'&&<Field label="삼육동행 전용 비밀번호"><input key={mode} name="password" type="password" autoComplete={mode==='signup'?'new-password':'current-password'} required minLength={mode==='signup'?8:1} maxLength={256} placeholder={mode==='signup'?'새 비밀번호 8자 이상':'삼육동행에서 만든 비밀번호'}/></Field>}
   {mode!=='reset'&&<Note>학교 포털이나 메일 비밀번호를 입력하지 마세요. 삼육동행 전용 비밀번호는 브라우저에서 Firebase로 직접 전송됩니다.</Note>}
   <Agree>Google Firebase의 계정 및 이메일 인증 처리에 동의합니다. {mode!=='reset'&&'로그인 정보는 현재 탭에서 최대 12시간 유지됩니다.'}</Agree>
   <button type="submit" className="btn main"><Mail/>{mode==='signup'?'가입하고 인증 메일 받기':mode==='login'?'로그인하기':'재설정 메일 요청'}</button>
   <button className="link" type="button" onClick={()=>show(mode==='reset'?'login':'reset')}>{mode==='reset'?'로그인으로 돌아가기':'비밀번호를 잊으셨나요?'}</button>
  </form>}
  {busy&&<p role="status">처리 중입니다…</p>}{error&&<p role="alert" className="error">{error}</p>}{message&&<p role="status" className="success">{message}</p>}
 </fieldset>
}
export function Verify({data:d,run,login=false}:Props&{login?:boolean}){
 if(d.mail.verified)return login?<section className="box stack verify">
  <div className="mail-emblem"><ShieldCheck/></div><h2>이미 로그인했어요</h2>
  <p>로그인은 현재 탭에서 최대 12시간 유지돼요. 공용 기기를 사용했다면 마이페이지에서 로그아웃하세요.</p>
  <a className="btn main" href="#me">마이페이지 보기</a>
  {d.enrollment.state!=='approved'&&<a className="btn soft" href="#verify">재학 인증 진행 상황 보기</a>}
 </section>:<Enrollment data={d} run={run}/>
 return <div className="stack">
  <section className="box stack verify">
   <div className="mail-emblem"><MailCheck/></div>
   {d.mail.apiKey?<FirebaseForm key={d.mail.apiKey+':'+login} apiKey={d.mail.apiKey} open={d.mail.open} login={login} run={run}/>:<><h2>지금은 학교 메일 로그인을 이용할 수 없어요</h2><p>운영자에게 문의하세요.</p></>}
   {d.mail.apiKey&&<details><summary>인증이나 비밀번호 재설정 링크가 안 열리나요?</summary><p>최신 메일의 링크 주소를 복사해 <a href="/auth/email" target="_blank" rel="noreferrer">삼육동행 메일 링크 확인 화면</a>에 붙여넣으세요. 만료된 경우 새 메일을 요청하세요.</p></details>}
   <p className="small">회원 내역은 로그인 후 마이페이지에서 볼 수 있어요. 비회원으로 참여했다면 <a href="#me">마이페이지에서 개인 조회키로 내역을 복원하세요.</a></p>
  </section>
  <section className="box guide">
   <details><summary>학교 메일은 어디서 만드나요?</summary><p>SU-WINGs의 학생 서비스에서 기타 → 오피스365를 찾아 가입한 뒤 <a href="https://outlook.com/syuin.ac.kr" target="_blank" rel="noreferrer">Outlook</a>에서 메일을 확인하세요.</p></details>
   <details><summary>다른 기기에서도 확인할 수 있나요?</summary><p>가입한 학교 메일과 삼육동행 비밀번호로 <a href="#login">로그인</a>하면 회원 내역을 확인할 수 있습니다. 로그인은 현재 탭에서 최대 12시간 유지됩니다. 공용 기기에서는 마이페이지의 로그아웃을 이용하세요. 비회원 내역은 별도 조회키로 관리합니다.</p></details>
   <details><summary>재학 인증이 꼭 필요한가요?</summary><p>교통비 신청과 택시 동행에는 학교 메일 인증과 수윙스 재학 확인이 필요합니다. 학적정보조회 → 학적기본 탭에서 학적상태가 ‘재학’인 학생만 참여할 수 있어요. 후원은 가입이나 인증 없이 할 수 있어요.</p></details>
   <details><summary>인증 정보는 어떻게 관리되나요?</summary><p>삼육동행은 학교 이메일과 학번의 변환값, 학생 인증 상태를 기록합니다. 수윙스 화면에서 학번과 학적상태 두 칸만 기기에서 잘라 제출합니다. 자동 승인 시 이미지를 저장하지 않습니다. 판독이 어려운 경우 운영자만 이미지를 확인하고 검토 후 삭제합니다. 행사 마감과 이의 처리가 끝나면 운영자가 개인 기록을 삭제합니다. Firebase 계정은 별도로 관리됩니다. 계정 삭제는 운영진에게 요청하세요.</p></details>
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
   <Note>사전 인증을 닫으면 새 가입과 수윙스 학적 화면 제출이 중단됩니다. 기존 회원은 로그인과 비밀번호 재설정을 이용할 수 있습니다. 프로젝트 연결을 해제하면 기존 회원의 로그인도 중단됩니다. 회원 내역과 비회원 조회키 내역은 별도로 관리됩니다. 행사 마감 후 Firebase 계정 보관 여부도 확인하세요.</Note>
   <div className="pair"><a className="link" href="/#verify" target="_blank" rel="noreferrer">학생용 인증 화면 보기</a>
   <a className="link" href="/#login" target="_blank" rel="noreferrer">기존 회원 로그인 보기</a></div>
  </section>
  <section className="box stack">
   <h2>{m.connected?'Firebase 프로젝트 변경':'Firebase 연결하기'}</h2>
   <p>1. <a className="mail-doc" href="https://console.firebase.google.com/" target="_blank" rel="noreferrer">Firebase 콘솔</a>에서 행사 전용 프로젝트와 웹 앱을 만들고, Authentication → Sign-in method에서 이메일/비밀번호를 켜세요.</p>
   <p>2. 메일의 인증 링크에서 확인을 마친 뒤 원래 브라우저로 돌아오도록 안내하세요. 독립 배포 시 Firebase 이메일 작업 URL도 확인하세요.</p>
   <p>3. 프로젝트 설정에서 웹 앱의 <b>apiKey</b> 값만 입력하세요. 연결한 키는 회원 로그인에 사용되며 브라우저에 공개됩니다. 서비스 계정이나 비공개 키는 절대 입력하지 마세요.</p>
   <form onSubmit={save} className="stack" autoComplete="off">
    <Field label="Firebase 웹 API 키"><input name="apiKey" autoComplete="off" spellCheck={false} placeholder="웹 앱 구성의 apiKey" required maxLength={60}/></Field>
    <button className="btn main"><KeyRound/>프로젝트 확인 후 연결</button>
   </form>
   <p className="small">연결 시 이메일을 발송하지 않습니다. 연결 후 사전 인증을 열고 본인 학교 메일로 먼저 확인하세요. 다른 프로젝트로 변경하면 접수가 닫힙니다.</p>
   {(m.connected||m.legacy)&&<button className="link danger" onClick={()=>{if(confirm('이 사이트의 연결 설정을 삭제하고 사전 인증을 닫을까요? Firebase 계정과 완료된 인증은 유지됩니다.'))run('mailDisconnect',{rev:m.rev},'연결 설정을 삭제했습니다.')}}>연결 설정 삭제</button>}
  </section>
 </div>
}

'use client'
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react'
import {MailCheck,Mail,ShieldCheck,KeyRound,GraduationCap,BookOpen,UserRoundPlus} from 'lucide-react'
import {Agree,Field,Note,type Run} from './Ride'
import {alumniGuide,alumniNotice,photoNotice,resendNotice,type Dashboard,type MailState,type MemberKind} from './data'
import {Enrollment,joining} from './Enrollment'
import {MailCapacity} from './MailCapacity'
import {mailChoice,evidenceChoice,type Mode} from './auth/mail-choice'
import {AccountCode,ChangePassword,DeliveryWarning,MailRecipient,OutlookLink,useRemaining,waitLabel} from './AccountCode'
import {NumericEmailDialog} from './NumericEmailDialog'
import {copiedSchoolAddress,missingSchoolAt} from './auth/school-address'
import {MailNotSentError,MailRequestError,requestPilot,requestSchoolCode,type MailChallenge,type PilotRequest} from './auth/mail-request'
import {useMailGuard} from './MailGuard'
import {participantUrl} from './site.mjs'
import {reasonLabels,type ReviewReason} from './suwings-reasons'
import {failureLabels} from './enrollment-feedback'
import {Support} from './Support'
import './login.css'
import './member-admin.css'

type Props={data:Dashboard;run:Run}
export function MailLink({data:d}:{data:Dashboard}){
 const {verified,open}=d.mail
 const state=d.enrollment.state
 const [title,subtitle,label]=state==='approved'?['재학 인증 완료','마이페이지에서 신청과 합승 내역을 확인하세요.','확인하기']:
  state==='alumni'?['삼육대 동문 인증 완료','후원하면 연결된 학생에게 동문 인증 표시가 보여요.','확인하기']:
  state==='pending'?[d.enrollment.kind==='alumni'?'졸업 증빙 검토 중':'학적 증빙 검토 중','운영자가 제출한 자료를 확인하고 있어요.','진행 상황']:
  state==='rejected'?['증빙을 다시 확인해 주세요','검토 의견을 확인하고 자료를 보완해 주세요.','의견 보기']:
  verified&&!d.mail.school?['이메일 확인됨 · 졸업 증빙 필요','개인정보를 가린 졸업증명서나 학위증 사진을 제출하세요.','증빙 제출']:
  verified?['학교 메일 확인 완료',open?'재학생은 수윙스 화면을, 동문은 졸업 증빙을 제출하세요.':'지금은 재학·동문 인증 접수가 닫혀 있어요.',open?'증빙 제출':'안내 보기']:
  !open&&d.mail.apiKey?['로그인','기존 회원은 마이페이지에서 내역을 확인하세요.','로그인']:
  ['회원가입하고 미리 인증하기',open?'재학생은 학교 메일, 동문은 개인 메일로도 가입할 수 있어요.':'재학생은 @syuin.ac.kr 학생 메일을 미리 준비해 주세요.',open?'가입하기':'준비 중']
 return <a className="mail-entry" href={verified&&(state==='approved'||state==='alumni')?'#me':!verified&&!open&&d.mail.apiKey?'#login':'#verify'}>
  {state==='approved'||state==='alumni'?<ShieldCheck/>:<MailCheck/>}
  <div><strong>{title}</strong><span>{subtitle}</span></div><b>{label}</b>
 </a>
}

type Reply={idToken?:string;users?:{emailVerified?:boolean}[];error?:{message?:string}}
const errors:Record<string,string>={
 EMAIL_EXISTS:'이미 가입한 주소예요. 가입할 때 정한 비밀번호로 로그인하면 이메일 인증을 이어갈 수 있어요.',
 INVALID_EMAIL:'이메일 주소를 확인하세요.',
 USER_DISABLED:'사용이 중지된 계정입니다. 운영자에게 문의해 주세요.',
 OPERATION_NOT_ALLOWED:'운영자가 Firebase 이메일 가입 설정을 확인해야 합니다.',
 WEAK_PASSWORD:'더 긴 비밀번호를 사용하세요.',
 PASSWORD_DOES_NOT_MEET_REQUIREMENTS:'비밀번호에 대문자, 소문자, 숫자와 특수문자를 포함해 다시 시도해 주세요.',
 TOO_MANY_ATTEMPTS_TRY_LATER:'요청이 많습니다. 잠시 후 다시 시도하세요.',
 QUOTA_EXCEEDED:'발송 한도를 초과했습니다. 잠시 후 다시 시도하거나 운영자에게 문의하세요.',
 INVALID_OOB_CODE:'이미 사용했거나 유효하지 않은 인증입니다. 로그인 화면에서 비밀번호 재설정을 다시 시작하세요.',
 EXPIRED_OOB_CODE:'인증 시간이 지났어요. 로그인 화면에서 비밀번호 재설정을 다시 시작하세요.',
 INVALID_ID_TOKEN:'인증 시간이 지났습니다. 다시 로그인하세요.',
 TOKEN_EXPIRED:'인증 시간이 지났습니다. 다시 로그인하세요.'
}
async function firebase(key:string,action:'signUp'|'signInWithPassword'|'sendOobCode'|'lookup'|'resetPassword',payload:Record<string,unknown>){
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
  if(action==='signUp'&&(r.status===429||code==='TOO_MANY_ATTEMPTS_TRY_LATER'||code==='QUOTA_EXCEEDED'))
   throw Error('가입 요청이 많아 Firebase에서 잠시 가입을 제한했어요. 학교 와이파이를 함께 쓰면 이럴 수 있어요. 잠시 뒤 다시 시도하거나 모바일 데이터로 전환해 주세요.')
  throw Error(errors[code]||(action==='signInWithPassword'?'이메일과 삼육동행 비밀번호를 확인하세요.':'요청을 처리하지 못했습니다. 잠시 후 다시 시도하거나 운영자에게 문의하세요.'))
 }
 return j
}
const personalMail=/^[a-z0-9][a-z0-9._%+-]{0,63}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/
function KindPicker({kind,onPick}:{kind:MemberKind;onPick:(kind:MemberKind)=>void}){
 return <div className="kind-picker" role="group" aria-label="가입 유형">
  <button type="button" aria-pressed={kind==='student'} onClick={()=>onPick('student')}><BookOpen aria-hidden="true"/><b>재학생</b><span>학교 메일로 가입</span></button>
  <button type="button" aria-pressed={kind==='alumni'} onClick={()=>onPick('alumni')}><GraduationCap aria-hidden="true"/><b>동문</b><span>개인 메일도 가능</span></button>
 </div>
}
function FirebaseForm({apiKey,run,login,open,pilot}:{apiKey:string;run:Run;login:boolean;open:boolean;pilot:MailState['pilot']}){
 const [preferResend,setPreferResend]=useState(pilot==='school')
 const [challenge,setChallenge]=useState<MailChallenge|null>(null)
 const [blocked,setBlocked]=useState(false)
 const markBlocked=useCallback(()=>setBlocked(true),[])
 const [resetCode,setResetCode]=useState('')
 const [mode,setMode]=useState<Mode>(login?'login':'signup'),[email,setEmail]=useState(''),[token,setToken]=useState('')
 const [kind,setKind]=useState<MemberKind>('student')
 const [edits,setEdits]=useState(0)
 const emailInput=useRef<HTMLInputElement>(null)
 const mailForm=useRef<HTMLFormElement>(null)
 const [checkingAddress,setCheckingAddress]=useState('')
 const [message,say]=useState(''),[error,fail]=useState(''),[busy,wait]=useState(false)
 const [retryAt,setRetryAt]=useState<Record<string,number>>({})
 const [confirmAt,setConfirmAt]=useState(0)
 const [queuedUntil,setQueuedUntil]=useState(0)
 const queueSeconds=useRemaining(queuedUntil)
 const pending=useRef<AbortController|null>(null)
 function cancelQueue(){
  // The button may still be visible for part of a second after a timer fires.
  // Never label an in-flight send as cancelled.
  if(!pending.current||Date.now()>=queuedUntil)return
  pending.current.abort()
  say('자동 재요청을 취소했어요. 이 화면에서 다시 요청하거나 Firebase 링크를 선택할 수 있어요.')
 }
 const guard=useMailGuard()
 useEffect(()=>()=>pending.current?.abort(),[])
 useEffect(()=>{if(mode==='signup'&&!open)pending.current?.abort()},[mode,open])
 useEffect(()=>{
  if(!edits)return
  emailInput.current?.focus()
  emailInput.current?.select()
 },[edits])
 const alumni=mode==='signup'&&kind==='alumni'
 const {typed,address,school,looksLikeStudentNumber,offerPilot,usePilot,useCode}=mailChoice(email,mode,pilot,preferResend)
 const codeBlocked=blocked&&useCode&&mode!=='reset'
 // A Resend limit must not block the separate Firebase route or another address.
 const slot=[address,mode==='reset'?'reset':'verify',usePilot?'resend':'firebase'].join(':')
 const seconds=useRemaining(retryAt[slot]||0)
 const confirmWait=useRemaining(confirmAt)
 function pause(until=Date.now()+60_000){setRetryAt(previous=>({...previous,[slot]:until}))}
 function chooseDelivery(resend:boolean){
  setPreferResend(resend);setChallenge(null);say('');fail('')
 }
 function clearVerification(){
  setCheckingAddress('')
  setToken('');setChallenge(null);setBlocked(false);setResetCode('');setConfirmAt(0);fail('');say('')
 }
 function editAddress(){
  if(pending.current)return
  // Start a fresh form without changing the previous Firebase account. Keep
  // the user's mode, member type and per-address delivery cooldowns.
  clearVerification()
  setEdits(value=>value+1)
 }
 function show(next:Mode){clearVerification();setMode(next);setEdits(0);setPreferResend(pilot==='school')}
 function pick(next:MemberKind){if(next===kind)return;setKind(next);setEmail('');setEdits(0);chooseDelivery(pilot==='school')}
 async function handle(task:(signal:AbortSignal)=>Promise<void>){
  if(pending.current)return
  const controller=new AbortController()
  pending.current=controller
  wait(true);fail('');say('')
  try{await task(controller.signal)}catch(e){
   if(!controller.signal.aborted)fail((e as Error).message)
  }finally{
   pending.current=null
   setQueuedUntil(0);wait(false)
  }
 }
 async function send(request:PilotRequest,signal:AbortSignal){
  if(seconds>0||codeBlocked)return
  signal.throwIfAborted()
  if(usePilot){
   try{
    const result=pilot==='school'&&useCode
     ?await requestSchoolCode(request,signal,setQueuedUntil,guard.verify)
     :await requestPilot(request)
    if(useCode){
     if(typeof result.challengeId!=='string'||!result.challengeId)throw Error('발송 방식이 바뀌었어요. 새로고침 후 다시 시도해 주세요.')
     setChallenge({request,id:result.challengeId,expires:result.expires,mistakes:0})
     pause()
     return
    }
    if(result.challengeId)throw Error('발송 방식이 바뀌었어요. 새로고침 후 다시 시도해 주세요.')
   }catch(e){
    if(signal.aborted)throw e
    if(e instanceof MailNotSentError){
     if(e.status===422){markBlocked();return}
     if(e.retryBurst)pause(e.retryAt)
     throw e
    }
    // An upstream rejection can arrive after the old code was retired.
    if(e instanceof MailRequestError&&e.status===429){setChallenge(null);pause(e.retryAt)}
    else {setChallenge(null);pause()}
    throw e
   }
  }else await firebase(apiKey,'sendOobCode',request)
  say(request.requestType==='VERIFY_EMAIL'?'인증 메일 요청을 접수했어요.':'재설정 요청을 접수했어요. 가입한 주소라면 받은편지함과 정크 메일함에서 ‘삼육동행’을 찾아보세요. 새 비밀번호를 정한 뒤 로그인해 주세요.')
  pause()
 }
 async function confirmNumber(code:string){
  if(!challenge||confirmWait)return
  const {request,id}=challenge
  let result
  try{
   result=await requestPilot(request,{challengeId:id,code})
  }catch(e){
   if(e instanceof MailRequestError&&e.status===429)setConfirmAt(e.retryAt)
   else if(e instanceof MailRequestError&&e.status===400){
    const mistakes=challenge.mistakes+1
    if(mistakes>=5){
     setChallenge(null)
     throw Error(codeBlocked?'5회 확인에 실패했어요. 주소를 수정하거나 Firebase 링크를 선택하세요.':'5회 확인에 실패했어요. 새 번호를 받거나 Firebase 링크를 선택하세요.')
    }
    setChallenge({...challenge,mistakes})
   }else setChallenge(null) // Google may already have consumed this request.
   throw e
  }
  setChallenge(null)
  if(request.requestType==='VERIFY_EMAIL'){
   return complete(request.idToken)
  }
  if(typeof result.oobCode!=='string'||!result.oobCode)throw Error('재설정 인증을 확인할 수 없어요. 처음부터 다시 시작해 주세요.')
  setResetCode(result.oobCode)
 }
 async function resetPassword(newPassword:string){
  await firebase(apiKey,'resetPassword',{oobCode:resetCode,newPassword})
  show('login')
  say('비밀번호를 변경했어요. 새 비밀번호로 로그인해 주세요.')
 }
 async function complete(idToken:string){
  const {joining:fresh,member}=evidenceChoice(school,kind,mode,!!token)
  joining.kind=member
  try{
   await run('mailConfirm',{idToken,consent:true,kind:member},fresh?(member==='alumni'?'이메일 확인을 마쳤습니다. 졸업 증빙을 제출하세요.':'학교 이메일을 확인했습니다. 수윙스 학적정보조회 화면을 제출하세요.'):'로그인했습니다.',fresh?'verify':'me')
  }finally{
   setToken('');setBlocked(false);setMode('login')
  }
 }
 const pilotChoice=offerPilot&&(pilot==='school'?<div className="school-mail-method">
  <div className="pills" role="group" aria-label="학교 메일 인증 방식">
   <button type="button" aria-pressed={useCode} onClick={()=>chooseDelivery(true)}>6자리 인증번호</button>
   <button type="button" aria-pressed={!useCode} onClick={()=>chooseDelivery(false)}>Firebase 링크</button>
  </div>
  {(mode!=='signup'||!!token)&&<p className="small">{useCode?resendNotice:'Google Firebase에서 이메일로 링크를 보내요. 메일의 링크를 열어 진행하세요.'}</p>}
 </div>:<label className="agree mail-pilot">
  <input type="checkbox" checked={preferResend} onChange={e=>chooseDelivery(e.target.checked)}/>
  <span><strong>{pilot==='code'?'팀원용 6자리 인증번호 받기':'팀원용 테스트 메일 받기'}</strong>
   <span className="small">사전 등록한 학교 주소만 이용할 수 있어요. {pilot==='code'?resendNotice:'선택하면 Resend가 이메일 주소와 일회용 링크를 처리합니다.'}</span></span>
 </label>)
 const schoolChoice=offerPilot&&pilot==='school'
 const linkSent=schoolChoice&&!useCode&&!!retryAt[slot]
 const checkSchool=mode==='signup'&&school
 const missingAt=checkSchool&&missingSchoolAt(typed)
 const checkAddress=(looksLikeStudentNumber||checkSchool)&&<div key={address} className={looksLikeStudentNumber||missingAt?'mail-warning':'mail-address-check'}>
  {looksLikeStudentNumber&&<><strong>학번을 입력하셨나요?</strong>
   <p id="school-id-hint" className="small">학교 메일 아이디는 학번과 다를 수 있어요. <OutlookLink/> 프로필에서 실제 주소를 확인하세요.</p></>}
  {missingAt?<><strong>주소에서 @가 빠졌나요?</strong><p>아이디만 입력하거나 @를 포함한 전체 주소를 붙여 넣어 주세요.</p></>:
   <label className="agree"><input type="checkbox" name="schoolAddressConfirmed" required/>
    <span><b>{address}</b><br/>Outlook에 표시된 제 주소와 일치해요.</span>
   </label>}
 </div>
 const submitLabel=token?(useCode?'인증번호 받기':schoolChoice&&!linkSent?'Firebase 인증 링크 받기':'인증 메일 다시 받기'):
  mode==='signup'?(useCode?'가입하고 인증번호 받기':'가입하고 인증 메일 받기'):
  mode==='login'?'로그인하기':useCode?'재설정 인증번호 받기':'재설정 메일 요청'
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  // A normal login sends no mail. An unverified login requests it on the next form.
  if(looksLikeStudentNumber&&(mode!=='login'||token)){
   setCheckingAddress(address)
   return
  }
  proceed(e.currentTarget)
 }
 function proceed(form:HTMLFormElement){
  if(token)return handle(signal=>send({requestType:'VERIFY_EMAIL',idToken:token},signal))
  if(mode==='signup'&&!open)return fail('지금은 회원가입을 받지 않습니다. 기존 회원만 로그인할 수 있어요.')
  if(missingAt){
   emailInput.current?.focus()
   return fail('주소 끝에 syuin.ac.kr이 두 번 들어가요. Outlook에서 @를 포함한 전체 주소를 복사해 주세요.')
  }
  const strange=address.includes('..')||address.includes('.@')
  if(mode==='signup'&&!alumni&&!school)return fail('삼육대 학생 메일 주소(@syuin.ac.kr)를 입력하세요. 별칭은 사용할 수 없습니다. 졸업했다면 동문을 선택하세요.')
  if(strange||!school&&!personalMail.test(address))return fail('이메일 주소를 확인하세요.')
  handle(async signal=>{
   if(mode==='reset'){
    if(seconds>0)return
    return send({requestType:'PASSWORD_RESET',email:address},signal)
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
    if(!open)return fail('이메일 확인을 마친 기존 회원만 로그인할 수 있어요. 운영자에게 문의하세요.')
    setToken(idToken)
    say(useCode?'이메일 인증을 마쳐야 로그인할 수 있어요.':'아직 이메일 인증 전입니다. 이전에 받은 링크를 열거나 인증 메일을 다시 받으세요.');return
   }
   setToken(idToken)
   await send({requestType:'VERIFY_EMAIL',idToken},signal)
  })
 }
 if(mode==='signup'&&!open)return <div className="stack">
  <h2>지금은 회원가입을 받지 않아요</h2>
  <p>운영자가 가입 접수를 열면 이 화면에서 재학생과 동문 모두 가입할 수 있어요. 이미 가입했다면 로그인하세요.</p>
  <a className="btn main" href="#login">로그인하기</a>
 </div>
 return <><fieldset disabled={busy} className="stack">
  {challenge?<AccountCode key={challenge.id} challenge={challenge} pilot={pilot} address={address} cooldown={seconds} confirmWait={confirmWait} blocked={codeBlocked} onBlocked={markBlocked}
   onConfirm={code=>handle(()=>confirmNumber(code))} onResend={()=>handle(signal=>send(challenge.request,signal))}
   onLink={()=>chooseDelivery(false)} onEdit={editAddress} onCancel={()=>show('login')}/>:
  resetCode?<ChangePassword address={address} onEdit={editAddress} onSave={password=>handle(()=>resetPassword(password))} onCancel={()=>show('login')}/>:
  token?<><h2>이메일 인증</h2>
   {mode==='login'&&school&&<div className="stack">
    <p className="small">인증 후 제출할 증빙을 선택하세요.</p>
    <div className="tabs dual" role="group" aria-label="증빙 유형">
     <button type="button" aria-pressed={kind==='student'} onClick={()=>setKind('student')}>재학생 · 수윙스</button>
     <button type="button" aria-pressed={kind==='alumni'} onClick={()=>setKind('alumni')}>동문 · 졸업 증빙</button>
    </div>
   </div>}
   {codeBlocked&&<DeliveryWarning blocked/>}
   <MailRecipient address={address} onEdit={editAddress} blocked={codeBlocked}/>
   {useCode?!codeBlocked&&<p>6자리 인증번호를 받아 이 화면에서 인증해 주세요.</p>:
    schoolChoice&&!linkSent?<p>인증 링크를 요청하세요. 이미 받은 링크가 있다면 그 링크를 열고 이 탭으로 돌아오세요.</p>:
    <p>가장 최근 삼육동행 메일의 링크를 열어 주세요. <strong>이메일 인증하기</strong> 버튼이 보이면 눌러 주세요. 인증을 마친 뒤 이 탭으로 돌아오세요.</p>}
   <form ref={mailForm} method="post" className="stack" onSubmit={submit}>
    {mode==='login'&&!codeBlocked&&checkAddress}
    {pilotChoice}
    {useCode&&!codeBlocked&&<Agree>Resend의 학교 이메일 주소와 인증번호 처리에 동의합니다.</Agree>}
    {!codeBlocked&&<button type="submit" className={useCode||schoolChoice&&!linkSent?'btn main':'link'} disabled={seconds>0}>
     {submitLabel}{seconds?' ('+waitLabel(seconds)+')':''}
    </button>}
   </form>
   {!useCode&&<>
    <button className={schoolChoice&&!linkSent?'btn soft':'btn main'} onClick={()=>handle(()=>complete(token))}>메일 확인 후 계속하기</button>
    <Note>메일이 보이지 않으면 정크 메일함에서 noreply@sudonghaeng.kr을 찾아보세요.</Note>
    <a className="btn soft" href="/auth/email" target="_blank" rel="noreferrer">링크가 열리지 않을 때 직접 확인하기</a>
    <p className="small">이 탭을 닫았거나 다른 기기에서 계속하려면 인증 후 다시 로그인하세요. {!school||kind==='alumni'?'동문 인증에는 개인정보를 가린 졸업증명서나 학위증 사진이 필요해요.':'교통비를 신청하려면 수윙스 재학 인증도 필요해요.'}</p></>}
   <button type="button" className="link" onClick={()=>show('login')}>다시 로그인</button>
  </>:<><form ref={mailForm} key={edits} className={login&&mode==='login'?'stack login-form':'stack'} method="post" onSubmit={submit}>
   <h2>{mode==='signup'?'회원가입':mode==='login'?'삼육동행 계정으로 로그인':'삼육동행 비밀번호 재설정'}</h2>
   {mode==='signup'&&<><KindPicker kind={kind} onPick={pick}/>
    <p className="small">{alumni?'가입 후 개인정보를 가린 졸업증명서나 학위증 사진을 제출하세요. 학번이나 학위번호는 필요 없어요. 운영자가 졸업 사실을 직접 확인해요.':'학교 이메일 인증 후 수윙스 학적정보조회 화면으로 재학 인증을 마치면 교통비 신청과 택시 동행을 이용할 수 있어요.'}</p></>}
   {edits>0&&!message&&!error&&<p className="small" role="status">주소를 고쳐서 다시 시작해 주세요. 기존 계정은 변경되지 않아요.</p>}
   <Field label={mode==='signup'&&!alumni?'삼육대 학생 이메일':'이메일'}>
    <input ref={emailInput} name="email" type="text" inputMode="email" value={email} required autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={254}
     placeholder={alumni?'학교 메일 아이디 또는 개인 이메일 주소':'아이디 또는 이메일 주소'}
     onPaste={e=>{
      if(mode!=='signup')return
      const input=e.currentTarget
      if(input.value&&(input.selectionStart!==0||input.selectionEnd!==input.value.length))return
      const copied=copiedSchoolAddress(e.clipboardData.getData('text/plain'))
      if(copied){e.preventDefault();setEmail(copied);fail('');say('')}
     }}
     aria-describedby={mode!=='login'&&looksLikeStudentNumber?'mail-address-hint school-id-hint':'mail-address-hint'} onChange={e=>{setEmail(e.target.value);fail('');say('')}}/>
    <span id="mail-address-hint" className="muted">{mode==='signup'&&!alumni?'아이디만 입력하면 @syuin.ac.kr이 붙어요.':typed&&!typed.includes('@')&&!checkSchool?'사용할 주소 · '+address:alumni&&pilot==='school'?'학교 메일은 아이디만 입력해도 돼요. 개인 메일은 전체 주소를 입력하면 인증 링크를 보내요.':'학교 메일은 아이디만, 개인 메일은 전체 주소를 입력하세요.'}</span>
   </Field>
   {mode==='signup'&&(!alumni||school)&&!looksLikeStudentNumber&&<p className="small school-address-guide"><OutlookLink/>에서 프로필을 눌러 학교 메일 주소를 복사한 뒤 여기에 붙여 넣으면 오타를 줄일 수 있어요.</p>}
   {mode!=='login'&&checkAddress}
   {mode!=='reset'&&<Field label="삼육동행 전용 비밀번호"><input key={mode} name="password" type="password" autoComplete={mode==='signup'?'new-password':'current-password'} required minLength={mode==='signup'?8:1} maxLength={256} placeholder={mode==='signup'?'새 비밀번호 8자 이상':'삼육동행에서 만든 비밀번호'}/></Field>}
   {mode!=='login'&&pilotChoice}
   {mode==='reset'&&useCode&&pilot==='school'&&<p className="small">가입 후 이메일 인증이나 첫 로그인을 마치지 않았다면 Firebase 링크를 선택하세요.</p>}
   <Agree key={mode+kind+(mode!=='login'&&useCode?'code':'link')}>Google Firebase의 계정 및 이메일 인증 처리{mode!=='login'&&useCode?'와 Resend의 학교 이메일 주소 및 인증번호 처리':''}에 동의합니다. {mode!=='reset'&&'로그인 정보는 현재 탭에서 최대 12시간 유지됩니다.'}</Agree>
   {mode!=='reset'&&!alumni&&school&&<p className="small">후원 알림 메일을 신청할 수 있도록 인증한 학교 주소를 암호화해 이 탭에 로그인 동안만 보관해요.</p>}
   {mode==='reset'&&<Note>보낸 사람은 삼육동행(noreply@sudonghaeng.kr)이에요. 메일이 보이지 않으면 정크 메일함도 확인하세요.</Note>}
   <div className="stack mail-actions">
    <button type="submit" disabled={mode==='reset'&&seconds>0} className="btn main"><Mail aria-hidden="true"/>{mode==='reset'&&seconds?'재요청까지 '+waitLabel(seconds):submitLabel}</button>
    {mode==='login'&&<a className="btn signup-link" href="#verify" onClick={login?undefined:()=>show('signup')}><UserRoundPlus aria-hidden="true"/>회원가입</a>}
    {mode==='reset'&&message&&<div role="status"><MailRecipient address={address} onEdit={editAddress}/><p className="success">{message}</p></div>}
    {mode!=='signup'&&<button className="link" type="button" onClick={()=>show(mode==='reset'?'login':'reset')}>{mode==='reset'?'로그인으로 돌아가기':'비밀번호를 잊으셨나요?'}</button>}
   </div>
  </form>
  {mode==='signup'&&<div className="join-row"><span>이미 가입하셨나요?</span><a className="btn soft" href="#login">로그인</a></div>}</>}
  {busy&&!guard.panel&&!queueSeconds&&<p role="status">{queuedUntil?'인증번호를 다시 요청하고 있어요…':'처리 중입니다…'}</p>}
  {error&&<p role="alert" className="error">{error}</p>}{(mode!=='reset'||challenge)&&message&&<p role="status" className="success">{message}</p>}
  {!useCode&&!challenge&&!resetCode&&<details><summary>이메일 인증이나 비밀번호 재설정 링크가 안 열리나요?</summary>
   <p>직접 요청한 최신 메일의 링크를 길게 누르거나 우클릭해 주소를 복사하세요. <a href="/auth/email" target="_blank" rel="noreferrer">삼육동행 메일 링크 확인 화면</a>에 붙여넣으면 기존 Firebase 링크도 확인할 수 있어요.</p>
   <p>링크는 다른 사람에게 보내지 마세요. 만료됐다면 새 메일을 요청하세요.</p>
  </details>}
 </fieldset>
 {checkingAddress===address&&<NumericEmailDialog address={address} action={submitLabel}
  onCancel={()=>setCheckingAddress('')}
  onEdit={()=>{
   setCheckingAddress('')
   if(token)return editAddress()
   requestAnimationFrame(()=>{emailInput.current?.focus();emailInput.current?.select()})
  }}
  onConfirm={()=>{
   setCheckingAddress('')
   const form=mailForm.current
   if(form?.reportValidity())proceed(form)
  }}/>}
 {busy&&!guard.panel&&queueSeconds>0&&<div className="stack">
  <p role="status">인증번호 요청이 몰려 잠시 기다리고 있어요. 이 화면을 열어 두면 자동으로 다시 요청해요.</p>
  <div className="row">
   <strong role="timer">다음 요청까지 {waitLabel(queueSeconds)}</strong>
   <button className="link" type="button" onClick={cancelQueue}>대기 취소</button>
  </div>
 </div>}
 {guard.panel}</>
}
function GuestEntry(){
 return <section className="box stack guest-entry" aria-labelledby="guest-title">
  <h2 id="guest-title">비회원으로 계속하기</h2>
  <p>가입 없이 후원할 수 있어요. 교통비를 신청하려면 학교 메일과 수윙스로 재학 인증을 마쳐 주세요.</p>
  <div className="account-actions"><a className="btn main" href="#give">비회원으로 후원</a><a className="btn soft" href="#me">비회원 내역 찾기</a></div>
  <p className="small">비회원 내역은 이 브라우저에 저장돼요. 다른 기기에서는 보관한 개인 조회키로 불러올 수 있어요.</p>
 </section>
}
export function Verify({data:d,run,login=false}:Props&{login?:boolean}){
 const done=d.enrollment.state==='approved'||d.enrollment.state==='alumni'
 if(d.mail.verified)return login?<section className="box stack verify">
  <div className="mail-emblem"><ShieldCheck/></div><h2>이미 로그인했어요</h2>
  <p>로그인은 현재 탭에서 최대 12시간 유지돼요. 공용 기기를 사용했다면 마이페이지에서 로그아웃하세요.</p>
  <a className="btn main" href="#me">마이페이지 보기</a>
  {!done&&<a className="btn soft" href="#verify">{d.mail.school?'학적·동문 증빙 확인하기':'동문 증빙 확인하기'}</a>}
 </section>:<div className="stack"><Enrollment data={d} run={run}/><Support contact={d.config.contact}/></div>
 return <div className="stack">
  <section className="box stack verify">
   <div className="mail-emblem"><MailCheck/></div>
   {d.mail.apiKey?<FirebaseForm key={d.mail.apiKey+':'+login+':'+d.mail.pilot} apiKey={d.mail.apiKey} open={d.mail.open} pilot={d.mail.pilot} login={login} run={run}/>:<><h2>지금은 로그인과 회원가입을 이용할 수 없어요</h2><p>운영자가 계정 서비스를 준비하고 있어요.</p></>}
  </section>
  <Support contact={d.config.contact}/>
  <GuestEntry/>
  <section className="box guide">
   <details><summary>졸업한 동문도 가입할 수 있나요?</summary><p>회원가입에서 동문을 선택하고 학교 메일이나 개인 메일로 가입하세요. {alumniGuide}</p><p>인증 후 로그인하고 후원하면 연결된 학생에게 동문 인증 표시가 보여요. 이름과 이메일은 보이지 않습니다. 인증하지 않아도 후원할 수 있어요.</p></details>
   <details><summary>학교 메일은 어디서 만드나요?</summary><p>SU-WINGs의 학생 서비스에서 기타 → 오피스365를 찾아 가입한 뒤 <a href="https://outlook.com/syuin.ac.kr" target="_blank" rel="noreferrer">Outlook</a>에서 메일을 확인하세요.</p></details>
   <details><summary>다른 기기에서도 확인할 수 있나요?</summary><p>가입한 이메일과 삼육동행 비밀번호로 <a href="#login">로그인</a>하면 회원 내역을 확인할 수 있습니다. 로그인은 현재 탭에서 최대 12시간 유지됩니다. 공용 기기에서는 마이페이지의 로그아웃을 이용하세요. 비회원 내역은 별도 조회키로 관리합니다.</p></details>
   <details><summary>재학 인증이 꼭 필요한가요?</summary><p>교통비 신청과 택시 동행에는 학교 메일 인증과 수윙스 재학 확인이 필요합니다. 학적정보조회 → 학적기본 탭에서 학적상태가 ‘재학’인 학생만 참여할 수 있어요. 후원은 가입이나 인증 없이 할 수 있어요.</p></details>
   <details><summary>인증 정보는 어떻게 관리되나요?</summary>
    <p>삼육동행은 이메일의 변환값과 회원 인증 상태를 기록합니다. 재학생은 수윙스 화면에서 학번과 학적상태 두 칸만 잘라 제출합니다. 학번은 변환값으로 보관하고 자동 승인 시 이미지는 저장하지 않습니다.</p>
    <p>{alumniNotice}</p>
    <p>운영자는 동문 졸업 증빙과 판독이 어려운 재학생 증빙을 직접 확인합니다. {photoNotice}</p>
    <p>행사 마감과 이의 처리가 끝나면 운영자가 개인 기록을 삭제합니다. Firebase 계정은 별도로 관리됩니다. 계정 삭제는 운영진에게 요청하세요.</p>
   </details>
  </section>
 </div>
}

export function MailManager({data:d,run}:Props){
 const {manager:m,open}=d.mail
 if(!m)return null
 const base=participantUrl()
 const count=(n?:number)=>n===undefined?'—':n.toLocaleString('ko-KR')+'명'
 const {breakdown,reviewReasons,feedback}=d.enrollment
 const reasons=(Object.keys(reasonLabels) as ReviewReason[])
  .map(key=>({key,label:reasonLabels[key],total:reviewReasons?.[key]??0}))
  .filter(r=>r.total>0).sort((a,b)=>b.total-a.total)
 const requests=reasons.reduce((sum,r)=>sum+r.total,0)
 const save=(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault()
  if(m.connected&&!confirm('연결 설정을 저장하면 사전 인증이 닫힙니다. 키가 바뀌면 기존 회원도 다시 로그인해야 합니다. 계속할까요?'))return
  const f=e.currentTarget,apiKey=new FormData(f).get('apiKey')
  run('mailConnect',{apiKey,rev:m.rev},'프로젝트를 확인했습니다. 준비되면 사전 인증을 열어 주세요.').then(ok=>{if(ok)f.reset()})
 }
 return <section className="box stack member-admin">
  <div className="row"><h2>회원가입과 사전 인증</h2><span className={'tag '+(open?'':'off')}>{open?'접수 중':m.connected||m.preset?'접수 닫힘':'연결 필요'}</span></div>
  <dl className="member-counts">
   <div><dt><MailCheck size={18} aria-hidden="true"/>이메일 확인</dt><dd>{count(m.total)}</dd></div>
   <div><dt><ShieldCheck size={18} aria-hidden="true"/>재학 인증</dt><dd>{count(d.enrollment.approvedStudents)}</dd></div>
   <div><dt><GraduationCap size={18} aria-hidden="true"/>동문 인증</dt><dd>{count(d.enrollment.approvedAlumni)}</dd></div>
  </dl>
  <p className="small">이메일 확인 인원에는 재학·동문 인증을 마친 회원도 포함됩니다.</p>
  {breakdown&&<dl className="member-states" aria-label="회원 인증 세부 현황">
   <div><dt>재학 자동 승인</dt><dd>{count(breakdown.automatic)}</dd></div>
   <div><dt>재학 수동 승인</dt><dd>{count(breakdown.manual)}</dd></div>
   <div><dt>재학 확인 대기</dt><dd>{count(breakdown.studentPending)}</dd></div>
   <div><dt>동문 확인 대기</dt><dd>{count(breakdown.alumniPending)}</dd></div>
   <div><dt>증빙 미제출</dt><dd>{count(breakdown.unsubmitted)}</dd></div>
   <div><dt>재제출 요청</dt><dd>{count(breakdown.rejected)}</dd></div>
   {breakdown.legacy>0&&<div><dt>이전 방식 인증</dt><dd>{count(breakdown.legacy)}</dd></div>}
  </dl>}
  {feedback&&<details>
   <summary>오늘 재학 인증 오류<span className="small">
    감지 {feedback.reduce((n,f)=>n+f.failures,0).toLocaleString('ko-KR')}건 · 신고 {feedback.reduce((n,f)=>n+f.reports,0).toLocaleString('ko-KR')}건
   </span></summary>
   <table className="member-feedback" aria-label="오늘 재학 인증 오류 유형별 발생 및 신고 건수">
    <thead><tr><th scope="col">유형</th><th scope="col">자동 감지</th><th scope="col">직접 신고</th></tr></thead>
    <tbody>{feedback.map(({reason,failures,reports})=><tr key={reason}>
     <th scope="row">{failureLabels[reason]}</th>
     <td>{failures.toLocaleString('ko-KR')}</td><td>{reports.toLocaleString('ko-KR')}</td>
    </tr>)}</tbody>
   </table>
   <p className="small">한국 시간 자정부터 수신한 건수예요. 같은 문제가 양쪽에 잡힐 수 있고, 반복 전송은 제한됩니다. 신고에는 사진과 연락처가 없으며 수동 검토는 별도로 접수됩니다.</p>
  </details>}
  {requests===0&&breakdown&&breakdown.manual>0&&<p className="small">기존 수동 승인 건에는 판독 사유 기록이 없습니다. 새로 접수되는 수윙스 검토 요청부터 사유별 건수를 표시합니다.</p>}
  {requests>0&&<details>
   <summary>수윙스 수동 검토 사유<span className="small">누적 {requests.toLocaleString('ko-KR')}건</span></summary>
   <dl className="member-states member-reasons">
    {reasons.map(({key,label,total})=><div key={key}><dt>{label}</dt><dd>{total.toLocaleString('ko-KR')}건</dd></div>)}
   </dl>
   <p className="small">사유 기록을 시작한 뒤 접수된 요청만 집계합니다. 재제출 후 다시 검토가 필요하면 별도로 셉니다.</p>
  </details>}
  {m.capacity&&<MailCapacity key={m.capacity.limit+'-'+m.capacity.until} usage={m.capacity} run={run}/>}
  {m.legacy&&<Note>이전 발송 설정은 비활성 상태입니다. Firebase를 연결하거나 기존 설정을 삭제해 주세요.</Note>}
  {m.preset&&<button type="button" className="btn main" onClick={()=>run('mailToggle',{rev:m.rev,open:true},'기본 프로젝트에 연결하고 사전 인증을 열었습니다.')}>기본 프로젝트 연결 후 사전 인증 열기</button>}
  {m.connected&&<div className="row member-access">
   <p className="small">접수를 닫으면 새 가입과 인증 제출이 중단됩니다. 기존 회원은 계속 로그인하고 비밀번호를 재설정할 수 있습니다.</p>
   <button type="button" className={'btn '+(open?'soft':'main')} onClick={()=>{
    if(open&&!confirm('회원가입과 사전 인증 접수를 닫을까요? 기존 회원은 계속 로그인할 수 있습니다.'))return
    run('mailToggle',{rev:m.rev,open:!open},open?'사전 인증을 닫았습니다.':'사전 인증을 열었습니다.')
   }}>{open?'사전 인증 닫기':'사전 인증 열기'}</button>
  </div>}
  <div className="links">
   <a className="link" href={base+'#verify'} target="_blank" rel="noreferrer">가입·인증 화면 보기</a>
   <a className="link" href={base+'#login'} target="_blank" rel="noreferrer">로그인 화면 보기</a>
  </div>
  <details key={m.rev} open={!m.connected&&!m.preset}>
   <summary>{m.connected?'Firebase 연결 설정':'Firebase 직접 연결하기'}{m.connected&&<span className="small">{m.project}</span>}</summary>
   <div className="stack">
    <p className="small"><a className="mail-doc" href="https://console.firebase.google.com/" target="_blank" rel="noreferrer">Firebase 콘솔</a>에서 이메일·비밀번호 로그인을 활성화한 뒤 웹 앱의 공개 <b>apiKey</b>만 입력하세요. 서비스 계정과 비공개 키는 입력하지 마세요.</p>
    <form onSubmit={save} className="stack" autoComplete="off">
     <Field label="Firebase 웹 API 키"><input name="apiKey" autoComplete="off" spellCheck={false} placeholder="웹 앱 구성의 apiKey" required maxLength={60}/></Field>
     <button type="submit" className="btn main"><KeyRound aria-hidden="true"/>프로젝트 확인 후 연결</button>
    </form>
    {(m.connected||m.legacy)&&<button type="button" className="link danger" onClick={()=>{if(confirm('연결을 해제하면 회원가입과 기존 회원 로그인이 모두 중단됩니다. Firebase 계정과 완료된 인증은 유지됩니다. 연결을 해제할까요?'))run('mailDisconnect',{rev:m.rev},'연결 설정을 삭제했습니다.')}}>연결 해제</button>}
   </div>
  </details>
 </section>
}

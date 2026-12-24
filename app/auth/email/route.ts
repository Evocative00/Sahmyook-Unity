import {emailActionProject} from '../../mail-server'
import {publicSiteUrl} from '../../site.mjs'

export const dynamic='force-dynamic'

// Keep action links out of the application shell, analytics, and client storage.
// Neither fetching this page nor running its script redeems a code.
async function page(head:boolean){
 const project=await emailActionProject().catch(()=>null)
 const nonce=crypto.randomUUID().replaceAll('-','')
 const headers={
  'Content-Type':'text/html; charset=utf-8',
  'Cache-Control':'private, no-store',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
  'X-Robots-Tag':'noindex, nofollow, noarchive',
  'Cross-Origin-Opener-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'; img-src 'self'; connect-src https://identitytoolkit.googleapis.com; style-src 'nonce-"+nonce+"'; script-src 'nonce-"+nonce+"'"
 }
 // Only a validated public project ID and web API key can reach this template.
 const body=String.raw`<!doctype html><html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>이메일 인증 및 비밀번호 재설정 | 삼육동행</title>
<link rel="icon" href="/favicon.svg">
<style nonce="${nonce}">
*{box-sizing:border-box}
html{scroll-padding-top:74px}
body{margin:0;background:#f2f4f6;color:#191f28;font:16px/1.6 Pretendard,"Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif;letter-spacing:-.02em;word-break:keep-all;overflow-wrap:anywhere}
main{width:min(92%,460px);margin:clamp(30px,11vh,112px) auto 32px}
header{position:sticky;top:0;z-index:1;background:#f2f4f6;display:flex;align-items:center;justify-content:space-between;padding:8px 4px 14px}
header a{display:flex;align-items:center;gap:8px;font-size:21px;font-weight:750;color:inherit}
header .emergency-call{justify-content:center;gap:5px;min-width:44px;height:44px;padding:0 12px;border-radius:12px;background:#fdecee;color:#d22030;font-size:16px;font-weight:700}
section{padding:clamp(22px,6vw,36px);background:white;border-radius:24px;box-shadow:0 6px 28px #17365a08}
.intro{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
strong{font-size:14px;font-weight:700;color:#155dbb;background:#e8f3ff;padding:4px 10px;border-radius:8px}
.intro img{object-fit:contain;margin:-10px 0 0}
h1{font-size:clamp(22px,5vw,26px);line-height:1.4;margin:0 0 10px;letter-spacing:-.04em}
p{margin:0 0 22px;color:#4e5968}
button,input{font:inherit;letter-spacing:inherit;display:block;width:100%;border-radius:13px}
button,.primary{display:block;border:0;cursor:pointer;background:#1b64da;color:white;font-weight:700;text-align:center;padding:14px;border-radius:14px}
button:hover,.primary:hover{background:#1155bc}
button:disabled{opacity:.65;cursor:wait}
a{text-decoration:none}
#login:not(.primary){display:block;padding-top:16px;text-align:center;color:#1b64da;font-size:15px;font-weight:600}
label{display:block;font-size:15px;font-weight:650}
input{border:1px solid #b3becc;padding:12px 14px;margin:7px 0 16px;background:white;color:inherit}
:focus-visible{outline:3px solid #3182f6;outline-offset:3px}
#error{font-size:15px;color:#b91c1c;margin:0 0 14px}
small{display:block;text-align:center;color:#59677a;font-size:14px;margin:18px 0}
[hidden],#error:empty,#login[hidden]{display:none}
@media(max-height:660px){main{margin-top:18px}}
</style></head><body><main>
<header><a href="/"><img width="36" height="36" alt="" src="/syu.png">삼육동행</a><a class="emergency-call" href="tel:112" aria-label="112 긴급 전화 걸기"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"/></svg>112</a></header>
<section aria-labelledby="title">
<div class="intro"><strong id="badge">계정 확인</strong><img width="76" height="76" alt="" src="/suya.png"></div>
<div role="status" aria-live="polite" aria-atomic="true"><h1 id="title">이메일 확인 준비 중</h1><p id="message">잠시만 기다려 주세요.</p></div>
<noscript>자바스크립트를 켠 뒤 메일 링크를 다시 열어 주세요.</noscript>
<div id="manual" hidden>
 <label for="link">메일에서 복사한 링크</label>
 <input id="link" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="16384" placeholder="링크를 여기에 붙여넣으세요">
 <button id="prepare" type="button">링크 확인</button>
</div>
<button id="confirm" type="button" hidden>이메일 인증하기</button>
<form id="reset" method="post" hidden>
 <label for="password">새 비밀번호</label>
 <input id="password" autocomplete="new-password" type="password" minlength="8" maxlength="256" placeholder="8자 이상" required>
 <label for="repeat">새 비밀번호 확인</label>
 <input id="repeat" autocomplete="new-password" type="password" minlength="8" maxlength="256" placeholder="한 번 더 입력해 주세요" required>
 <p id="error" role="alert"></p>
 <button id="save" type="submit">비밀번호 변경하기</button>
</form>
<a id="login" href="/#login">삼육동행 로그인</a>
</section>
<small>직접 요청한 메일만 확인하세요.<br>인증 링크는 다른 사람에게 보내지 마세요.</small>
</main>
<script nonce="${nonce}">
(()=>{
 const project=${JSON.stringify(project)}
 const params=new URLSearchParams(location.search)
 history.replaceState(null,'','/auth/email')
 const byId=id=>document.getElementById(id)
 const button=byId('confirm'), manual=byId('manual'), form=byId('reset'), login=byId('login')
 const password=byId('password'), repeat=byId('repeat'), error=byId('error'), save=byId('save')
 function show(heading,detail,label){
  byId('title').textContent=heading
  byId('message').textContent=detail
  button.hidden=!label
  button.disabled=false
  if(label)button.textContent=label
  login.className=label||!form.hidden||!manual.hidden?'':'primary'
 }
 function invalid(reset=false){
  form.reset()
  form.hidden=true
  show('링크를 다시 확인해 주세요',reset
   ?'이미 사용했거나 만료된 링크일 수 있어요. 로그인 화면에서 비밀번호 재설정 메일을 다시 요청해 주세요.'
   :'이미 이메일을 확인했다면 로그인하세요. 인증 전이라면 로그인 후 인증 메일을 다시 받아 가장 최근 링크를 열어 주세요.')
 }
 if(!project){
  show('인증 서비스 연결 대기 중','잠시 후 메일에서 링크를 다시 열어 주세요. 계속되면 운영자에게 알려 주세요.')
  return
 }
 const hosted='https://'+project.project+'.firebaseapp.com'
 const own=${JSON.stringify(new URL(publicSiteUrl).origin)}
 function valid(p){
  const code=p.get('oobCode')
  return code&&code.length<=1024&&!/\s/.test(code)&&p.getAll('oobCode').length===1&&p.getAll('mode').length===1&&!p.has('tenantId')
 }
 // Inspect pasted URLs locally. Never navigate to a supplied link or continueUrl.
 function readLink(raw){
  if(!raw||raw.length>16384)return null
  let url=new URL(raw)
  const secure=u=>u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash
  if(!secure(url))return null
  if(url.hostname.endsWith('.safelinks.protection.outlook.com')&&url.searchParams.getAll('url').length===1){
   url=new URL(url.searchParams.get('url'))
  }
  if(!secure(url))return null
  if(!(url.origin===hosted&&url.pathname==='/__/auth/action')&&
     !(url.origin===own&&url.pathname==='/auth/email'))return null
  const p=url.searchParams
  return valid(p)&&['verifyEmail','resetPassword'].includes(p.get('mode'))?p:null
 }
 if(!params.size){
  const input=byId('link')
  manual.hidden=false
  show('메일 링크로 인증하기','메일의 링크가 열리지 않을 때만 사용하세요. 가장 최근에 받은 삼육동행 인증 또는 비밀번호 재설정 링크를 복사해 주세요.')
  byId('prepare').onclick=()=>{
   const raw=input.value.trim()
   input.value=''
   let parsed
   try{parsed=readLink(raw)}catch{}
   if(!parsed){
    show('링크를 다시 확인해 주세요','삼육동행 메일의 링크를 길게 누르거나 우클릭해 링크 주소 전체를 복사하세요.')
    input.focus()
    return
   }
   manual.hidden=true
   prepare(parsed)
   ;(form.hidden?button:password).focus()
  }
  return
 }
 // A return from Firebase's default handler is navigation, never proof of success.
 if(params.size===1&&['verifyEmail','resetPassword'].includes(params.get('return'))){
  if(params.get('return')==='verifyEmail'){
   show('삼육동행에서 계속하기','이메일 확인을 마쳤다면 가입하던 탭에서 ‘메일 확인 후 계속하기’를 누르세요. 탭을 닫았다면 다시 로그인하세요.')
  }else{
   show('삼육동행 로그인','비밀번호를 변경했다면 새 비밀번호로 로그인해 주세요.')
  }
  return
 }
 prepare(params)
 function prepare(p){
  const code=p.get('oobCode'), mode=p.get('mode')
  const reset=mode==='resetPassword'
  if(!valid(p)){invalid(reset);return}
  if(!reset&&mode!=='verifyEmail'){
   // The project-wide action URL also receives less common recovery flows.
   if(!['recoverEmail','verifyAndChangeEmail','revertSecondFactorAddition'].includes(mode)){invalid();return}
   show('계정 변경 확인','직접 요청한 변경이라면 Firebase 보안 화면에서 계속하세요.','Firebase에서 계속하기')
   button.onclick=()=>{
    const dest=new URL(hosted+'/__/auth/action')
    dest.search=new URLSearchParams({mode,oobCode:code,apiKey:project.apiKey,lang:'ko'}).toString()
    location.replace(dest.href)
   }
   return
  }
  async function firebase(action,newPassword){
   const res=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:'+action+'?key='+encodeURIComponent(project.apiKey),{
    method:'POST',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',
    signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json','X-Firebase-Locale':'ko'},
    body:JSON.stringify({oobCode:code,newPassword})
   })
   const data=await res.json()
   if(!res.ok)throw new Error(String(data.error?.message||'').split(/[ :]/)[0])
   return data
  }
  const expired=err=>['INVALID_OOB_CODE','EXPIRED_OOB_CODE','USER_NOT_FOUND','USER_DISABLED'].includes(err.message)
  // Without newPassword the Firebase resetPassword endpoint only checks the
  // action type and address. Never infer eligibility from this result.
  async function check(expected){
   const info=await firebase('resetPassword')
   if(info.requestType!==expected||typeof info.email!=='string'||!/^\S+@[^@\s]+$/.test(info.email))
    throw Error('INVALID_OOB_CODE')
   return info.email.toLowerCase()
  }
  if(reset){
   form.hidden=false
   byId('badge').textContent='비밀번호 재설정'
   show('새 비밀번호를 정해 주세요','삼육동행에서만 사용할 비밀번호를 입력하세요. 학교 계정의 비밀번호는 바뀌지 않아요.')
   form.onsubmit=async event=>{
    event.preventDefault()
    if(form.hidden||save.disabled)return
    error.textContent=''
    const next=password.value
    if(next.length<8||next.length>256){
     error.textContent='비밀번호는 8자 이상 256자 이하로 입력해 주세요.'
     password.focus()
     return
    }
    if(next!==repeat.value){
     error.textContent='두 비밀번호가 달라요. 다시 확인해 주세요.'
     repeat.focus()
     return
    }
    password.disabled=repeat.disabled=save.disabled=true
    save.textContent='변경 중…'
    try{
     await check('PASSWORD_RESET')
     await firebase('resetPassword',next)
     form.reset()
     form.hidden=true
     show('비밀번호 변경 완료','새 비밀번호로 삼육동행에 로그인해 주세요.')
    }catch(err){
     if(expired(err)){invalid(true);return}
     if(['WEAK_PASSWORD','PASSWORD_DOES_NOT_MEET_REQUIREMENTS'].includes(err.message)){
      form.reset()
      error.textContent='더 긴 비밀번호에 영문 대소문자, 숫자, 특수문자를 섞어 다시 입력해 주세요.'
     }else{
      error.textContent='변경 결과를 확인하지 못했어요. 잠시 후 다시 시도하거나 새 비밀번호로 로그인해 보세요.'
     }
    }finally{
     password.disabled=repeat.disabled=save.disabled=false
     save.textContent='비밀번호 변경하기'
    }
   }
   return
  }
  byId('badge').textContent='회원가입'
  show('이메일을 인증해 주세요','직접 삼육동행에 가입하셨다면 아래 버튼을 눌러 이메일 인증을 마쳐 주세요.','이메일 인증하기')
  button.onclick=async()=>{
   if(button.disabled||button.hidden)return
   button.disabled=true
   button.textContent='확인 중…'
   try{
    const address=await check('VERIFY_EMAIL')
    await firebase('update')
    const school=/^[a-z0-9][a-z0-9._-]{0,63}@syuin\.ac\.kr$/.test(address)
    const next=school?'교통비를 신청하려면 수윙스 재학 인증도 마쳐 주세요.':'동문 인증을 원하시면 졸업증명서를 제출해 주세요.'
    show(school?'학교 이메일 확인 완료':'이메일 확인 완료','가입하던 탭에서 ‘메일 확인 후 계속하기’를 누르세요. 탭을 닫았다면 다시 로그인하세요. '+next)
   }catch(err){
    if(expired(err))invalid()
    else show('확인 결과를 받지 못했어요','잠시 후 다시 시도해 주세요. 이미 인증을 마쳤다면 아래에서 로그인하세요.','다시 확인하기')
   }
  }
 }
})()
</script></body></html>`
 return new Response(head?null:body,{status:project?200:503,headers})
}
export const GET=()=>page(false)
export const HEAD=()=>page(true)

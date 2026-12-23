import {emailActionProject} from '../../mail-server'

export const dynamic='force-dynamic'

// Link previewers and email scanners can visit this page. Only an explicit
// confirmation in the browser applies the code directly at Firebase.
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
 // provider() accepts a strictly validated project ID and public web key only.
 const body=`<!doctype html><html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>학교 이메일 확인 | 삼육동행</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;background:#f4f7fb;color:#102d55;font:16px/1.65 system-ui,sans-serif;word-break:keep-all}
main{width:min(92%,440px);margin:clamp(32px,12vh,130px) auto}
header{display:flex;align-items:center;justify-content:center;gap:10px;font-size:21px;font-weight:750;margin-bottom:22px}
section{padding:clamp(21px,5vw,34px);background:white;border-radius:22px;border:1px solid #dce5ef;box-shadow:0 12px 36px #17365a0a}
h1{font-size:24px;line-height:1.4;margin:8px 0 12px}p{margin:0 0 22px;color:#455b74}
button,a{font:inherit;font-weight:700;display:block;width:100%;border-radius:11px;padding:12px;text-decoration:none;text-align:center}
button{border:0;cursor:pointer;color:#fff;background:#11539a}button:disabled{opacity:.7}a{color:#12539a;margin-top:8px}
small{color:#56697e;font-size:14px;display:block;text-align:center;margin:16px}strong{color:#087361;font-size:14px}
label{display:block;font-size:14px;font-weight:700}input{display:block;width:100%;min-width:0;font:inherit;border:1px solid #94a8bf;border-radius:10px;padding:11px 12px;margin:6px 0 14px}
[hidden]{display:none}
</style></head><body><main>
<header><img width="38" height="38" alt="" src="/syu.png">삼육동행</header>
<section><strong>삼육대학교 학생 이메일</strong>
<div role="status" aria-live="polite"><h1 id="title">이메일 확인 준비 중</h1><p id="message">잠시만 기다려 주세요.</p></div>
<noscript>자바스크립트를 켠 뒤 메일 링크를 다시 열어 주세요.</noscript>
<div id="manual" hidden>
<label for="link">메일에서 복사한 링크</label>
<input id="link" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="16384" placeholder="링크를 여기에 붙여넣으세요">
<button id="prepare" type="button">링크 확인</button></div>
<button id="confirm" type="button" hidden>학교 이메일 확인하기</button>
<a href="/#login">삼육동행 로그인</a></section>
<small>직접 요청한 메일만 확인하세요.<br>인증 링크는 다른 사람에게 보내지 마세요.</small></main>
<script nonce="${nonce}">
(()=>{
 const project=${JSON.stringify(project)}
 const params=new URLSearchParams(location.search)
 history.replaceState(null,'','/auth/email')
 const title=document.getElementById('title'), message=document.getElementById('message'), button=document.getElementById('confirm')
 function show(heading,detail,label){
  title.textContent=heading;message.textContent=detail
  button.hidden=!label;button.disabled=false
  if(label)button.textContent=label
 }
 const invalid=()=>show('링크를 다시 확인해 주세요','이미 확인했으면 로그인하세요. 아직 인증 전이면 로그인한 뒤 인증 메일 다시 받기를 누르고 가장 최근 메일을 열어 주세요.')
 if(!project){show('인증 서비스 연결 대기 중','잠시 후 메일에서 링크를 다시 열어 주세요. 계속되면 운영자에게 알려 주세요.');return}
 const hosted='https://'+project.project+'.firebaseapp.com'
 function valid(p){
  const code=p.get('oobCode')
  return code&&code.length<=1024&&!/\\s/.test(code)&&p.getAll('oobCode').length===1&&p.getAll('mode').length===1
 }
 // Never navigate to or fetch the pasted URL, including Outlook Safe Links.
 function readLink(raw){
  if(!raw||raw.length>16384)return null
  let url=new URL(raw)
  const secure=u=>u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash
  if(!secure(url))return null
  if(url.hostname.endsWith('.safelinks.protection.outlook.com')&&url.searchParams.getAll('url').length===1){
   url=new URL(url.searchParams.get('url'))
  }
  if(!secure(url)||url.origin!==hosted||url.pathname!=='/__/auth/action')return null
  const p=url.searchParams
  return valid(p)&&['verifyEmail','resetPassword'].includes(p.get('mode'))?p:null
 }
 if(!params.size){
  const manual=document.getElementById('manual'), input=document.getElementById('link')
  manual.hidden=false
  show('메일 링크로 인증하기','Outlook에서 가장 최근에 요청한 삼육동행 인증 또는 비밀번호 재설정 링크를 복사해 주세요. 이 화면에서만 붙여넣으세요.')
  document.getElementById('prepare').onclick=()=>{
   const raw=input.value.trim()
   input.value=''
   let parsed
   try{parsed=readLink(raw)}catch{}
   if(!parsed){show('링크를 다시 확인해 주세요','삼육동행 메일의 링크를 길게 누르거나 우클릭해 링크 주소 전체를 복사하세요.');return}
   manual.hidden=true
   prepare(parsed)
  }
  return
 }
 prepare(params)
 function prepare(params){
 const code=params.get('oobCode'), mode=params.get('mode')
 if(!valid(params)){invalid();return}
 if(mode!=='verifyEmail'){
  // The action URL setting also covers password reset and account recovery.
  // Restore the trusted Firebase hosted page, never an incoming continueUrl.
  if(!['resetPassword','recoverEmail','verifyAndChangeEmail','revertSecondFactorAddition'].includes(mode)){invalid();return}
  const reset=mode==='resetPassword'
  show(reset?'비밀번호 재설정':'계정 변경 확인','Firebase의 보안 화면에서 계속합니다.','Firebase에서 계속하기')
  button.onclick=()=>{
   const dest=new URL(hosted+'/__/auth/action')
   dest.search=new URLSearchParams({mode,oobCode:code,apiKey:project.apiKey,lang:'ko'}).toString()
   location.replace(dest.href)
  }
  return
 }
 async function firebase(action){
  const res=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:'+action+'?key='+encodeURIComponent(project.apiKey),{
   method:'POST',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',
   signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json'},body:JSON.stringify({oobCode:code})
  })
  const data=await res.json()
  if(!res.ok)throw new Error(String(data.error?.message||'').split(' ')[0])
  return data
 }
 show('학교 메일이 맞나요?','삼육동행에 직접 가입하셨다면 아래 버튼을 눌러 이메일 인증을 마쳐 주세요.','학교 이메일 확인하기')
 button.onclick=async()=>{
  if(button.disabled||button.hidden)return
  button.disabled=true;button.textContent='확인 중…'
  try{
   // Firebase checkActionCode uses resetPassword without a newPassword.
   // It only inspects the code type. It never changes the password.
   const info=await firebase('resetPassword')
   if(info.requestType!=='VERIFY_EMAIL'||!String(info.email||'').toLowerCase().endsWith('@syuin.ac.kr')){invalid();return}
   await firebase('update')
   show('학교 이메일 확인 완료','가입하던 화면에서 ‘메일 확인 후 계속하기’를 누르세요. 그 화면을 닫았다면 아래에서 로그인하세요. 교통비를 지원받으려면 로그인 후 수윙스 학적정보조회 화면을 제출해 주세요.')
  }catch(err){
   if(['INVALID_OOB_CODE','EXPIRED_OOB_CODE','USER_NOT_FOUND'].includes(err.message))invalid()
   else show('인증을 마치지 못했어요','잠시 후 다시 시도하세요. 이미 인증을 마쳤다면 아래에서 로그인하세요.','다시 확인하기')
  }
 }
 }
})()
</script></body></html>`
 return new Response(head?null:body,{status:project?200:503,headers})
}
export const GET=()=>page(false)
export const HEAD=()=>page(true)

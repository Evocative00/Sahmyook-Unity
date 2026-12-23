// The browser keeps only the current tab's expiring session. The user's
// password and Firebase tokens are never saved by the application.
type Login={session:string;expiresAt:number;masked:string}
const key='samyook.student.v1'
export function currentLogin():Login|null{
 try{
  const data=JSON.parse(sessionStorage.getItem(key)||'null')
  if(data&&/^[0-9a-f]{64}$/.test(data.session)&&Number.isSafeInteger(data.expiresAt))return data
 }catch{/* Storage may be disabled for anonymous visitors. */}
 return null
}
export function rememberLogin(data:Login){
 try{
  const {session,expiresAt,masked}=data
  sessionStorage.setItem(key,JSON.stringify({session,expiresAt,masked}))
  if(currentLogin()?.session!==session)throw Error()
 }catch{throw Error('로그인을 유지할 수 없습니다. 브라우저에서 탭 저장소를 허용해 주세요.')}
}
export function forgetLogin(){
 try{sessionStorage.removeItem(key)}catch{/* Nothing is sent without a session. */}
}
export function loginHeaders(s:Login):Record<string,string>{
 return {'x-ride-session':s.session}
}
export function revokeLogin(s:Login){
 return fetch('/api',{method:'POST',headers:{'Content-Type':'application/json','X-Ride':'1',...loginHeaders(s)},body:JSON.stringify({action:'studentLogout'}),cache:'no-store',keepalive:true,signal:AbortSignal.timeout(8000)})
}

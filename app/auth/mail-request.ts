export type PilotRequest={requestType:'VERIFY_EMAIL';idToken:string}|{requestType:'PASSWORD_RESET';email:string}
export type MailChallenge={request:PilotRequest;id:string;expires:number;mistakes:number}

export class MailRequestError extends Error {
 readonly status:number
 readonly retryAt:number
 readonly retryBurst:boolean
 constructor(message:string,status:number,retryAt=0,retryBurst=false){
  super(message)
  this.status=status
  this.retryAt=retryAt
  this.retryBurst=retryBurst
 }
}

export async function requestPilot(request:PilotRequest,answer?:{challengeId:string;code:string}){
 const res=await fetch(answer?'/api/auth-mail/confirm':'/api/auth-mail',{
  method:'POST',credentials:'omit',referrerPolicy:'same-origin',redirect:'error',
  headers:{'Content-Type':'application/json'},body:JSON.stringify({...request,...answer}),signal:AbortSignal.timeout(50000)
 }).catch(()=>null)
 const result=await res?.json().catch(()=>null) as {ok?:boolean;retryBurst?:boolean;challengeId?:string;oobCode?:string;expiresAt?:number}|null|undefined
 const status=res?.status||0
 if(status===429){
  const seconds=Number(res?.headers.get('retry-after'))
  const retryAt=Date.now()+(Number.isInteger(seconds)&&seconds>0?Math.min(seconds,86400):60)*1000
  // An ordinary 429 can come from the provider *after* a send attempt. Only our
  // pre-send burst refusal explicitly guarantees that no email was requested.
  const retryBurst=!answer&&seconds===2&&result?.ok===false&&result.retryBurst===true
  const message=answer?'번호 확인 요청이 많아요. 잠시 후 다시 입력해 주세요.':
   retryBurst?'인증번호 요청이 계속 몰리고 있어요. 잠시 후 다시 요청하거나 ‘Firebase 링크’를 선택해 주세요.':
   '인증번호 발송이 제한됐어요. 표시된 시간이 지나면 다시 요청하거나 지금 ‘Firebase 링크’를 선택해 주세요.'
  throw new MailRequestError(message,status,retryAt,retryBurst)
 }
 if(answer&&status===400)throw new MailRequestError('인증번호가 틀렸거나 만료됐어요. 최근에 받은 번호를 확인하거나 새 번호를 받아 주세요.',status)
 if(status===401||status===403)throw new MailRequestError('인증을 계속할 수 없어요. 다시 로그인하거나 Firebase 링크를 이용해 주세요.',status)
 if(status===404)throw new MailRequestError('발송 방식이 바뀌었어요. Firebase 링크를 선택하거나 새로고침해 주세요.',status)
 if(!res?.ok||result?.ok!==true){
  const message=request.requestType==='VERIFY_EMAIL'?'인증 결과를 확인하지 못했어요. 다시 로그인해 보시고 인증 전이면 새 번호나 Firebase 링크를 받아 주세요.':'비밀번호 재설정을 계속할 수 없어요. 가입한 주소를 확인하고 새 번호나 Firebase 링크를 받아 주세요.'
  throw new MailRequestError(answer?message:'발송 결과를 확인하지 못했어요. 새 번호를 요청하거나 Firebase 링크를 선택해 주세요.',status)
 }
 // Use the server clock when available. Phone clocks can be several minutes off.
 const serverTime=Date.parse(res.headers.get('date')||'')
 const remaining=(result.expiresAt??NaN)-(Number.isFinite(serverTime)?serverTime:Date.now())
 return {...result,expires:Date.now()+Math.max(0,Math.min(Number.isFinite(remaining)?remaining:300_000,300_000))}
}

function waitForRetry(ms:number,signal:AbortSignal){
 return new Promise<void>((resolve,reject)=>{
  signal.throwIfAborted()
  const cancel=()=>{clearTimeout(timer);reject(signal.reason)}
  const timer=setTimeout(()=>{
   signal.removeEventListener('abort',cancel)
   resolve()
  },ms)
  signal.addEventListener('abort',cancel,{once:true})
 })
}

// Only the number request is repeated. Sign-up, code confirmation, and
// user-selected Firebase delivery never enter the loop.
export async function requestSchoolCode(request:PilotRequest,signal:AbortSignal,onWait:(until:number)=>void){
 const deadline=Date.now()+45_000
 for(let attempt=0; ;attempt++){
  signal.throwIfAborted()
  try{
   return await requestPilot(request)
  }catch(error){
   if(!(error instanceof MailRequestError&&error.retryBurst)||attempt>=3)throw error
   signal.throwIfAborted()
   // Honor Retry-After and spread out clients that arrived at the same time.
   const until=error.retryAt+Math.floor(Math.random()*4000*2**attempt)
   if(until>deadline)throw error
   onWait(until)
   await waitForRetry(Math.max(0,until-Date.now()),signal)
   // A suspended tab may wake up much later. Don't issue a stale request.
   if(Date.now()>deadline)throw error
  }
 }
}

import {currentLogin,loginHeaders} from './student-session'

export const failureLabels={
 file:'파일 열기',layout:'학적기본 표 찾기',recognition:'글자 인식',
 mismatch:'학번 불일치',submit:'인증 제출',other:'기타'
} as const
export type FailureReason=keyof typeof failureLabels
export type FeedbackCount={reason:FailureReason;failures:number;reports:number}

// Independent of the form's run() callback: never refresh, retry, or sign out
// on a failed diagnostic request. Do not transmit file details or error text.
export async function sendEnrollmentFeedback(reason:FailureReason,report:boolean):Promise<boolean>{
 const login=currentLogin()
 if(!login)return false
 try{
  const response=await fetch('/api',{
   method:'POST',headers:{...loginHeaders(login),'Content-Type':'application/json','X-Ride':'1'},
   body:JSON.stringify({action:'enrollmentFeedback',reason,report}),
   cache:'no-store',redirect:'error',signal:AbortSignal.timeout(7000)
  })
  return response.ok&&(await response.json() as {ok?:boolean}).ok===true
 }catch{return false}
}

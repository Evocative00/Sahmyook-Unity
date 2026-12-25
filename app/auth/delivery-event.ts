import {createHmac,timingSafeEqual} from 'node:crypto'

// The response body (including whitespace) is signed by Resend via Svix.
// Never log it. It can include the recipient, the subject and SMTP diagnostics.
export function signedByResend(headers:Headers,body:Uint8Array,secret:string){
 const id=headers.get('svix-id'),time=headers.get('svix-timestamp'),signature=headers.get('svix-signature')
 if(!id||id.length>200||!time||!/^\d{10}$/.test(time)||Math.abs(Math.floor(Date.now()/1000)-Number(time))>300||
    !signature||signature.length>1024||!/^whsec_[A-Za-z0-9+/=_-]{20,128}$/.test(secret))return false
 const key=Buffer.from(secret.slice(6),'base64')
 if(key.length<16)return false
 const expected=createHmac('sha256',key).update(id+'.'+time+'.').update(body).digest()
 return signature.split(/\s+/).some(part=>{
  if(!/^v1,[A-Za-z0-9+/]{43}=$/.test(part))return false
  const signature=Buffer.from(part.slice(3),'base64')
  return signature.length===expected.length&&timingSafeEqual(expected,signature)
 })
}

// Prefer specific SMTP diagnostics over an undifferentiated permanent bounce.
// A server can accept a message and bounce it later. Suppression must not
// overwrite the original SMTP reason. Keep persisted values stable.
export const outcome={
 pending:0,delivered:1,request:2,quota:3,failed:4,suppressed:5,bounce:6,
 temporary:7,policy:8,full:9,unknownRecipient:10,permanent:11
} as const
export const stopResend=[outcome.unknownRecipient,outcome.permanent,outcome.suppressed] as readonly number[]
export const failureLabel:Record<number,string>={
 [outcome.request]:'발송 요청 확인 실패',
 [outcome.quota]:'Resend 발송 한도 초과',
 [outcome.failed]:'메일 발송 실패',
 [outcome.suppressed]:'Resend 발송 차단',
 [outcome.bounce]:'기타 반송',
 [outcome.temporary]:'수신 서버 일시 오류',
 [outcome.policy]:'수신 정책에 따른 거부',
 [outcome.full]:'메일함 용량 초과',
 [outcome.unknownRecipient]:'받는 주소를 찾을 수 없음',
 [outcome.permanent]:'영구 반송'
}
type Event={
 type?:string
 data?:{email_id?:string;bounce?:{message?:string;diagnosticCode?:unknown;type?:string;subType?:string};failed?:{reason?:string}}
}
export function eventOutcome({type,data}:Event){
 if(type==='email.delivered')return outcome.delivered
 if(type==='email.suppressed')return outcome.suppressed
 if(type==='email.failed')return /quota|rate_limit/i.test(data?.failed?.reason||'')?outcome.quota:outcome.failed
 if(type!=='email.bounced')return null
 const bounce=data?.bounce
 if(bounce?.subType==='Suppressed'||bounce?.subType==='OnAccountSuppressionList')return outcome.suppressed
 // Exchange can return a precise address lookup failure in diagnosticCode
 // even when Resend's summary only says the bounce lacks a recipient.
 const codes=bounce?.diagnosticCode
 const diagnostic=[bounce?.message,...(Array.isArray(codes)?codes:[codes])].filter(s=>typeof s==='string').join(' ')
 if(/\b5\.1\.(?:1|10)\b|RecipientNotFound|user unknown|no such user|recipient (?:not found|does not exist)/i.test(diagnostic)||
    bounce?.subType==='NoEmail')return outcome.unknownRecipient
 if(/\b[45]\.2\.2\b|mailbox (?:is )?full/i.test(diagnostic)||bounce?.subType==='MailboxFull')return outcome.full
 if(/\b5\.7\.\d+\b/i.test(diagnostic)||bounce?.subType==='ContentRejected')return outcome.policy
 if(bounce?.type==='Temporary'||bounce?.type==='Transient'||/\b4\.\d+\.\d+\b/.test(diagnostic))return outcome.temporary
 return bounce?.type==='Permanent'?outcome.permanent:outcome.bounce
}

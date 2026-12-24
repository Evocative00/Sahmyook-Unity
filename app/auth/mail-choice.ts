import type {MailState,MemberKind} from '../data'

export type Mode='signup'|'login'|'reset'
export const schoolAddress = (email: string) =>
  /^[a-z0-9][a-z0-9._-]{0,63}@syuin\.ac\.kr$/.test(email) && !email.includes('..') && !email.includes('.@')

// Delivery follows the address. Enrollment follows the person's choice.
export function mailChoice(email:string,mode:Mode,pilot:MailState['pilot'],preferResend:boolean){
 const typed=email.trim().toLowerCase()
 const address=typed.includes('@')?typed:typed+'@syuin.ac.kr'
 const school=schoolAddress(address)
 const looksLikeStudentNumber=school&&/^\d{10}@/.test(address)
 const offerPilot=!!pilot&&(school||(pilot==='school'&&mode==='signup'&&!typed))
 const usePilot=offerPilot&&preferResend
 return {typed,address,school,looksLikeStudentNumber,offerPilot,usePilot,useCode:usePilot&&pilot!=='link'}
}

// A returning unverified account can choose the appropriate evidence again.
// Only the enrollment review can grant student or alumni benefits.
export function evidenceChoice(school:boolean,kind:MemberKind,mode:Mode,pending:boolean){
 const joining=mode==='signup'||pending
 const member:MemberKind=!school?'alumni':joining?kind:'student'
 return {joining,member}
}

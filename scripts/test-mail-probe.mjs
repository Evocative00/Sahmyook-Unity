import test from 'node:test'
import assert from 'node:assert/strict'
import {isEmptyProbe} from '../app/auth/mail-probe.ts'

test('점검용 미가입 주소의 보호 응답과 미가입 오류만 허용한다',()=>{
 const email=crypto.randomUUID()+'@example.invalid'
 const body={kind:'identitytoolkit#GetOobConfirmationCodeResponse',email}
 const missing={error:{message:'EMAIL_NOT_FOUND'}}
 assert(isEmptyProbe(200,body,email))
 assert(isEmptyProbe(400,missing,email))
 for(const value of [null,{},missing,{email},{...body,email:'other@example.invalid'},
  {...body,oobCode:'unexpected'},{...body,oobLink:'unexpected'}])
  assert(!isEmptyProbe(200,value,email))
 for(const status of [400,401,403,429,500])assert(!isEmptyProbe(status,body,email))
 assert(!isEmptyProbe(400,{error:{message:'INVALID_EMAIL'}},email))
 assert(!isEmptyProbe(400,missing,'other@example.com'))
})

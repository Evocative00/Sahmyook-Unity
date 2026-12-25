import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,createHmac} from 'node:crypto'
import {signedByResend,eventOutcome,outcome} from '../app/auth/delivery-event.ts'

test('웹훅은 원본 바이트, 시각, 이벤트 ID를 함께 확인하고 복수 서명을 지원한다',()=>{
 const key=randomBytes(32)
 const secret='whsec_'+key.toString('base64')
 const body=Buffer.from('{"설명":"가상 자료"}\n')
 const id='msg_test', now=String(Math.floor(Date.now()/1000))
 const sig=createHmac('sha256',key).update(id+'.'+now+'.').update(body).digest('base64')
 const headers=new Headers({'svix-id':id,'svix-timestamp':now,'svix-signature':'v2,unused v1,'+sig})
 assert(signedByResend(headers,body,secret))
 assert(!signedByResend(headers,body.subarray(1),secret))
 headers.set('svix-id','msg_other')
 assert(!signedByResend(headers,body,secret))
 headers.set('svix-id',id)
 headers.set('svix-signature','v1,broken')
 assert(!signedByResend(headers,body,secret))
})

test('학교 수신 주소 오류, 용량, 정책, 일시 반송, 한도 및 발송 차단을 분리한다',()=>{
 const bounce=(message,extra={})=>eventOutcome({type:'email.bounced',data:{bounce:{message,...extra}}})
 assert.equal(bounce('smtp;550 5.1.10 RESOLVER.ADR.RecipientNotFound'),outcome.unknownRecipient)
 assert.equal(bounce('550 5.1.100'),outcome.bounce)
 assert.equal(bounce('Email address missing',{type:'Permanent',diagnosticCode:['smtp;550 5.1.10 RESOLVER.ADR.RecipientNotFound']}),outcome.unknownRecipient)
 assert.equal(bounce('',{type:'Permanent',diagnosticCode:'smtp;550 5.1.1'}),outcome.unknownRecipient)
 assert.equal(bounce('',{type:'Permanent',diagnosticCode:[null,{}]}),outcome.permanent)
 assert.equal(bounce('',{type:'Temporary'}),outcome.temporary)
 assert.equal(bounce('',{diagnosticCode:['smtp;451 4.3.0']}),outcome.temporary)
 assert.equal(bounce('previous 5.1.1',{type:'Permanent',subType:'Suppressed'}),outcome.suppressed)
 assert.equal(bounce('552 5.2.2'),outcome.full)
 assert.equal(bounce('550 5.7.1'),outcome.policy)
 assert.equal(bounce('',{type:'Transient'}),outcome.temporary)
 assert.equal(bounce('',{subType:'Suppressed'}),outcome.suppressed)
 assert.equal(eventOutcome({type:'email.failed',data:{failed:{reason:'reached_daily_quota'}}}),outcome.quota)
 assert.equal(eventOutcome({type:'email.delivery_delayed'}),null)
 assert.equal(eventOutcome({type:'email.opened'}),null)
})

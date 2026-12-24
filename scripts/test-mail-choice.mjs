import test from 'node:test'
import assert from 'node:assert/strict'
import {mailChoice,evidenceChoice} from '../app/auth/mail-choice.ts'

test('학번처럼 보이는 10자리 학교 주소는 확인 대상으로 표시하되 정상 발송 경로를 유지한다',()=>{
 for(const input of ['2024123456',' 2024123456@SYUIN.AC.KR ']){
  for(const mode of ['signup','login','reset']){
   const choice=mailChoice(input,mode,'school',true)
   assert.equal(choice.address,'2024123456@syuin.ac.kr')
   assert(choice.looksLikeStudentNumber&&choice.school&&choice.useCode)
   const link=mailChoice(input,mode,'school',false)
   assert(link.looksLikeStudentNumber&&!link.useCode)
  }
 }
 for(const input of ['','202412345','20241234567','a2024123456','2024123456@example.test','2024123456@syuin.ac.kr.example.test'])
  assert.equal(mailChoice(input,'signup','school',true).looksLikeStudentNumber,false)
})

test('재학생과 동문 모두 학교 주소는 가입·인증 재개·재설정에 번호를 사용한다',()=>{
 for (const mode of ['signup','login','reset']){
  for(const input of ['alum.test',' ALUM.Test@SYUIN.AC.KR ']){
   const result=mailChoice(input,mode,'school',true)
   assert.equal(result.address,'alum.test@syuin.ac.kr')
   assert(result.school&&result.offerPilot&&result.useCode)
  }
  const fallback=mailChoice('alum.test',mode,'school',false)
  assert(fallback.offerPilot&&!fallback.usePilot&&!fallback.useCode)
  assert(!mailChoice('alum.test',mode,undefined,true).useCode)
 }
})

test('개인 주소나 유사 도메인은 Resend 선택과 발송 대상에서 제외한다',()=>{
 for(const email of ['user@example.com','user+tag@example.com','user@syuin.ac.kr.example.com','user@su.ac.kr','user..name@syuin.ac.kr']){
  for(const mode of ['signup','login','reset']){
   const result=mailChoice(email,mode,'school',true)
   assert(!result.school&&!result.offerPilot&&!result.usePilot&&!result.useCode)
  }
 }
})

test('학교 메일로 번호를 확인한 동문은 새 가입과 미완료 가입 모두 졸업 증빙으로 이어진다',()=>{
 for(const member of ['student','alumni']){
  assert.deepEqual(evidenceChoice(true,member,'signup',false),{joining:true,member})
  assert.deepEqual(evidenceChoice(true,member,'login',true),{joining:true,member})
 }
 assert.deepEqual(evidenceChoice(false,'student','login',true),{joining:true,member:'alumni'})
 assert.equal(evidenceChoice(true,'student','login',false).joining,false)
})

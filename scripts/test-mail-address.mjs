import test from 'node:test'
import assert from 'node:assert/strict'
import {copiedSchoolAddress,missingSchoolAt,numericAddressCheck} from '../app/auth/school-address.ts'
import {mailChoice} from '../app/auth/mail-choice.ts'

test('숫자 10자리 주소를 다시 확인할 때는 같은 학교 메일 전체 주소만 허용한다',()=>{
 const address='2024123456@syuin.ac.kr'
 for(const entry of [address,' 2024123456@SYUIN.AC.KR ','학생 <2024123456@syuin.ac.kr>','mailto:'+address])
  assert.equal(numericAddressCheck(address,entry),'match')
 for(const entry of ['','2024123456','2024123456@syuin.ac.k','2024123456@example.com',address+'.fake',address+';'+address])
  assert.equal(numericAddressCheck(address,entry),'incomplete')
 for(const entry of ['2024123457@syuin.ac.kr','example@syuin.ac.kr'])
  assert.equal(numericAddressCheck(address,entry),'different')
})

test('단일 Outlook 학교 주소는 공백과 연락처 표기를 정리하고 숫자 주소는 학번 확인을 유지한다',()=>{
 for(const input of ['  Student.Name@SYUIN.AC.KR  ','홍길동 <Student.Name@syuin.ac.kr>','MAILTO:student.name@syuin.ac.kr'])
  assert.equal(copiedSchoolAddress(input),'student.name@syuin.ac.kr')
 const numeric=copiedSchoolAddress('테스트 <2024123456@SYUIN.AC.KR>')
 assert.equal(numeric,'2024123456@syuin.ac.kr')
 assert.equal(mailChoice(numeric,'signup','school',true).looksLikeStudentNumber,true)
})

test('여러 주소, 개인 메일, 잘못된 도메인, 링크 매개변수는 자동으로 주소를 고르거나 바꾸지 않는다',()=>{
 for(const input of ['example@example.org','user@syuin.ac.kr.net','name@syuin.ac.kr <other@syuin.ac.kr>',
  'user@syuin.ac.kr;other@syuin.ac.kr','user\n<other@syuin.ac.kr>','mailto:user@syuin.ac.kr?subject=test',
  '홍길동 <bad..address@syuin.ac.kr>','user+tag@syuin.ac.kr','first <first@syuin.ac.kr> second <second@syuin.ac.kr>'])
  assert.equal(copiedSchoolAddress(input),null)
})

test('누락된 @는 안내만 하며 입력한 아이디를 임의로 수정하지 않는다',()=>{
 const {typed,address}=mailChoice('  StudentSYUIN.AC.KR ','signup','school',true)
 assert.equal(missingSchoolAt(typed),true)
 assert.equal(address,'studentsyuin.ac.kr@syuin.ac.kr')
 for(const input of ['student','student@syuin.ac.kr','student.name','student@personal.test'])assert.equal(missingSchoolAt(input),false)
})

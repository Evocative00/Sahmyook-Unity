import test from 'node:test'
import assert from 'node:assert/strict'
import {renderAccountMail} from '../app/auth/mail-template.ts'

const base = 'https://sudonghaeng.kr/auth/email'
const code = 'test-Code_123'
const verify = base + '?mode=verifyEmail&oobCode=' + code
const reset = base + '?mode=resetPassword&oobCode=' + code + '&lang=ko'

for (const [kind, link, copy] of [
  ['VERIFY_EMAIL', verify, '메일 확인 후 계속하기'],
  ['PASSWORD_RESET', reset, '비밀번호 변경하기'],
]) {
  test(kind + ' 본문과 일반 텍스트에 같은 작업 링크를 한 번씩 표시한다', () => {
    const {subject, html, text} = renderAccountMail(kind, link)
    assert.match(subject, /^\[삼육동행\] /)
    assert.ok(!subject.includes(code))
    assert.match(html, /<html lang="ko">/)
    assert.doesNotMatch(html, /<(?:script|form|link|img|iframe)\b|\bsrc=|url\(/i)
    assert.deepEqual([...html.matchAll(/href="([^"]*)"/g)].map(m => m[1]), [link.replaceAll('&', '&amp;')])
    assert.ok(text.split('\n').includes(link))
    for (const body of [html, text]) {
      assert.equal(body.split(code).length, 2)
      assert.ok(body.includes(copy))
      assert.match(body, /직접 요청하지 않았다면/)
      assert.match(body, /공유하지 마세요/)
    }
  })
}

test('인증 메일에는 삼육동행의 해당 작업 링크만 허용하고 오류에 코드를 노출하지 않는다', () => {
  for (const link of [
    reset, verify.replace('https:', 'http:'), verify.replace('://', '://user:secret@'),
    verify.replace('.kr', '.kr.invalid'), verify.replace('.kr', '.kr:8443'),
    verify.replace('/auth/', '/other/../auth/'), verify + '#', verify + '#fragment',
    verify + '&mode=verifyEmail', verify + '&oobCode=again', verify + '&continueUrl=elsewhere',
    verify + '&apiKey=example', verify + '&lang=en', verify + '&lang=ko&lang=ko',
    verify.replace(code, ''), verify.replace(code, 'x'.repeat(1025)), verify + '%0A',
    verify + '"><img src=x>', verify + '%22%3E', verify + '\r\nBcc: example',
  ]) {
    assert.throws(() => renderAccountMail('VERIFY_EMAIL', link), {message: '인증 링크를 확인해 주세요.'})
  }
  assert.throws(() => renderAccountMail('PASSWORD_RESET', verify))
  assert.throws(() => renderAccountMail('UNSUPPORTED', verify))
})

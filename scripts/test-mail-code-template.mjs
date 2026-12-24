import test from 'node:test'
import assert from 'node:assert/strict'
import {renderCodeMail} from '../app/auth/code-template.ts'

for (const [kind, copy] of [
  ['VERIFY_EMAIL', '가입 화면'],
  ['PASSWORD_RESET', '비밀번호 재설정 화면'],
  ['DELIVERY_TEST', '삼육동행 시험 화면에서만'],
]) {
  test(kind + ' 메일은 링크 없이 6자리 번호를 그대로 표시한다', () => {
    const {subject, html, text} = renderCodeMail(kind, '001234')
    assert.match(subject, /^\[삼육동행\] /)
    assert.doesNotMatch(subject, /\d/)
    assert.match(html, />001234<\/td>/)
    assert.match(text, /^001234$/m)
    for (const body of [html, text]) {
      assert.deepEqual(body.match(/\d{6}/g), ['001234'])
      assert.doesNotMatch(body, /https?:|www\.|@|\.kr\b|oob|href|src=|url\(|<(?:a|button|form|img|link|script|iframe)\b/i)
      assert.ok(body.includes(copy))
      assert.match(body, /5분/)
      assert.match(body, /누구에게도 알려주지 마세요/)
      if (kind === 'DELIVERY_TEST') {
        assert.equal(subject, '[삼육동행] 학교 이메일 인증번호')
        assert.match(body, /계정이나 비밀번호는 변경되지 않아요/)
      }
    }
  })
}

test('지원하지 않는 유형과 6자리 숫자 문자열 이외의 값은 거절한다', () => {
  for (const code of ['12345', '1234567', '123456\n', '12 345', '１２３４５６', '<b>123', 123456, null]) {
    assert.throws(() => renderCodeMail('VERIFY_EMAIL', code), {message: '인증번호 메일을 만들 수 없습니다.'})
  }
  for (const kind of ['OTHER', 'constructor']) assert.throws(() => renderCodeMail(kind, '001234'))
})

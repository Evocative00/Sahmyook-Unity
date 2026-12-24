const messages = {
  VERIFY_EMAIL: {
    subject: '[삼육동행] 이메일 인증번호',
    heading: '이메일을 인증해 주세요',
    instructions: '삼육동행 가입 화면에 아래 인증번호를 입력해 주세요.',
  },
  PASSWORD_RESET: {
    subject: '[삼육동행] 비밀번호 재설정 인증번호',
    heading: '비밀번호 재설정 안내',
    instructions: '삼육동행 비밀번호 재설정 화면에 아래 인증번호를 입력한 뒤 새 비밀번호를 정해 주세요.',
  },
  DELIVERY_TEST: {
    subject: '[삼육동행] 학교 이메일 인증번호',
    heading: '학교 메일 수신 테스트',
    instructions: '메일이 잘 도착하는지 확인하는 시험용 번호예요. 삼육동행 시험 화면에서만 입력해 주세요. 계정이나 비밀번호는 변경되지 않아요.',
  },
}

export function renderCodeMail(kind: keyof typeof messages, code: string) {
  if (!Object.hasOwn(messages, kind) || typeof code !== 'string' || !/^[0-9]{6}$/.test(code)) {
    throw new Error('인증번호 메일을 만들 수 없습니다.')
  }
  const {subject, heading, instructions} = messages[kind]
  const expiry = '인증번호는 발급 후 5분 동안 유효해요.'
  const notice = '인증번호는 누구에게도 알려주지 마세요. 직접 요청하지 않았다면 이 메일을 무시하세요.'
  const text = ['삼육동행', heading, instructions, code, expiry, notice].join('\n\n')
  const html = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="format-detection" content="telephone=no,email=no,address=no,date=no">
<title>${subject}</title></head>
<body style="margin:0;padding:0;background:#f2f4f6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f2f4f6">
<tr><td align="center" style="padding:28px 12px">
<!--[if mso]><table role="presentation" width="540" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:540px;border-radius:18px">
<tr><td style="padding:28px 24px;font:16px/26px 'Apple SD Gothic Neo','Malgun Gothic',Arial,sans-serif;color:#4e5968;word-break:keep-all">
<p style="margin:0 0 24px;font-size:20px;font-weight:bold;color:#155dbb">삼육동행</p>
<h1 style="margin:0 0 12px;font-size:23px;line-height:32px;color:#191f28">${heading}</h1>
<p style="margin:0 0 22px">${instructions}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr><td align="center" bgcolor="#e8f3ff" style="padding:18px 0;border-radius:12px;color:#155dbb;font:bold 32px/40px monospace;letter-spacing:4px">${code}</td></tr>
</table>
<p style="margin:12px 0 24px;text-align:center;font-size:15px">${expiry}</p>
<p style="margin:0;padding-top:16px;border-top:1px solid #e5e8eb;font-size:14px;line-height:22px;color:#59677a">${notice}</p>
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`
  return {subject, html, text}
}

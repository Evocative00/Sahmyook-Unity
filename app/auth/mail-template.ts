import {publicSiteUrl} from '../site.mjs'

const copy = {
  VERIFY_EMAIL: {
    mode: 'verifyEmail',
    subject: '[삼육동행] 가입을 위해 이메일을 인증해 주세요',
    heading: '이메일을 인증해 주세요',
    instructions: '아래 버튼으로 삼육동행을 열고 ‘이메일 인증하기’를 눌러 주세요.',
    action: '이메일 인증 화면 열기',
    next: '인증을 마치면 가입하던 화면에서 ‘메일 확인 후 계속하기’를 누르세요. 화면을 닫았다면 다시 로그인해 주세요.',
  },
  PASSWORD_RESET: {
    mode: 'resetPassword',
    subject: '[삼육동행] 비밀번호 재설정 안내',
    heading: '새 비밀번호를 설정해 주세요',
    instructions: '아래 버튼으로 삼육동행을 열고 새 비밀번호를 두 번 입력한 뒤 ‘비밀번호 변경하기’를 눌러 주세요.',
    action: '새 비밀번호 설정하기',
    next: '삼육동행 비밀번호만 변경됩니다. 학교 계정의 비밀번호는 그대로 유지돼요.',
  },
}

// Only send links to our own handler. Never echo a rejected code in an error.
function validLink(link: string, mode: string) {
  const prefix = publicSiteUrl + 'auth/email?'
  if (!link.startsWith(prefix) || link.length > 1200) return false
  const query = link.slice(prefix.length)
  const params = new URLSearchParams(query)
  const code = params.get('oobCode') || ''
  return params.toString() === query && params.get('mode') === mode &&
    code.length <= 1024 && /^[A-Za-z0-9_-]+={0,2}$/.test(code) &&
    (params.size === 2 || (params.size === 3 && params.get('lang') === 'ko'))
}

export function renderAccountMail(kind: keyof typeof copy, link: string) {
  const message = copy[kind]
  if (!message || !validLink(link, message.mode)) throw new Error('인증 링크를 확인해 주세요.')
  const {subject, heading, instructions, action, next} = message
  const notice = '직접 요청하지 않았다면 이 메일을 무시하세요. 이 링크는 다른 사람에게 공유하지 마세요.'
  const text = ['삼육동행', heading, instructions, action + '\n' + link, next, notice].join('\n\n')
  // URLSearchParams serialization above guarantees that only & needs HTML escaping.
  const href = link.replaceAll('&', '&amp;')
  const html = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${subject}</title></head>
<body style="margin:0;padding:0;background:#f2f4f6">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f2f4f6">
<tr><td align="center" style="padding:28px 12px">
<!--[if mso]><table role="presentation" width="540" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#ffffff" style="max-width:540px;border-radius:18px">
<tr><td style="padding:28px 24px;font:16px/26px 'Apple SD Gothic Neo','Malgun Gothic',Arial,sans-serif;color:#4e5968;word-break:keep-all">
<p style="margin:0 0 24px;font-size:20px;font-weight:bold;color:#155dbb">삼육동행</p>
<h1 style="margin:0 0 12px;font-size:23px;line-height:32px;color:#191f28">${heading}</h1>
<p style="margin:0 0 22px">${instructions}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr><td align="center" bgcolor="#1b64da" style="border-radius:12px">
<a href="${href}" style="display:block;line-height:50px;mso-line-height-rule:exactly;color:#ffffff;font-size:16px;font-weight:bold;text-decoration:none">${action}</a>
</td></tr></table>
<p style="margin:22px 0 24px">${next}</p>
<p style="margin:0;padding-top:16px;border-top:1px solid #e5e8eb;font-size:14px;line-height:22px;color:#59677a">${notice}</p>
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`
  return {subject, html, text}
}

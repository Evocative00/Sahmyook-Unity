import { spawnSync } from 'node:child_process'

// Inspect only the Git index. Do not read the developer's working files or
// print a matching line, filename, or Git diagnostic in a public job.
function gitFiles(args, allowNoMatches = false) {
  const result = spawnSync('git', args, {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, LC_ALL: 'C' },
  })
  if (allowNoMatches && result.status === 1) return []
  if (result.error || result.status !== 0) throw new Error('Git index read failed')
  return result.stdout.split('\0').filter(Boolean)
}

const privatePath = /(^|\/)(?:cloudflare-private\/|\.secrets\/|\.env(?:\..*)?$|\.dev\.vars(?:\..*)?$|(?:worker-secrets|firebase-web)\.json$|(?:owner-key|next-owner-key|db-id|practice-db-id)\.txt$|[^/]*?(?:credentials|service[-_]?account|firebase-adminsdk)[^/]*\.json$|[^/]+\.(?:key|pem|p12|pfx|jks|secret)$)/i
const projectKey = '(MAIL_KEY|PAYMENT_KEY|OWNER_KEY_HASH|RESEND_API_KEY|RESEND_WEBHOOK_SECRET|FIREBASE_WEB_KEY|TURNSTILE_SECRET_KEY|CLOUDFLARE_API_TOKEN|CLOUDFLARE_API_KEY|R2_SECRET_ACCESS_KEY)'
const assignment = "[\"`']?[[:space:]]*[:=][[:space:]]*"
// Allow dots in quoted literals, but do not mistake process.env.KEY for a key.
const literal = "([\"`'][[:alnum:]_+./=-]{24,}|[[:alnum:]_+/=-]{24,})"
const rules = [
  ['운영 설정값', '(^|[^[:alnum:]_])' + projectKey + assignment + literal],
  ['Resend 키', '(^|[^[:alnum:]_])re_[[:alnum:]_-]{28,}'],
  ['웹훅 서명 키', '(^|[^[:alnum:]_])whsec_[[:alnum:]+/_=-]{20,}'],
  // Match a PEM header followed by a line break or an inline body. A literal
  // header alone also appears in the Firebase parser and its test fixture.
  ['개인키', String.raw`-----BEGIN ([A-Z0-9 ]+ )?PRIVATE KEY-----([[:space:]]*$|\\r?\\?n|[[:alnum:]+/]{24,})`],
  ['서비스 계정', '["\']type' + assignment + '["\']service_account["\']'],
  ['패키지 인증 토큰', '_authToken' + assignment + '["\']?[[:alnum:]_-]{20,}'],
]

try {
  const files = gitFiles(['ls-files', '--cached', '--full-name', '-z', '--', ':/'])
  const findings = [['비공개 파일', files.filter(path => privatePath.test(path)).length]]
  for (const [label, pattern] of rules) {
    const matches = gitFiles(['grep', '--cached', '--no-textconv', '-a', '-l', '-z', '-E', '-e', pattern, '--', ':/'], true)
    findings.push([label, matches.length])
  }
  for (const [label, count] of findings) {
    if (!count) continue
    console.error(label + ' 의심 파일 ' + count + '개')
    process.exitCode = 1
  }
  if (process.exitCode) console.error('커밋과 병합을 멈추고 SECURITY.md를 확인하세요. 값과 파일명은 출력하지 않습니다.')
  else console.log('Git에 올릴 파일에서 삼육동행 비밀 설정 패턴이 발견되지 않았습니다.')
} catch {
  console.error('비밀 파일 검사를 완료하지 못했습니다. Git 설치와 저장소 경로를 확인하세요.')
  process.exitCode = 2
}

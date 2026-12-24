// 빌드된 Worker, 메모리 D1, 가상 계정만 사용한다. 모든 외부 요청은 아래 모의 서버에서 끝난다.
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Miniflare, Response: MockResponse } = require('miniflare')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const files = fs.readdirSync(dist, { recursive: true }).filter(f => f !== 'index.js' && f.endsWith('.js'))
const origin = 'https://sudonghaeng.kr'
const project = 'test-school-42'
const webKey = 'AIza' + 'a'.repeat(35)
const access = 'mock-access-token'
const resend = 're_mock_test_key'
const code = 'MOCK_CHECK_ONLY'
const email = 'mock-student@syuin.ac.kr'
const uid = 'mock-student'
const now = Math.floor(Date.now() / 1000)
const token = 'test.' + Buffer.from(JSON.stringify({
  aud: project, iss: 'https://securetoken.google.com/' + project, sub: uid, email,
  auth_time: now, iat: now, exp: now + 3600, email_verified: false,
  firebase: { sign_in_provider: 'password' },
})).toString('base64url') + '.signature'
const reset = { requestType: 'PASSWORD_RESET', email }
const verify = { requestType: 'VERIFY_EMAIL', idToken: token }
const hostedLink = 'https://' + project + '.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=' + code

async function seed(db) {
  const folder = path.join(root, 'drizzle')
  for (const file of fs.readdirSync(folder).filter(f => f.endsWith('.sql')).sort()) {
    for (const sql of fs.readFileSync(path.join(folder, file), 'utf8').split('--> statement-breakpoint')) {
      if (sql.trim()) await db.prepare(sql.trim()).run()
    }
  }
  await db.prepare('INSERT INTO mail_service(id,secret,enabled,rev) VALUES(1,?,1,1)')
    .bind('firebase-v1:' + project + ':' + webKey).run()
}

function excludes(content, ...values) {
  for (const value of values) assert(!content.includes(value), '민감한 값 또는 외부 주소가 포함됨')
}

async function checkDelivery(mf, calls, body) {
  const isVerify = body === verify
  const [issue, send] = calls.slice(-2)
  assert.equal(calls.length, isVerify ? 3 : 2, '예상하지 않은 외부 요청')
  if (isVerify) {
    const lookup = calls[0]
    assert.equal(lookup.url.origin + lookup.url.pathname, 'https://identitytoolkit.googleapis.com/v1/accounts:lookup')
    assert.equal(lookup.url.searchParams.get('key'), webKey)
    assert.deepEqual(lookup.body, { idToken: token })
  }
  assert.equal(issue.url.origin, 'https://identitytoolkit.googleapis.com')
  assert(['/v1/accounts:sendOobCode', '/v1/projects/' + project + '/accounts:sendOobCode'].includes(issue.url.pathname))
  assert.equal(issue.auth, 'Bearer ' + access)
  assert.equal(issue.body.returnOobLink, true, 'Firebase에서 중복 발송할 수 있음')
  assert.equal(issue.body.requestType, body.requestType)
  assert.equal(issue.body.email, email)
  if (!issue.url.pathname.includes('/projects/')) assert.equal(issue.body.targetProjectId, project)
  assert.equal(send.url.href, 'https://api.resend.com/emails')
  assert.equal(send.auth, 'Bearer ' + resend)
  assert(send.idempotency, 'Resend 중복 발송 방지 키 누락')
  assert.deepEqual([send.body.to].flat(), [email])
  assert(!send.body.cc && !send.body.bcc)
  excludes(JSON.stringify(send.body), token, webKey, access, resend, 'firebaseapp.com', 'apiKey=', 'other.example.test')
  const href = send.body.html.match(/href=["']([^"']+)["']/i)?.[1]?.replaceAll('&amp;', '&')
  assert(href && send.body.text.includes(href), 'HTML과 일반 텍스트의 링크가 다름')
  const link = new URL(href)
  assert.equal(link.origin + link.pathname, origin + '/auth/email')
  assert.deepEqual(link.searchParams.getAll('mode'), [isVerify ? 'verifyEmail' : 'resetPassword'])
  assert.deepEqual(link.searchParams.getAll('oobCode'), [code])
  assert(!link.searchParams.has('continueUrl'))
  const before = calls.length
  const page = await mf.dispatchFetch(href, { redirect: 'manual' })
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.match(html, isVerify ? /id="confirm"/ : /id="reset"/)
  assert(html.includes(webKey), '메일 처리 화면의 Firebase 프로젝트 연결 누락')
  excludes(html, token, code, access, resend)
  assert.equal(calls.length, before, '미리보기에서 인증 코드를 소비하면 안 됨')
}

async function exercise(enabled, run) {
  const calls = []
  const mock = {}
  const mf = new Miniflare({
    compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
    modulesRoot: dist,
    modules: ['index.js', ...files].map(file => ({ type: 'ESModule', path: path.join(dist, file) })),
    cf: false, d1Databases: ['DB'], d1Persist: false,
    bindings: {
      MAIL_KEY: randomBytes(32).toString('hex'), FIREBASE_PROJECT_ID: project, FIREBASE_WEB_KEY: webKey,
      MAIL_PILOT_ENABLED: enabled ? '1' : '0', MAIL_PILOT_RECIPIENTS: email,
      FIREBASE_ACCESS_TOKEN: access, RESEND_API_KEY: resend,
    },
    outboundService: async request => {
      const url = new URL(request.url)
      const call = { url, auth: request.headers.get('authorization'), idempotency: request.headers.get('idempotency-key') }
      calls.push(call)
      assert.equal(request.method, 'POST')
      call.body = await request.json()
      if (url.origin === 'https://identitytoolkit.googleapis.com') {
        if (url.pathname.endsWith('accounts:lookup'))
          return MockResponse.json({ users: [{ localId: uid, email, emailVerified: false, ...mock.user }] })
        if (url.pathname.endsWith('accounts:sendOobCode'))
          return MockResponse.json(mock.result ?? { oobCode: code }, { status: mock.firebaseStatus ?? 200 })
      }
      if (url.href === 'https://api.resend.com/emails')
        return MockResponse.json(mock.delivery ?? { id: '12345678-1234-4123-8123-123456789abc' }, { status: mock.resendStatus ?? 200 })
      throw Error('허용하지 않은 외부 요청')
    },
  })
  async function post(payload, status, from = origin) {
    const res = await mf.dispatchFetch(origin + '/api/auth-mail', {
      method: 'POST', redirect: 'manual', body: JSON.stringify(payload),
      headers: { origin: from, 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.42' },
    })
    const text = await res.text()
    if (status !== undefined) assert.equal(res.status, status, payload.requestType + ' 응답 ' + res.status + ' 진행 단계 ' + calls.map(c=>c.url.pathname).join(' → '))
    assert.match(res.headers.get('cache-control') || '', /no-store/)
    if (res.status === 429) assert.equal(res.headers.get('retry-after'), '60')
    excludes(text + JSON.stringify([...res.headers]), code, token, webKey, access, resend, email, '/auth/email')
    assert.deepEqual(JSON.parse(text), { ok: res.status === 200 })
    return res.status
  }
  try {
    const db = await mf.getD1Database('DB')
    await seed(db)
    await run({ post, db, mock, calls, mf })
  } finally { await mf.dispose() }
}

async function checkAccounts({ post, db, mock, calls, mf }) {
  await post(verify, 403, 'https://other.example.test')
  await post({ ...verify, email: 'other@syuin.ac.kr' }, 400)
  await post({ ...verify, idToken: 'invalid' }, 400)
  await db.prepare('UPDATE mail_service SET enabled=0').run()
  await post(verify, 403)
  await db.prepare('UPDATE mail_service SET enabled=1').run()
  assert.equal(calls.length, 0, '허용되지 않은 발송 요청으로 외부 호출 발생')
  for (const user of [{ emailVerified: true }, { disabled: true }, { tenantId: 'different' }, { localId: 'other' }]) {
    mock.user = user
    await post(verify, 403)
    assert.deepEqual(calls.splice(0).map(c => c.url.pathname), ['/v1/accounts:lookup'])
  }
  delete mock.user
  await post(verify, 200)
  await checkDelivery(mf, calls, verify)
}

async function checkConcurrent({ post, db, mock, calls, mf }) {
  await db.prepare('UPDATE mail_service SET secret=?').bind('firebase-v1:other-school:' + webKey).run()
  await post(reset, 503)
  await db.prepare('UPDATE mail_service SET secret=?').bind('firebase-v1:' + project + ':' + webKey).run()
  await post(reset, 403, 'https://other.example.test')
  await post({ ...reset, email: 'other@syuin.ac.kr' }, 200)
  await post({ ...reset, email: 'other@syuin.ac.kr' }, 429)
  assert.equal(calls.length, 0, '차단한 요청이 외부로 전송됨')
  mock.result = { oobLink: hostedLink + '&apiKey=' + webKey + '&continueUrl=https://other.example.test' }
  const statuses = await Promise.all([post(reset), post({ ...reset, email: email.toUpperCase() })])
  assert.deepEqual(statuses.sort(), [200, 429], '동시 요청은 하나만 승인')
  await checkDelivery(mf, calls, reset)
  await post(reset, 429)
  assert.equal(calls.length, 2, '재요청으로 인증 코드가 다시 발급됨')
}

async function checkFailures({ post, db, mock, calls }) {
  const upstreamFailure = { error: { message: access + ' ' + code + ' ' + email + ' ' + resend } }
  for (const [response, status = 502, attemptedDelivery = false] of [
    [{ firebaseStatus: 400, result: { error: { message: 'EMAIL_NOT_FOUND' } } }, 200],
    [{ firebaseStatus: 503, result: upstreamFailure }],
    [{ result: {} }],
    [{ result: { oobLink: 'malformed' } }],
    [{ result: { oobLink: hostedLink.replace(project, 'other-school') } }],
    [{ result: { oobLink: hostedLink.replace('resetPassword', 'verifyEmail') } }],
    [{ result: { oobLink: hostedLink + '&oobCode=duplicate' } }],
    [{ result: { oobLink: hostedLink, oobCode: 'DIFFERENT' } }],
    [{ result: { oobCode: code, email: 'other@syuin.ac.kr' } }],
    [{ resendStatus: 503, delivery: upstreamFailure }, 502, true],
    [{ delivery: {} }, 502, true],
  ]) {
    // 각 사례 사이에만 메모리 D1의 한도를 초기화한다. 오류 직후의 재요청은 제한돼야 한다.
    await db.prepare('DELETE FROM auth_mail_quota').run()
    Object.assign(mock, response)
    await post(reset, status)
    await post(reset, 429)
    const expected = ['/v1/accounts:sendOobCode']
    if (attemptedDelivery) expected.push('/emails')
    assert.deepEqual(calls.splice(0).map(c => c.url.pathname), expected, '발송 실패 후 중복 요청 또는 잘못된 링크 발송')
    for (const key of Object.keys(response)) delete mock[key]
  }
}

async function main() {
  await exercise(false, async ({ post, calls }) => {
    await post(reset, 404)
    assert.equal(calls.length, 0, '차단한 요청이 외부로 전송됨')
  })
  await exercise(true, checkAccounts)
  await exercise(true, checkConcurrent)
  await exercise(true, checkFailures)
  console.log('모의 메일 발송 · 비활성화, 출처·계정·프로젝트 확인, 가입 인증, 재설정, 링크 검사, 동시 요청 및 발송 실패 처리 통과')
}
main().catch(error => { console.error(error); process.exitCode = 1 })

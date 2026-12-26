// 빌드된 Worker, 메모리 D1, 가상 계정만 사용한다. 모든 외부 요청은 아래 모의 서버에서 끝난다.
const assert = require('node:assert/strict')
const { createHash, createHmac, generateKeyPairSync, hkdfSync, randomBytes, randomUUID } = require('node:crypto')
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

function checkSend(send) {
  assert.equal(send.url.href, 'https://api.resend.com/emails')
  assert.equal(send.auth, 'Bearer ' + resend)
  assert(send.idempotency, 'Resend 중복 발송 방지 키 누락')
  assert.deepEqual([send.body.to].flat(), [email])
  assert(!send.body.cc && !send.body.bcc)
  excludes(JSON.stringify(send.body), token, webKey, access, resend, 'firebaseapp.com', 'apiKey=', 'other.example.test')
}

function checkIssue(issue, body) {
  assert.equal(issue.url.origin, 'https://identitytoolkit.googleapis.com')
  assert(['/v1/accounts:sendOobCode', '/v1/projects/' + project + '/accounts:sendOobCode'].includes(issue.url.pathname))
  assert.equal(issue.auth, 'Bearer ' + access)
  assert.equal(issue.body.returnOobLink, true, 'Firebase에서 중복 발송할 수 있음')
  assert.equal(issue.body.requestType, body.requestType)
  assert.equal(issue.body.email, email)
  if (!issue.url.pathname.includes('/projects/')) assert.equal(issue.body.targetProjectId, project)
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
  checkIssue(issue, body)
  checkSend(send)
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

async function exercise(format, run, bindings = {}) {
  const calls = []
  const mock = {}
  const mf = new Miniflare({
    compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
    modulesRoot: dist,
    modules: ['index.js', ...files].map(file => ({ type: 'ESModule', path: path.join(dist, file) })),
    cf: false, d1Databases: ['DB'], d1Persist: false,
    bindings: {
      MAIL_KEY: randomBytes(32).toString('hex'), FIREBASE_PROJECT_ID: project, FIREBASE_WEB_KEY: webKey,
      MAIL_PILOT_ENABLED: format === 'off' ? '0' : '1', MAIL_PILOT_RECIPIENTS: email,
      ...(format === 'link' ? { MAIL_PILOT_FORMAT: 'link' } : {}),
      FIREBASE_ACCESS_TOKEN: access, RESEND_API_KEY: resend,
      ...bindings,
    },
    outboundService: async request => {
      const url = new URL(request.url)
      const call = { url, auth: request.headers.get('authorization'), idempotency: request.headers.get('idempotency-key') }
      calls.push(call)
      assert.equal(request.method, 'POST')
      if (url.href === 'https://challenges.cloudflare.com/turnstile/v0/siteverify' && mock.duringVerification) {
        await mock.duringVerification()
        return MockResponse.json({ success: true, hostname: new URL(origin).hostname, action: 'school_mail' })
      }
      if (url.href === 'https://oauth2.googleapis.com/token' && format === 'school')
        return MockResponse.json({ access_token: access, token_type: 'Bearer', expires_in: 3600 })
      call.body = await request.json()
      if (url.origin === 'https://identitytoolkit.googleapis.com') {
        if (url.pathname.endsWith('accounts:lookup'))
          return MockResponse.json({ users: [{ localId: uid, email, emailVerified: false, ...mock.user }] })
        if (url.pathname.endsWith('accounts:sendOobCode')) {
          mock.requestType = call.body.requestType
          return MockResponse.json(mock.result ?? { oobCode: code }, { status: mock.firebaseStatus ?? 200 })
        }
        if (url.pathname.endsWith('accounts:resetPassword'))
          return MockResponse.json(mock.inspect ?? { email, requestType: mock.requestType })
        if (url.pathname.endsWith('accounts:update'))
          return MockResponse.json({ email, localId: uid, emailVerified: true })
      }
      if (url.href === 'https://api.resend.com/emails')
        return MockResponse.json(mock.delivery ?? { id: randomUUID() }, { status: mock.resendStatus ?? 200 })
      throw Error('허용하지 않은 외부 요청')
    },
  })
  async function request(payload, status, from = origin, confirm = false) {
    const res = await mf.dispatchFetch(origin + '/api/auth-mail' + (confirm ? '/confirm' : ''), {
      method: 'POST', redirect: 'manual', body: JSON.stringify(payload),
      headers: { origin: from, 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.42' },
    })
    const text = await res.text()
    if (status !== undefined) assert.equal(res.status, status, payload.requestType + ' 응답 ' + res.status + ' 진행 단계 ' + calls.map(c=>c.url.pathname).join(' → '))
    assert.match(res.headers.get('cache-control') || '', /no-store/)
    if (res.status === 429) assert.equal(res.headers.get('retry-after'), '60')
    const headers = JSON.stringify([...res.headers])
    excludes(headers, code)
    excludes(text + headers, token, webKey, access, resend, email, '/auth/email')
    const data = JSON.parse(text)
    if (res.status === 200 && ['code', 'school'].includes(format) && !confirm) {
      assert.match(data.challengeId, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i)
      const extra = {}
      if (format === 'school') {
        assert(Number.isSafeInteger(data.expiresAt) && data.expiresAt > Date.now())
        extra.expiresAt = data.expiresAt
      }
      assert.deepEqual(data, { ok: true, challengeId: data.challengeId, ...extra })
    } else if (res.status === 200 && confirm && payload.requestType === 'PASSWORD_RESET') {
      assert.deepEqual(data, { ok: true, oobCode: code })
    } else {
      assert.deepEqual(data, { ok: res.status === 200 })
    }
    return { status: res.status, data }
  }
  const post = async (...args) => (await request(...args)).status
  const confirm = async (payload, status, from) => (await request(payload, status, from, true)).status
  try {
    const db = await mf.getD1Database('DB')
    await seed(db)
    await run({ post, request, confirm, db, mock, calls, mf })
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

const lookup = '/v1/accounts:lookup'
const issue = '/v1/accounts:sendOobCode'
const inspect = '/v1/accounts:resetPassword'
const apply = '/v1/accounts:update'

function paths(calls) { return calls.map(c => c.url.pathname) }

// 사용자에게 보이는 번호만 메일에서 읽는다. Google의 작업 코드는 이 단계에 발급되지 않는다.
async function challenge({ request, calls, db }, body) {
  const start = calls.length
  const { data: { challengeId } } = await request(body, 200)
  const sent = calls.slice(start)
  assert.deepEqual(paths(sent), body === verify ? [lookup, '/emails'] : ['/emails'])
  const mail = sent.at(-1)
  checkSend(mail)
  const { text, html } = mail.body
  assert.doesNotMatch(text + html, /https?:|href\s*=|oobCode/i)
  excludes(JSON.stringify(mail.body), code, challengeId)
  const matches = text.match(/\b[0-9]{6}\b/g)
  assert(matches?.length === 1 && html.includes(matches[0]), '6자리 번호가 HTML과 일반 텍스트에 한 번씩 필요함')
  const row = await db.prepare('SELECT student, address, digest FROM mail_challenges WHERE id=?').bind(challengeId).first()
  assert(row, '발급된 인증번호 기록 없음')
  excludes(JSON.stringify(row), email, token)
  assert(!Object.values(row).includes(matches[0]), '인증번호 원문이 DB에 저장됨')
  return { ...body, challengeId, code: matches[0] }
}

function checkConfirmed(calls, body) {
  const expected = body === verify ? [lookup, issue, inspect, apply] : [issue, inspect]
  assert.deepEqual(paths(calls), expected, '승인 순서 또는 Google 호출 횟수 오류')
  checkIssue(calls.find(c => c.url.pathname === issue), body)
  for (const call of calls.filter(c => [inspect, apply].includes(c.url.pathname))) {
    assert.equal(call.url.origin, 'https://identitytoolkit.googleapis.com')
    assert.equal(call.url.searchParams.get('key'), webKey)
    assert.deepEqual(call.body, { oobCode: code })
    assert.equal(call.auth, null)
  }
}

function wrong(pin) {
  return { ...pin, code: pin.code === '000000' ? '000001' : '000000' }
}

async function checkVerifyCode(ctx) {
  const { db, post, confirm, calls } = ctx
  await db.prepare('UPDATE mail_service SET enabled=0').run()
  await post(verify, 403)
  assert.equal(calls.length, 0)
  await db.prepare('UPDATE mail_service SET enabled=1').run()
  const pin = await challenge(ctx, verify)
  calls.length = 0
  await confirm({ ...reset, challengeId: pin.challengeId, code: pin.code }, 400)
  await confirm(pin, 403, 'https://other.example.test')
  assert.equal(calls.length, 0, '다른 용도나 출처로 인증 요청이 전달됨')
  await confirm(pin, 200)
  checkConfirmed(calls, verify)
  calls.length = 0
  await confirm(pin, 400)
  assert(calls.every(c => c.url.pathname === lookup), '이미 사용한 번호로 계정이 변경됨')
}

async function checkResetCode(ctx) {
  const { post, request, confirm, calls, db } = ctx
  const other = { ...reset, email: 'other@syuin.ac.kr' }
  const { data } = await request(other, 200)
  await confirm({ ...other, challengeId: data.challengeId, code: '000000' }, 400)
  assert.equal(calls.length, 0, '미등록 수신자를 조회하거나 메일을 보냄')
  const old = await challenge(ctx, reset)
  await post(reset, 429)
  await db.prepare('DELETE FROM auth_mail_quota').run()
  const pin = await challenge(ctx, reset)
  assert.notEqual(pin.challengeId, old.challengeId)
  calls.length = 0
  await confirm(old, 400)
  await confirm(wrong(pin), 400)
  await confirm({ ...pin, email: other.email }, 400)
  assert.equal(calls.length, 0, '이전 번호 또는 잘못된 정보로 Google 코드가 발급됨')
  const statuses = await Promise.all([confirm(pin), confirm(pin)])
  assert.deepEqual(statuses.sort(), [200, 400], '동시 인증은 한 번만 허용')
  await confirm(pin, 400)
  checkConfirmed(calls, reset)
}

async function checkLockout(ctx) {
  const { confirm, calls, db } = ctx
  const expired = await challenge(ctx, reset)
  await db.prepare('UPDATE mail_challenges SET created=?').bind(Date.now() - 301_000).run()
  await confirm(expired, 400)
  await db.prepare('DELETE FROM auth_mail_quota').run()
  const pin = await challenge(ctx, reset)
  for (let i = 0; i < 5; i++) await confirm(wrong(pin), 400)
  await confirm(pin, 400)
  assert.deepEqual(paths(calls), ['/emails', '/emails'], '만료되거나 잠긴 번호로 Google 코드 발급')
}

async function checkCodeErrors(ctx) {
  const { db, mock, calls, confirm } = ctx
  for (const [response, expected] of [
    [{ firebaseStatus: 400, result: { error: { message: 'EMAIL_NOT_FOUND' } } }, [issue]],
    [{ firebaseStatus: 400, result: { error: { message: 'CAPTCHA_CHECK_FAILED' } } }, [issue]],
    [{ inspect: { requestType: 'VERIFY_EMAIL', email } }, [issue, inspect]],
    [{ inspect: { requestType: 'PASSWORD_RESET', email: 'other@syuin.ac.kr' } }, [issue, inspect]],
  ]) {
    await db.prepare('DELETE FROM auth_mail_quota').run()
    Object.assign(mock, response)
    const pin = await challenge(ctx, reset)
    calls.length = 0
    assert([400, 502].includes(await confirm(pin)), 'Google 확인 실패 시 재설정 권한을 발급하면 안 됨')
    await confirm(pin, 400)
    assert.deepEqual(paths(calls), expected, 'Google 확인 실패 후 재시도 또는 잘못된 계정 변경')
    for (const key of Object.keys(response)) delete mock[key]
  }
}

// 임시 키와 모의 발송 ID만 사용한다. 서명은 Worker 구현과 별개로 직렬화한 원문에 붙인다.
const mailApi = origin + '/api/auth-mail'
const diagnostic = 'mock-recipient-private'
const unknownRecipient = '받는 주소를 찾을 수 없음'
function signedEvent(secret, emailId, type, offset = 0, details = {}) {
  const problem = diagnostic + ' ' + email
  const data = { email_id: emailId, to: [email], subject: diagnostic }
  if (type === 'bounced') data.bounce = { type: 'Permanent', message: 'Email address missing',
    diagnosticCode: ['smtp;550 5.1.10 RESOLVER.ADR.RecipientNotFound ' + problem], ...details }
  if (type === 'failed') data.failed = { reason: problem }
  if (type === 'suppressed') data.suppressed = { reason: 'Bounced' }
  // 공백과 개행을 넣어 JSON 파싱 후 재직렬화한 본문으로 검증할 수 없게 한다.
  const body = JSON.stringify({ type: 'email.' + type, created_at: new Date().toISOString(), data }, null, 2) + '\n'
  const id = 'msg_' + randomBytes(16).toString('hex')
  const timestamp = String(Math.floor(Date.now() / 1000) + offset)
  const signature = createHmac('sha256', secret).update([id, timestamp, body].join('.')).digest('base64')
  return {
    body, headers: { 'content-type': 'application/json', 'svix-id': id,
      'svix-timestamp': timestamp, 'svix-signature': 'v1,' + signature },
  }
}

async function checkDeliveryEvents(configured) {
  const ownerKey = randomBytes(32).toString('hex')
  const secret = randomBytes(32)
  const webhookKey = 'whsec_' + secret.toString('base64')
  const mailKey = randomBytes(32)
  const digestKey = hkdfSync('sha256', mailKey, 'samyook-mail-v1', 'digest', 32)
  const hold = createHmac('sha256', digestKey).update('address:mail-delivery/hold/' + email).digest('base64')
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const bindings = {
    MAIL_KEY: mailKey.toString('hex'),
    OWNER_KEY_HASH: createHash('sha256').update(ownerKey).digest('hex'),
    SCHOOL_MAIL_MODE: 'school', MAIL_PILOT_ENABLED: '0',
    FIREBASE_MAIL_SERVICE: JSON.stringify({
      project_id: project, client_email: 'sudonghaeng-auth-mail@' + project + '.iam.gserviceaccount.com',
      private_key_id: randomBytes(20).toString('hex'),
      private_key: privateKey.export({ format: 'pem', type: 'pkcs8' }),
    }),
    ...(configured ? { RESEND_WEBHOOK_SECRET: webhookKey } : {}),
  }
  if (configured) {
    // The operator may close or replace registration while Turnstile is pending.
    await exercise('school', async ({ post, db, calls, mock }) => {
      for (const enabled of [1, 0]) {
        mock.duringVerification = () => db.prepare('UPDATE mail_service SET enabled=?, rev=rev+1').bind(enabled).run()
        await post({ ...verify, turnstileToken: randomUUID() }, 403)
        assert.deepEqual(paths(calls.splice(0)), ['/turnstile/v0/siteverify'], '설정 변경 뒤 이전 프로젝트로 발송 시도')
      }
      assert.equal(await db.prepare('SELECT COUNT(*) n FROM mail_challenges').first('n'), 0)
    }, { ...bindings, TURNSTILE_SITE_KEY: 'mock-site', TURNSTILE_SECRET_KEY: 'mock-secret' })
  }
  await exercise('school', async ctx => {
    const { mf, db, calls, mock, confirm } = ctx
    const headers = { origin, 'content-type': 'application/json', 'x-ride': '1' }
    const login = await mf.dispatchFetch(origin + '/owner', {
      method: 'POST', headers, body: JSON.stringify({ action: 'login', key: ownerKey }),
    })
    assert.equal(login.status, 200)
    const cookie = login.headers.get('set-cookie').split(';')[0]
    const privateValues = [email, token, diagnostic, access, resend, webhookKey, ownerKey, hold]
    const expiry = () => db.prepare('SELECT expires FROM auth_mail_quota WHERE bucket=?').bind(hold).first('expires')
    const expire = () => db.prepare('UPDATE auth_mail_quota SET expires=0 WHERE bucket=?').bind(hold).run()
    const sentCount = () => db.prepare("SELECT SUM(hits) n FROM auth_mail_quota WHERE bucket GLOB 'stat:*:sent'").first('n')
    async function noRetry(request, status) {
      const before = await sentCount(), attempts = calls.filter(c=>c.url.pathname==='/emails').length
      const result = await ctx.request(request, status)
      assert.equal(await sentCount(), before)
      assert.equal(calls.filter(c=>c.url.pathname==='/emails').length, attempts)
      return result.data
    }
    async function send(body, emailId = randomUUID()) {
      // 같은 수신처로 재발급하는 테스트에서만 1분 제한을 건너뛴다.
      await db.prepare('DELETE FROM auth_mail_quota WHERE expires BETWEEN ? AND ?').bind(Date.now() + 40000, Date.now() + 61000).run()
      mock.delivery = { id: emailId }
      const pin = await challenge(ctx, body)
      privateValues.push(emailId, pin.challengeId)
      return { pin, emailId }
    }
    async function status(challengeId, expected, from = origin, blocked = false) {
      const before = calls.length
      const response = await mf.dispatchFetch(mailApi + '/status', {
        method: 'POST', redirect: 'manual', body: JSON.stringify({ challengeId }),
        headers: { 'content-type': 'application/json', origin: from, 'cf-connecting-ip': '192.0.2.43' },
      })
      const text = await response.text()
      excludes(text + JSON.stringify([...response.headers]), ...privateValues, challengeId)
      assert.equal(calls.length, before, '상태 조회로 외부 호출이 발생함')
      if (from !== origin) return assert.equal(response.status, 403)
      assert.equal(response.status, 200)
      assert.match(response.headers.get('cache-control') || '', /no-store/)
      assert.deepEqual(JSON.parse(text), blocked ? { failed: true, blocked: true } : { failed: expected })
    }
    async function notify(event, accepted = true) {
      const before = calls.length
      const response = await mf.dispatchFetch(mailApi + '/webhook', { method: 'POST', redirect: 'manual', ...event })
      excludes(await response.text() + JSON.stringify([...response.headers]), ...privateValues)
      assert.equal(calls.length, before, '웹훅 처리 중 외부 호출이 발생함')
      if (accepted) assert(response.ok, '정상 웹훅 거절 ' + response.status)
      else assert(response.status >= 400 && response.status < (configured ? 500 : 600), '유효하지 않은 웹훅 응답 ' + response.status)
    }
    async function totals(delivered, pending, failed) {
      const reply = await mf.dispatchFetch(origin + '/api', { headers: { ...headers, cookie, 'x-ride-console': '1' } })
      assert.equal(reply.status, 200)
      const { mail } = await reply.json()
      const stats = mail.manager.capacity.delivery
      excludes(JSON.stringify(stats), ...privateValues)
      const {last24h} = stats
      assert.deepEqual(stats, { configured, delivered, pending, failed, reasons: stats.reasons, last24h })
      assert.equal(last24h.delivered, delivered)
      assert.equal(last24h.bounced, last24h.reasons.reduce((sum, item) => sum + item.count, 0))
      assert.deepEqual(last24h.reasons, stats.reasons.filter(r=>r.label===unknownRecipient))
      const reasons = new Map()
      for (const reason of stats.reasons) {
        const { label, count } = reason
        assert.deepEqual(reason, { label, count })
        assert(/[가-힣]/.test(label) && !reasons.has(label) && Number.isInteger(count) && count > 0)
        reasons.set(label, count)
      }
      assert.equal(stats.reasons.reduce((sum, item) => sum + item.count, 0), failed)
      return reasons
    }

    await totals(0, 0, 0)
    const first = await send(verify)
    const id = first.pin.challengeId
    const bounce = signedEvent(secret, first.emailId, 'bounced')
    await status(id, false)
    if (!configured) {
      await notify(bounce, false)
      await status(id, false)
      await confirm(first.pin, 200)
      return
    }

    await totals(0, 1, 0)
    // 발신자를 인증하지 못하거나 본문이 달라진 경우에는 승인된 요청과 같은 ID라도 반영하지 않는다.
    const missing = { ...bounce.headers }
    delete missing['svix-signature']
    await notify({ ...bounce, headers: missing }, false)
    await notify(signedEvent(randomBytes(32), first.emailId, 'bounced'), false)
    await notify(signedEvent(secret, first.emailId, 'bounced', -3600), false)
    await notify({ ...bounce, body: bounce.body.trim() }, false)
    assert.equal(await expiry(), null)
    await status(id, false)
    await totals(0, 1, 0)

    const delivered = signedEvent(secret, first.emailId, 'delivered')
    await notify(delivered)
    await notify(delivered)
    await status(id, false)
    await totals(1, 0, 0)
    await Promise.all([notify(bounce), notify(bounce)])
    const until = await expiry()
    assert.equal(until,(await db.prepare('SELECT created FROM mail_challenges WHERE id=?').bind(id).first('created')) + 86400000)
    await notify(signedEvent(secret, first.emailId, 'delivered'))
    await notify(signedEvent(secret, first.emailId, 'suppressed'))
    assert.equal(await expiry(),until)
    await noRetry(verify,422)
    await status(id, true, origin, true)
    await status(id, false, 'https://other.example.test')
    await status(randomUUID(), false)
    assert.equal((await totals(0, 0, 1)).get(unknownRecipient), 1)

    // 보류 기간이 끝나면 새 번호를 다시 요청할 수 있다.
    await expire()
    // 수신 결과가 발송 응답보다 빨라도 실제 발송과 연결될 때까지 집계하지 않는다.
    const early = randomUUID()
    await notify(signedEvent(secret, early, 'delivered'))
    await totals(0, 0, 1)
    const second = await send(verify, early)
    await totals(1, 0, 1)
    await status(id, false)
    await status(second.pin.challengeId, false)
    await notify(signedEvent(secret, second.emailId, 'suppressed'))
    await status(second.pin.challengeId, true, origin, true)
    await totals(0, 0, 2)
    await noRetry(verify,422)
    await notify(signedEvent(secret, second.emailId, 'bounced'))
    assert.equal((await totals(0, 0, 2)).get(unknownRecipient), 2)
    await db.prepare('UPDATE mail_challenges SET created=? WHERE id=?').bind(Date.now() - 301000, second.pin.challengeId).run()
    await status(second.pin.challengeId, false)

    // 배달 상태는 안내용이다. 이미 수신한 올바른 번호의 검증과 일회성은 그대로 유지한다.
    await expire()
    const third = await send(verify)
    await notify(signedEvent(secret, third.emailId, 'failed'))
    assert.equal(await expiry(), null)
    await status(third.pin.challengeId, true)
    await totals(0, 0, 3)
    calls.length = 0
    await confirm(third.pin, 200)
    checkConfirmed(calls.filter(c => c.url.origin !== 'https://oauth2.googleapis.com'), verify)
    await status(third.pin.challengeId, false)
    await confirm(third.pin, 400)

    // 비밀번호 재설정은 가입한 모의 계정과 미등록 주소 모두 같은 상태만 노출해야 한다.
    mock.user = { emailVerified: true }
    const joined = await mf.dispatchFetch(origin + '/api', {
      method: 'POST', headers,
      body: JSON.stringify({ action: 'mailConfirm', idToken: token, consent: true, kind: 'student' }),
    })
    assert.equal(joined.status, 200)
    const { session } = await joined.json()
    assert(session)
    const { data } = await ctx.request({ ...reset, email: 'other@syuin.ac.kr' }, 200)
    await status(data.challengeId, false)
    const recovery = await send(reset)
    await status(recovery.pin.challengeId, false)
    await notify(signedEvent(secret, recovery.emailId, 'bounced'))
    await status(recovery.pin.challengeId, false)
    await db.prepare('DELETE FROM auth_mail_quota WHERE expires BETWEEN ? AND ?').bind(Date.now() + 40000, Date.now() + 61000).run()
    const simulated = await noRetry(reset,200)
    await status(simulated.challengeId, false)
    await noRetry(reset,429)
    assert.equal((await totals(0, 0, 4)).get(unknownRecipient), 3)
    calls.length = 0
    await confirm(recovery.pin, 200)
    checkConfirmed(calls.filter(c => c.url.origin !== 'https://oauth2.googleapis.com'), reset)
    for (const participant of [{}, { 'x-ride-session': session }, { cookie }]) {
      const dashboard = await mf.dispatchFetch(origin + '/api', { headers: participant })
      assert.equal(dashboard.status, 200)
      const view = await dashboard.json()
      assert(!view.mail.manager)
      excludes(JSON.stringify(view), ...privateValues, unknownRecipient)
    }
    const rows = (await db.prepare('SELECT * FROM mail_deliveries').all()).results
    assert.equal(rows.length, 4)
    excludes(JSON.stringify(rows), ...privateValues, 'RecipientNotFound')
    await db.prepare('DELETE FROM auth_mail_quota').run()
    mock.user = {}
    const earlyBounce = randomUUID()
    await notify(signedEvent(secret,earlyBounce,'bounced'))
    assert.equal(await expiry(),null,'발송과 연결되지 않은 이벤트는 수신처를 차단하지 않음')
    const held = await send(verify,earlyBounce)
    await noRetry(verify,422)
    await status(held.pin.challengeId,true,origin,true)
    await expire()
    const delayed = await send(verify)
    await notify(signedEvent(secret,delayed.emailId,'bounced',0,{type:'Temporary',diagnosticCode:['451 4.3.0']}))
    await status(delayed.pin.challengeId,true)
    assert.equal(await expiry(),null,'일시 장애에는 주소 보류를 적용하지 않음')
    await notify(signedEvent(secret,delayed.emailId,'suppressed'))
    await noRetry(verify,422)
    await expire()
    // 집계 저장소가 일시적으로 빠져도 인증과 한도 제어는 그대로 작동한다.
    await db.prepare('ALTER TABLE mail_deliveries RENAME TO unavailable_deliveries').run()
    const fallback = await send(verify)
    await status(fallback.pin.challengeId, false)
    await confirm(fallback.pin, 200)
    const admin = await mf.dispatchFetch(origin + '/api', { headers: { ...headers, cookie, 'x-ride-console': '1' } })
    const { capacity } = (await admin.json()).mail.manager
    assert.equal(capacity.delivery, null)
    assert(capacity.limit > 0)
  }, bindings)
}

async function main() {
  await exercise('off', async ({ post, calls }) => {
    await post(reset, 404)
    assert.equal(calls.length, 0, '차단한 요청이 외부로 전송됨')
  })
  await exercise('link', checkAccounts)
  await exercise('link', checkConcurrent)
  await exercise('link', checkFailures)
  console.log('모의 링크 발송 · 비활성화, 출처·계정·프로젝트 확인, 가입 인증, 재설정, 링크 검사, 동시 요청 및 발송 실패 처리 통과')
  await exercise('code', checkVerifyCode)
  await exercise('code', checkResetCode)
  await exercise('code', checkLockout)
  await exercise('code', checkCodeErrors)
  console.log('모의 6자리 번호 발송 · 링크 없는 메일, 가입 인증, 재설정, 재발급·동시 사용, 만료·잠금 및 계정 불일치 처리 통과')
  await checkDeliveryEvents(false)
  await checkDeliveryEvents(true)
  console.log('메일 배달 상태 · 서명 검증, 중복 및 역순 수신, 가입자와 재설정 구분, 운영자 통계 및 개인정보 보호 통과')
}
main().catch(error => { console.error(error); process.exitCode = 1 })

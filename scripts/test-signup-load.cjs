// npm run build 후 node scripts/test-signup-load.cjs [발송 횟수 91~1500]
// 실제 Worker와 일회성 로컬 D1만 사용한다. Firebase, Turnstile, Resend는 모의 처리한다.
const assert = require('node:assert/strict')
const { createHash, generateKeyPairSync, randomBytes, randomUUID } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
if (process.platform === 'win32') {
  const scratch = path.join(root, 'work', 'signup-load')
  fs.mkdirSync(scratch, { recursive: true })
  process.env.TMP = process.env.TEMP = scratch
}
const { Miniflare, Response: MockResponse } = require('miniflare')
const dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const project = 'demo-signup-load'
const webKey = 'AIza' + 'x'.repeat(35)
const origin = 'http://127.0.0.1'
const siteKey = '0x' + 'a'.repeat(22), secretKey = '0x' + 'b'.repeat(32)
const total = Number(process.argv[2] ?? 1000)
assert(Number.isInteger(total) && total >= 91 && total <= 1500, '91~1500 사이의 발송 횟수를 입력하세요.')
const start = Date.UTC(2026, 11, 24, 12)
let now = start

// 빌드 파일을 바꾸지 않고 메모리에만 가상 시계를 둔다. 한 묶음의 요청이 모두 끝나야
// 다음 묶음으로 시간을 전진시킨다. 처리 속도는 별도로 Node에서 실측한다.
const clock = {
  type: 'ESModule', path: path.join(dist, 'local-clock.js'),
  contents: `import worker from './index.js'
    let clock
    Date.now = () => clock
    export default { fetch(req, env, ctx) {
      clock = Number(req.headers.get('x-local-clock'))
      return worker.fetch(req, env, ctx)
    } }`,
}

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

// 실제 브라우저가 Firebase signUp에서 받는 응답을 합성한다. 테스트용 토큰은
// 아래 모의 lookup에서만 조회할 수 있다. 수신처는 테스트 중 생성한 주소로 한정한다.
const accounts = new Map(), addresses = new Map(), actions = new Map()
const messages = new Map(), resets = new Map(), sessions = new Set(), proofs = new Set()
const siteverifyCases = new Map()
function signup(i) {
  const localId = 'demo-load-' + i
  const email = localId + '@syuin.ac.kr'
  const issued = Math.floor(now / 1000)
  const idToken = 'test.' + Buffer.from(JSON.stringify({
    aud: project, iss: 'https://securetoken.google.com/' + project, sub: localId, email,
    auth_time: issued, iat: issued, exp: issued + 3600, firebase: { sign_in_provider: 'password' },
  })).toString('base64url') + '.mock'
  const user = { localId, email, emailVerified: false }
  accounts.set(idToken, user)
  addresses.set(email, user)
  return { idToken, email, ip: '2001:db8:' + (i + 1).toString(16) + '::1', kind: i % 10 ? 'student' : 'alumni' }
}

// 모든 Worker 외부 요청은 여기서 끝난다. 예상 밖의 URL은 연결 없이 실패시킨다.
async function mockProvider(request) {
  assert.equal(request.method, 'POST')
  const url = new URL(request.url)
  if (url.href === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
    const form = new URLSearchParams(await request.text())
    assert.equal(form.get('secret'), secretKey)
    assert.deepEqual([...form.keys()].sort(), ['response', 'secret'], '봇 검증에 불필요한 필드 전송')
    const token = form.get('response')
    const result = { success: true, hostname: 'sudonghaeng.kr', action: 'school_mail' }
    if (siteverifyCases.has(token)) {
      const fixture = siteverifyCases.get(token)
      if (fixture === 'offline') return new MockResponse(null, { status: 503 })
      return MockResponse.json({ ...result, ...fixture })
    }
    assert(proofs.delete(token), '검증용 토큰 누락 또는 재사용')
    return MockResponse.json(result)
  }
  if (url.href === 'https://oauth2.googleapis.com/token') {
    return MockResponse.json({ access_token: 'load-test', token_type: 'Bearer', expires_in: 3600 })
  }
  const body = await request.json()
  if (url.href === 'https://api.resend.com/emails') {
    assert.equal(request.headers.get('authorization'), 'Bearer re_mock_load')
    assert.equal(body.to.length, 1)
    const [email] = body.to
    assert(addresses.has(email) && !body.cc && !body.bcc)
    const reset = body.subject.includes('비밀번호 재설정')
    const inbox = reset ? resets : messages
    assert.equal(addresses.get(email).emailVerified, reset, '가입 완료 여부와 발송 용도 불일치')
    assert(!inbox.has(email), '동일 사용자에게 같은 용도의 메일을 두 번 발송')
    const codes = body.text.match(/\b\d{6}\b/g)
    assert(codes?.length === 1 && body.html.includes(codes[0]))
    inbox.set(email, codes[0])
    return MockResponse.json({ id: randomUUID() })
  }
  assert.equal(url.origin, 'https://identitytoolkit.googleapis.com')
  if (url.pathname === '/v1/accounts:sendOobCode') {
    assert.equal(request.headers.get('authorization'), 'Bearer load-test')
    assert.equal(body.targetProjectId, project)
    const reset = body.requestType === 'PASSWORD_RESET'
    if (!reset) assert.equal(body.requestType, 'VERIFY_EMAIL')
    assert.equal(body.returnOobLink, true)
    assert((reset ? resets : messages).has(body.email))
    const oobCode = randomUUID()
    actions.set(oobCode, { user: addresses.get(body.email), requestType: body.requestType })
    return MockResponse.json({ oobCode })
  }
  assert.equal(url.searchParams.get('key'), webKey)
  if (url.pathname === '/v1/accounts:lookup') {
    assert(accounts.has(body.idToken))
    return MockResponse.json({ users: [accounts.get(body.idToken)] })
  }
  const { user, requestType } = actions.get(body.oobCode)
  assert.equal(user.emailVerified, requestType === 'PASSWORD_RESET')
  if (url.pathname === '/v1/accounts:resetPassword') {
    assert(!Object.hasOwn(body, 'newPassword'))
    return MockResponse.json({ email: user.email, requestType })
  }
  assert.equal(requestType, 'VERIFY_EMAIL')
  assert.equal(url.pathname, '/v1/accounts:update')
  user.emailVerified = true
  actions.delete(body.oobCode)
  return MockResponse.json(user)
}

async function exercise(scenario) {
  now = start
  for (const collection of [accounts, addresses, messages, resets, sessions, actions, proofs, siteverifyCases]) collection.clear()
  const ownerKey = randomBytes(32).toString('hex')
  let providerError
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const files = fs.readdirSync(dist, { recursive: true }).filter(f => f.endsWith('.js'))
  const mf = new Miniflare({
    compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
    modulesRoot: dist, modules: [clock, ...files.map(file => ({ type: 'ESModule', path: path.join(dist, file) }))],
    cf: false, d1Databases: ['DB'], d1Persist: false,
    outboundService: async request => {
      try { return await mockProvider(request) }
      catch (error) {
        providerError ??= error
        return new MockResponse(null, { status: 500 })
      }
    },
    bindings: {
      OWNER_KEY_HASH: createHash('sha256').update(ownerKey).digest('hex'),
      MAIL_KEY: randomBytes(32).toString('hex'), FIREBASE_PROJECT_ID: project, FIREBASE_WEB_KEY: webKey,
      SCHOOL_MAIL_MODE: 'school', RESEND_API_KEY: 're_mock_load',
      TURNSTILE_SITE_KEY: siteKey, TURNSTILE_SECRET_KEY: secretKey,
      FIREBASE_MAIL_SERVICE: JSON.stringify({
        project_id: project, client_email: 'sudonghaeng-auth-mail@' + project + '.iam.gserviceaccount.com',
        private_key_id: randomBytes(20).toString('hex'),
        private_key: privateKey.export({ format: 'pem', type: 'pkcs8' }),
      }),
    },
  })
  const latencies = []
  let denied = 0, challenged = 0
  async function raw(route, ip, body) {
    const res = await mf.dispatchFetch(origin + route, {
      method: 'POST', redirect: 'manual', body: JSON.stringify(body),
      headers: { origin, 'content-type': 'application/json', 'x-ride': '1',
        'cf-connecting-ip': ip, 'x-local-clock': String(now) },
    })
    if (providerError) throw providerError
    const data = await res.json()
    return { res, data }
  }

  async function post(route, ip, body) {
    const begin = performance.now()
    const { res, data } = await raw(route, ip, body)
    if (res.status === 428) {
      assert.equal(route, '/api/auth-mail')
      assert.equal(data.ok, false)
      assert.equal(data.siteKey, siteKey)
      assert(!body.turnstileToken, '정상 검증 토큰 제출 후 다시 검증 요청')
      const sent = body.requestType === 'VERIFY_EMAIL'
        ? messages.has(accounts.get(body.idToken).email) : resets.has(body.email)
      assert(!sent, '봇 검증 완료 전에 메일 발송')
      const turnstileToken = randomUUID()
      proofs.add(turnstileToken)
      challenged++
      return post(route, ip, { ...body, turnstileToken })
    }
    assert(res.status === 200 || res.status === 429 && route === '/api/auth-mail', route + ' 오류 ' + res.status)
    const limited = res.status === 429
    assert.equal(data.ok, !limited)
    if (limited) denied++
    else latencies.push(performance.now() - begin)
    return { data, wait: Number(res.headers.get('retry-after')) }
  }

  async function verify(user) {
    const { ip, email, idToken, kind } = user
    const payload = { requestType: 'VERIFY_EMAIL', idToken }
    const { data, wait } = await post('/api/auth-mail', ip, payload)
    if (!data.ok) {
      assert(!messages.has(email), '제한된 요청에서 메일 발송')
      assert(data.retryBurst && wait === 2, '순간 요청 제한 이외의 거부 발생')
      assert(Number.isSafeInteger(data.queueMs) && data.queueMs >= 2000 && data.queueMs <= 110000, '재시도 시각 누락')
      return { user, retryAt: now + data.queueMs }
    }
    assert.equal(data.expiresAt, now + 300000)
    const code = messages.get(email)
    assert(code, '인증번호 미수신')
    await post('/api/auth-mail/confirm', ip, { ...payload, challengeId: data.challengeId, code })
    const login = await post('/api', ip, { action: 'mailConfirm', consent: true, kind, idToken })
    assert(login.data.session && !sessions.has(login.data.session), '세션 중복 또는 누락')
    sessions.add(login.data.session)
  }

  async function reset({ ip, email }) {
    const payload = { requestType: 'PASSWORD_RESET', email }
    const { data } = await post('/api/auth-mail', ip, payload)
    const code = resets.get(email)
    assert(data.ok && code, '기존 계정 재설정 인증번호 발송 누락')
    const result = await post('/api/auth-mail/confirm', ip, { ...payload, challengeId: data.challengeId, code })
    // 모의 재설정용 작업 코드만 확인하고 비밀번호는 변경하지 않는다.
    const action = actions.get(result.data.oobCode)
    assert(action && action.user.email === email && action.requestType === 'PASSWORD_RESET')
    actions.delete(result.data.oobCode)
  }

  async function batches(users, task) {
    for (let i = 0; i < users.length; i += 6) {
      const results = await Promise.all(users.slice(i, i + 6).map(task))
      assert(!results.some(Boolean), '정상 속도 요청 거부')
      now += 1000
    }
  }

  // All first attempts use the same virtual instant. Bound local TCP connections,
  // then replay the assigned slots (with 0–79 ms jitter) without polling.
  async function surge(db, users) {
    const initial = now
    const waiting = []
    for (let i = 0; i < users.length; i += 24) {
      waiting.push(...(await Promise.all(users.slice(i, i + 24).map(verify))).filter(Boolean))
    }
    assert.equal(messages.size, 6)
    assert.equal(waiting.length, users.length - 6)
    waiting.sort((a, b) => a.retryAt - b.retryAt)
    assert.equal(waiting[0].retryAt, initial + 2000)
    for (const [i, item] of waiting.entries()) {
      if (i) assert(item.retryAt - waiting[i - 1].retryAt >= 200)
    }
    const last = waiting.at(-1)
    assert.deepEqual(await verify(last.user), last, '중복 요청이 예약을 두 번 사용')
    const queued = await db.prepare("SELECT bucket FROM auth_mail_quota WHERE bucket GLOB 'mail-wait:*'").all()
    assert.equal(queued.results.length, waiting.length)
    assert(queued.results.every(({bucket}) => /^mail-wait:[a-zA-Z0-9+/]{43}=$/.test(bucket)), '대기열에 주소가 남음')
    for (const [i, { user, retryAt }] of waiting.entries()) {
      now = retryAt + (i % 2 ? 79 : 0)
      assert.equal(await verify(user), undefined, '예약 시각에 재차 대기 발생')
    }
    assert.equal(messages.size, users.length)
    assert.equal(sessions.size, users.length)
    assert.equal(await db.prepare("SELECT COUNT(*) n FROM auth_mail_quota WHERE bucket GLOB 'mail-wait*'").first('n'), 0)
    console.log(users.length + '명 동시점 모의 요청, 즉시 6건 및 대기 ' + waiting.length + '건, 중복 요청 1건 재예약 없이 동일 슬롯 사용, 가상 경과 ' + (now - initial) / 1000 + '초')
    now += 1000
  }

  async function expectQuota(users, isReset = false) {
    const before = messages.size + resets.size
    const results = await Promise.all(users.map(user => post('/api/auth-mail', user.ip, isReset
      ? { requestType: 'PASSWORD_RESET', email: user.email }
      : { requestType: 'VERIFY_EMAIL', idToken: user.idToken })))
    assert(results.every(({ data, wait }) => !data.ok && !data.retryBurst && wait > 60), '일일 한도 차단 누락')
    assert.equal(messages.size + resets.size, before, '한도 초과 요청에서 발송 발생')
  }

  async function protections() {
    // 실제 운영자·메일 자격 증명과 네트워크를 사용하지 않는 독립 Worker다.
    const ownerOrigin = 'https://owner.test'
    const headers = { origin: ownerOrigin, 'x-ride': '1', 'content-type': 'application/json',
      'x-ride-console': '1', 'x-local-clock': String(now) }
    async function admin(body) {
      headers['x-local-clock'] = String(now)
      const resp = await mf.dispatchFetch(ownerOrigin + (body?.action === 'login' ? '/owner' : '/api'), {
        headers, ...(body && { method: 'POST', body: JSON.stringify(body) }),
      })
      assert.equal(resp.status, 200, '가상 운영자 API ' + (body?.action ?? '조회'))
      if (body?.action === 'login') headers.cookie = resp.headers.get('set-cookie').split(';')[0]
      const data = await resp.json()
      if (body) assert.equal(data.ok, true)
      else return data.mail.manager.capacity
    }
    await admin({ action: 'login', key: ownerKey })
    await admin({ action: 'mailCapacity', limit: 1500, days: 1, previousLimit: 90, previousUntil: 0 })
    const signupRequest = (user, turnstileToken) => raw('/api/auth-mail', user.ip,
      { requestType: 'VERIFY_EMAIL', idToken: user.idToken, turnstileToken })
    const resetRequest = (user, turnstileToken) => raw('/api/auth-mail', user.ip,
      { requestType: 'PASSWORD_RESET', email: user.email, turnstileToken })
    const users = Array.from({ length: 108 }, (_, i) => signup(i))
    await batches(users.slice(0, 100), async user => {
      const { res } = await signupRequest(user)
      assert.equal(res.status, 200)
    })
    const peak = await admin()
    assert.equal(peak.recent, 100)
    assert.equal(peak.used, 100)
    assert.equal((await signupRequest(users[100])).res.status, 428)
    for (const fixture of [{ hostname: 'other.test' }, { action: 'other' }, { success: false }, 'offline']) {
      const token = randomUUID()
      siteverifyCases.set(token, fixture)
      const { res, data } = await signupRequest(users[100], token)
      assert.equal(res.status, fixture === 'offline' ? 503 : 428)
      assert.equal(data.ok, false)
    }
    assert.equal(messages.size, 100)
    assert.equal((await admin()).used, 100)
    // Siteverify가 같은 토큰에 두 번 성공을 반환해도 로컬 D1에서 한 번만 승인해야 한다.
    const reused = randomUUID()
    siteverifyCases.set(reused, {})
    const results = await Promise.all(users.slice(100, 102).map(user => signupRequest(user, reused)))
    assert.deepEqual(results.map(({ res }) => res.status).sort(), [200, 428])
    assert.equal(messages.size, 101)
    const flood = await admin()
    assert.equal(flood.used, 101)
    assert.equal(flood.blocked.bot, 4)
    now = start + 299_000
    assert.equal((await signupRequest(users[102])).res.status, 428)
    now = start + 300_000
    assert.equal((await admin()).recent, 95)
    const user = users[102]
    const ready = await signupRequest(user)
    assert.equal(ready.res.status, 200)
    assert.equal((await signupRequest(user)).res.status, 429)
    await admin({ action: 'mailPause', paused: true, previousRevision: 0 })
    const paused = await signupRequest(users[103])
    assert.equal(paused.res.status, 503)
    assert.equal(paused.data.paused, true)
    await post('/api/auth-mail/confirm', user.ip, { requestType: 'VERIFY_EMAIL', idToken: user.idToken,
      challengeId: ready.data.challengeId, code: messages.get(user.email) })
    await post('/api', user.ip, { action: 'mailConfirm', consent: true, kind: user.kind, idToken: user.idToken })
    assert.equal((await resetRequest(user)).res.status, 503)
    assert.equal(resets.size, 0)
    assert.equal(messages.size, 102)
    const stopped = await admin()
    assert.equal(stopped.blocked.pause, 2)
    assert.equal(stopped.used, 102)
    await admin({ action: 'mailPause', paused: false, previousRevision: 1 })
    assert.equal((await signupRequest(users[103])).res.status, 200)
    // 가입용 번호와 재설정용 번호의 재발송 대기는 별개, 일일 6회는 같은 주소에 합산한다.
    assert.equal((await resetRequest(user)).res.status, 200)
    assert.equal((await resetRequest(user)).res.status, 429)
    now += 59_999
    assert.equal((await resetRequest(user)).res.status, 429)
    now += 1
    for (let i = 0; i < 4; i++) {
      assert(resets.delete(user.email))
      assert.equal((await resetRequest(user)).res.status, 428)
      const token = randomUUID()
      proofs.add(token)
      assert.equal((await resetRequest(user, token)).res.status, 200)
      now += 60_000
    }
    assert.equal((await resetRequest(user)).res.status, 429)
    assert.equal(proofs.size, 0)
    const final = await admin()
    assert.equal(final.used, 108)
    assert.equal(final.signupUsed, 103)
    assert.equal(final.recent, 4)
    assert.equal(final.blocked.rate, 3)
    assert.equal(final.blocked.quota, 1)
    assert.equal(final.hours.at(-1).sent, 108)
    console.log('봇 검증 실패·장애·중복, 5분 급증·해제, 운영자 중지·기존 번호 확인·재개, 주소별 대기·일일 한도 통과')
  }

  try {
    const db = await mf.getD1Database('DB')
    await seed(db)
    if (scenario === 'protection') return await protections()
    const shared = scenario === 'shared'
    const signupCount = shared ? 72 : Math.min(total, 1350)
    const users = Array.from({ length: signupCount }, (_, i) => signup(i))
    if (scenario === 'burst') {
      await db.prepare("INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES('school-limit-v1',1500,?)")
        .bind(Math.ceil(now / 86400000) * 86400000).run()
      await surge(db, users.slice(0, 500))
      return
    }
    if (shared) {
      // 별도 DB에서 전체 급증 기준(100건)에 이르기 전에 공용 IP만으로 발생한 검증을 확인한다.
      for (const user of users) user.ip = '192.0.2.17'
      await batches(users.slice(0, 12), verify)
      assert.equal(challenged, 0, '정상 요청에 불필요한 봇 검증 발생')
      await batches(users.slice(12), verify)
      assert(challenged > 0, '공용 IP 집중 시 봇 검증 미동작')
      assert.equal(denied, 0)
      assert.equal(proofs.size, 0)
      assert.equal(messages.size, signupCount)
      assert.equal(sessions.size, signupCount)
      assert.equal(await db.prepare('SELECT COUNT(DISTINCT student) n FROM student_sessions').first('n'), signupCount)
      console.log('공용 IP 1개로 ' + signupCount + '명 인증·로그인 성공, 모의 봇 검증 ' + challenged + '회, 차단 0건')
      return
    }
    const begin = performance.now()
    await surge(db, users.slice(0, 24))
    assert.equal(denied, 19)
    await batches(users.slice(24, 81), verify)
    assert.equal(messages.size, 81)
    await expectQuota([users[81]])
    // 운영 API나 설정을 건드리지 않고 이 프로세스의 D1에서만 임시 상향한다.
    await db.prepare("INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES('school-limit-v1',1500,?)")
      .bind(Math.ceil(now / 86400000) * 86400000).run()
    now += 1000
    await batches(users.slice(81), verify)
    assert.equal(denied, 20)
    assert.equal(messages.size, signupCount)
    assert.equal(sessions.size, signupCount)
    assert.equal(await db.prepare('SELECT COUNT(*) n FROM student_mail WHERE school=1 AND account IS NOT NULL').first('n'), signupCount)
    assert.equal(await db.prepare('SELECT COUNT(DISTINCT student) n FROM student_sessions').first('n'), signupCount)
    if (signupCount > 110) assert(challenged > 0, '신규 가입 급증 시 봇 검증 미동작')
    if (signupCount === 1350) {
      await expectQuota([signup(1351), signup(1352)])
      console.log('가입 1,350회 이후 신규 인증 동시 요청 2건 모두 발송 전 차단')
    }
    const resetCount = total - signupCount
    await batches(users.slice(0, resetCount), reset)
    assert.equal(resets.size, resetCount)
    if (total === 1500) {
      await expectQuota(users.slice(150, 152), true)
      assert.equal(denied, 24)
      console.log('재설정 150회 발송·번호 확인 성공, 총 1,500회 이후 재설정 동시 요청 2건 모두 발송 전 차단')
    }
    const elapsed = (performance.now() - begin) / 1000
    assert.equal(proofs.size, 0)
    assert.equal(actions.size, 0)
    assert.equal(latencies.length, signupCount * 3 + resetCount * 2)
    assert.equal(await db.prepare('SELECT COUNT(*) n FROM mail_challenges').first('n'), 0)
    assert(await db.prepare("SELECT 1 FROM auth_mail_quota WHERE bucket!='school-limit-v1' AND hits=?").bind(total).first())
    latencies.sort((a, b) => a - b)
    const p95 = latencies[Math.ceil(latencies.length * 0.95) - 1]
    console.log('학교 메일 가입 ' + signupCount + '명, 가상 발송 ' + (messages.size + resets.size) + '회, 로그인 ' + sessions.size + '명, 중복·누락 0건')
    console.log('24명 동시 시작, 혼잡 시 예약 재요청 성공, 기본 한도 81회 이후 가입 발송 차단과 임시 상향 확인')
    console.log('개별 IP 모의 봇 검증 ' + challenged + '회')
    console.log('성공 요청 ' + latencies.length + '건, 예상된 429 응답 ' + denied + '건, 가상 경과 ' + (now - start) / 1000 + '초')
    console.log('로컬 실측 ' + elapsed.toFixed(2) + '초, 초당 ' + (latencies.length / elapsed).toFixed(1) +
      '건 성공, 성공 요청 p95 ' + p95.toFixed(1) + 'ms (외부 통신·실제 대기 제외, 운영 처리량과 다름)')
  } finally { await mf.dispose() }
}

exercise('protection').then(() => exercise('shared')).then(() => exercise('load')).then(() => total >= 500 && exercise('burst'))
  .catch(error => { console.error(error); process.exitCode = 1 })

// npm run build 후 node scripts/test-signup-load.cjs [인원 91~1500]
// 실제 Worker와 일회성 로컬 D1만 사용한다. Firebase 가입 결과와 메일 전달은 모의 처리한다.
const assert = require('node:assert/strict')
const { generateKeyPairSync, randomBytes, randomUUID } = require('node:crypto')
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
const total = Number(process.argv[2] ?? 1000)
assert(Number.isInteger(total) && total >= 91 && total <= 1500, '91~1500 사이의 인원을 입력하세요.')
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
const messages = new Map(), sessions = new Set()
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
  return { idToken, email, ip: '2001:db8::' + (i + 1).toString(16), kind: i % 10 ? 'student' : 'alumni' }
}

// 모든 Worker 외부 요청은 여기서 끝난다. 예상 밖의 URL은 연결 없이 실패시킨다.
async function mockProvider(request) {
  assert.equal(request.method, 'POST')
  const url = new URL(request.url)
  if (url.href === 'https://oauth2.googleapis.com/token') {
    return MockResponse.json({ access_token: 'load-test', token_type: 'Bearer', expires_in: 3600 })
  }
  const body = await request.json()
  if (url.href === 'https://api.resend.com/emails') {
    assert.equal(request.headers.get('authorization'), 'Bearer re_mock_load')
    assert.equal(body.to.length, 1)
    const [email] = body.to
    assert(addresses.has(email) && !body.cc && !body.bcc)
    assert(!messages.has(email), '동일 사용자에게 두 번 발송')
    const codes = body.text.match(/\b\d{6}\b/g)
    assert(codes?.length === 1 && body.html.includes(codes[0]))
    messages.set(email, codes[0])
    return MockResponse.json({ id: randomUUID() })
  }
  assert.equal(url.origin, 'https://identitytoolkit.googleapis.com')
  if (url.pathname === '/v1/accounts:sendOobCode') {
    assert.equal(request.headers.get('authorization'), 'Bearer load-test')
    assert.equal(body.targetProjectId, project)
    assert.equal(body.requestType, 'VERIFY_EMAIL')
    assert.equal(body.returnOobLink, true)
    assert(messages.has(body.email))
    const oobCode = randomUUID()
    actions.set(oobCode, addresses.get(body.email))
    return MockResponse.json({ oobCode })
  }
  assert.equal(url.searchParams.get('key'), webKey)
  if (url.pathname === '/v1/accounts:lookup') {
    assert(accounts.has(body.idToken))
    return MockResponse.json({ users: [accounts.get(body.idToken)] })
  }
  const user = actions.get(body.oobCode)
  assert(user && !user.emailVerified)
  if (url.pathname === '/v1/accounts:resetPassword') {
    return MockResponse.json({ email: user.email, requestType: 'VERIFY_EMAIL' })
  }
  assert.equal(url.pathname, '/v1/accounts:update')
  user.emailVerified = true
  actions.delete(body.oobCode)
  return MockResponse.json(user)
}

async function exercise() {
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
      MAIL_KEY: randomBytes(32).toString('hex'), FIREBASE_PROJECT_ID: project, FIREBASE_WEB_KEY: webKey,
      SCHOOL_MAIL_MODE: 'school', RESEND_API_KEY: 're_mock_load',
      FIREBASE_MAIL_SERVICE: JSON.stringify({
        project_id: project, client_email: 'sudonghaeng-auth-mail@' + project + '.iam.gserviceaccount.com',
        private_key_id: randomBytes(20).toString('hex'),
        private_key: privateKey.export({ format: 'pem', type: 'pkcs8' }),
      }),
    },
  })
  const latencies = []
  let denied = 0
  async function post(route, ip, body) {
    const begin = performance.now()
    const res = await mf.dispatchFetch(origin + route, {
      method: 'POST', redirect: 'manual', body: JSON.stringify(body),
      headers: { origin, 'content-type': 'application/json', 'x-ride': '1',
        'cf-connecting-ip': ip, 'x-local-clock': String(now) },
    })
    if (providerError) throw providerError
    assert(res.status === 200 || res.status === 429 && route === '/api/auth-mail', route + ' 오류 ' + res.status)
    const data = await res.json()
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
      return user
    }
    assert.equal(data.expiresAt, now + 300000)
    const code = messages.get(email)
    assert(code, '인증번호 미수신')
    await post('/api/auth-mail/confirm', ip, { ...payload, challengeId: data.challengeId, code })
    const login = await post('/api', ip, { action: 'mailConfirm', consent: true, kind, idToken })
    assert(login.data.session && !sessions.has(login.data.session), '세션 중복 또는 누락')
    sessions.add(login.data.session)
  }

  try {
    const db = await mf.getD1Database('DB')
    await seed(db)
    const users = Array.from({ length: total }, (_, i) => signup(i))
    const begin = performance.now()
    // 24명이 동시에 시작한다. 한 구간에 최대 6명만 발송하고 나머지는
    // 명시적으로 미발송된 429에 한해 최대 3회 재시도한다. 지연 난수를
    // 0으로 고정해 모두가 최소 대기 시간(2초) 뒤에 다시 몰리게 한다.
    let group = users.slice(0, 24)
    while (group.length) {
      const retry = (await Promise.all(group.map(verify))).filter(Boolean)
      assert.equal(group.length - retry.length, 6, '동시 요청 제한이 적용되지 않음')
      group = retry
      now += 2000
    }
    assert.equal(denied, 36)
    for (let i = 24; i < total; i += 6) {
      if (i === 90) {
        const probe = users[i]
        const { data, wait } = await post('/api/auth-mail', probe.ip, { requestType: 'VERIFY_EMAIL', idToken: probe.idToken })
        assert(!data.ok && !data.retryBurst && wait > 60, '기본 한도 90회 초과 발송')
        assert.equal(messages.size, 90)
        // 운영 API나 설정을 건드리지 않고 이 프로세스의 D1에서만 임시 상향한다.
        await db.prepare("INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES('school-limit-v1',1500,?)")
          .bind(Math.ceil(now / 86400000) * 86400000).run()
        now += 1000
      }
      const next = await Promise.all(users.slice(i, i + 6).map(verify))
      assert(!next.some(Boolean), '정상 속도 요청 거부')
      now += 1000
    }
    const elapsed = (performance.now() - begin) / 1000
    assert.equal(denied, 37)
    assert.equal(messages.size, total)
    assert.equal(actions.size, 0)
    assert.equal(sessions.size, total)
    assert.equal(latencies.length, total * 3)
    assert.equal(await db.prepare('SELECT COUNT(*) n FROM student_mail WHERE school=1 AND account IS NOT NULL').first('n'), total)
    assert.equal(await db.prepare('SELECT COUNT(DISTINCT student) n FROM student_sessions').first('n'), total)
    assert.equal(await db.prepare('SELECT COUNT(*) n FROM mail_challenges').first('n'), 0)
    if (total === 1500) {
      // After hitting 1,500, even concurrent requests must not send anything else.
      const overflow = [signup(total + 1), signup(total + 2)]
      const results = await Promise.all(overflow.map(user => post('/api/auth-mail',user.ip,
        {requestType:'VERIFY_EMAIL',idToken:user.idToken})))
      assert(results.every(({data,wait}) => !data.ok && !data.retryBurst && wait > 60))
      assert.equal(messages.size, total)
      console.log('1,500회 이후 동시 요청 2건 모두 발송 전 차단')
    }
    // 이 시나리오에서 90회를 초과하는 카운터는 전체 사용량뿐이다.
    assert.equal(await db.prepare("SELECT MAX(hits) n FROM auth_mail_quota WHERE bucket!='school-limit-v1'").first('n'), total)
    latencies.sort((a, b) => a - b)
    const p95 = latencies[Math.ceil(latencies.length * 0.95) - 1]
    console.log('학교 메일 가입 ' + total + '명, 가상 발송 ' + messages.size + '회, 로그인 ' + sessions.size + '명, 중복·누락 0건')
    console.log('24명 동시 시작, 순간 제한 36회 모두 재시도 성공, 일일 한도 90회 차단 1회 후 1500회로 상향 확인')
    console.log('성공 요청 ' + latencies.length + '건, 예상된 429 응답 ' + denied + '건, 가상 경과 ' + (now - start) / 1000 + '초')
    console.log('로컬 실측 ' + elapsed.toFixed(2) + '초, 초당 ' + (latencies.length / elapsed).toFixed(1) +
      '건 성공, 성공 요청 p95 ' + p95.toFixed(1) + 'ms (외부 통신·실제 대기 제외, 운영 처리량과 다름)')
  } finally { await mf.dispose() }
}

exercise().catch(error => { console.error(error); process.exitCode = 1 })

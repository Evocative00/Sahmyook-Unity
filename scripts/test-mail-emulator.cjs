// 빌드 후 로컬에서만 실행. 의존성은 저장소의 package.json과 분리한다.
// npm install --prefix work/firebase-emulator --no-save --no-package-lock --ignore-scripts --no-fund --no-audit firebase-tools@16.0.1
// node scripts/test-mail-emulator.cjs
const assert = require('node:assert/strict')
const { generateKeyPairSync, randomBytes, randomUUID } = require('node:crypto')
const { once } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const scratch = path.resolve(__dirname, '../work/firebase-emulator')
if (!fs.existsSync(path.join(scratch, 'node_modules/firebase-tools/lib/emulator/auth/server.js'))) {
  throw Error('스크립트 상단의 npm install 명령으로 로컬 테스트용 Firebase CLI를 먼저 설치하세요.')
}
// Windows 격리 환경에서도 workerd가 임시 SQLite 파일을 열 수 있도록 이 프로세스에만 적용한다.
if (process.platform === 'win32') process.env.TMP = process.env.TEMP = scratch
const { Miniflare, Response: LocalResponse } = require('miniflare')
// CLI의 로그인·프로젝트 검색·업데이트 확인 없이 지정 버전의 Auth 에뮬레이터만 띄운다.
const { createApp } = require('../work/firebase-emulator/node_modules/firebase-tools/lib/emulator/auth/server.js')
const dist = path.resolve(__dirname, '../dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const project = 'demo-mail-e2e'
const webKey = 'AIza' + 'x'.repeat(35)
const origin = 'http://127.0.0.1'

async function seed(db) {
  const folder = path.resolve(__dirname, '../drizzle')
  for (const file of fs.readdirSync(folder).filter(f => f.endsWith('.sql')).sort()) {
    for (const sql of fs.readFileSync(path.join(folder, file), 'utf8').split('--> statement-breakpoint')) {
      if (sql.trim()) await db.prepare(sql.trim()).run()
    }
  }
  await db.prepare('INSERT INTO mail_service(id,secret,enabled,rev) VALUES(1,?,1,1)')
    .bind('firebase-v1:' + project + ':' + webKey).run()
  await db.prepare("INSERT INTO settings(id,name,date,place,cap,contact,accepting,funding,rev,stage) VALUES(1,'테스트','','',30000,'',1,1,1,'event')").run()
}

async function exercise(local, signupKind) {
  const email = signupKind + '-' + randomUUID() + '@syuin.ac.kr'
  const label = signupKind === 'alumni' ? '학교 메일 동문' : '재학생'
  const { jwtVerify } = await import('jose')
  // 실제 키를 읽지 않고 이 프로세스에서만 쓰는 가상 서비스 계정을 만든다.
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const service = {
    project_id: project,
    client_email: 'sudonghaeng-auth-mail@' + project + '.iam.gserviceaccount.com',
    private_key_id: randomBytes(20).toString('hex'),
    private_key: privateKey.export({ format: 'pem', type: 'pkcs8' }),
  }
  const tokens = []
  const attempts = []
  let outboundCount = 0
  const mailKey=randomBytes(32).toString('hex')
  let throttled = false
  let outboundError
  const outbox = []
  const issued = []
  const files = fs.readdirSync(dist, { recursive: true }).filter(f => f !== 'index.js' && f.endsWith('.js'))
  // 네트워크 요청은 이 함수에서만 수행한다. 호스트는 이 프로세스의 임시 루프백 포트로 고정한다.
  async function firebase(method, body, expected = 200, admin = false) {
    const url = local + '/identitytoolkit.googleapis.com/v1/accounts:' + method + (admin ? '' : '?key=' + webKey)
    const response = await fetch(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7000),
      headers: { 'content-type': 'application/json', ...(admin && { authorization: 'Bearer owner' }) },
      body: JSON.stringify(body),
    })
    assert.equal(response.status, expected, 'Firebase Auth 에뮬레이터 ' + method)
    return response.json()
  }
  // 에뮬레이터의 무서명 토큰은 마지막 구간이 비어 있다. 테스트 경계에서만 표식을
  // 붙였다가 조회 직전에 뗀다. 클레임과 서버의 토큰 형식 검사는 그대로 유지한다.
  function forWorker(token) {
    assert(token.endsWith('.'))
    return token + 'emulator'
  }
  async function outboundService(request) {
    outboundCount++
    const url = new URL(request.url)
    assert.equal(request.method, 'POST')
    if (url.href === 'https://oauth2.googleapis.com/token') {
      assert.match(request.headers.get('content-type'), /^application\/x-www-form-urlencoded/i)
      const form = new URLSearchParams(await request.text())
      assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer')
      const { payload, protectedHeader } = await jwtVerify(form.get('assertion'), publicKey, {
        algorithms: ['RS256'], issuer: service.client_email, audience: url.href, maxTokenAge: '5m',
      })
      assert.equal(protectedHeader.kid, service.private_key_id)
      assert.equal(payload.scope, 'https://www.googleapis.com/auth/identitytoolkit')
      assert.equal(payload.sub, undefined, '사용자 위임을 요청하면 안 됨')
      assert.equal(payload.exp - payload.iat, 300)
      const access = randomUUID()
      tokens.push(access)
      return LocalResponse.json({ access_token: access, token_type: 'Bearer', expires_in: 3600 })
    }
    const body = await request.json()
    if (url.href === 'https://api.resend.com/emails') {
      assert.equal(request.headers.get('authorization'), 'Bearer re_mock_emulator')
      assert.deepEqual(body.to, [email])
      if (throttled) return LocalResponse.json({ name: 'rate_limit_exceeded' }, { status: 429, headers: { 'Retry-After': '181' } })
      assert.doesNotMatch(body.html + body.text, /https?:|href\s*=|oobCode/i)
      const codes = body.text.match(/\b\d{6}\b/g)
      assert(codes?.length === 1 && body.html.includes(codes[0]))
      outbox.push(codes[0])
      return LocalResponse.json({ id: randomUUID() })
    }
    assert.equal(url.origin, 'https://identitytoolkit.googleapis.com')
    const method = url.pathname.match(/^\/v1\/accounts:(lookup|sendOobCode|resetPassword|update)$/)?.[1]
    assert(method, '예상하지 않은 Firebase 호출')
    const admin = method === 'sendOobCode'
    if (admin) {
      assert(tokens.length)
      assert.equal(request.headers.get('authorization'), 'Bearer ' + tokens.at(-1))
      assert.equal(body.returnOobLink, true)
      assert.equal(body.targetProjectId, project)
      assert.equal(body.email, email)
      attempts.push([body.requestType, tokens.length])
      // 첫 토큰을 거부하고 갱신된 토큰을 확인한 뒤에만 로컬 에뮬레이터 권한으로 변환한다.
      if (tokens.length === 1) return LocalResponse.json({ error: { code: 401 } }, { status: 401 })
      issued.push(body.requestType)
    } else {
      assert.equal(url.searchParams.get('key'), webKey)
      assert.equal(request.headers.get('authorization'), null)
      assert(!('newPassword' in body))
    }
    if (method === 'lookup') {
      assert(body.idToken.endsWith('.emulator'))
      body.idToken = body.idToken.slice(0, -'emulator'.length)
    }
    const result = await firebase(method, body, 200, admin)
    if (admin) {
      // 로컬 전용 링크의 경로만 Firebase 기본 형식으로 맞춘다. 코드와 용도는 바꾸지 않는다.
      const action = new URL(result.oobLink)
      assert.equal(action.origin + action.pathname, local + '/emulator/action')
      assert.equal(action.searchParams.get('oobCode'), result.oobCode)
      result.oobLink = 'https://' + project + '.firebaseapp.com/__/auth/action' + action.search
    }
    return LocalResponse.json(result)
  }
  const mf = new Miniflare({
    compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
    modulesRoot: dist, modules: ['index.js', ...files].map(file => ({ type: 'ESModule', path: path.join(dist, file) })),
    cf: false, d1Databases: ['DB'], d1Persist: false,
    outboundService: async req => {
      try { return await outboundService(req) }
      catch (error) {
        outboundError = error
        return new LocalResponse(null, { status: 500 })
      }
    },
    bindings: {
      MAIL_KEY: mailKey, FIREBASE_PROJECT_ID: project, FIREBASE_WEB_KEY: webKey,
      SCHOOL_MAIL_MODE: 'school', FIREBASE_MAIL_SERVICE: JSON.stringify(service), RESEND_API_KEY: 're_mock_emulator',
    },
  })
  async function request(route, body, expected = 200, session) {
    const response = await mf.dispatchFetch(origin + route, {
      redirect: 'manual', ...(body && { method: 'POST', body: JSON.stringify(body) }),
      headers: { origin, 'content-type': 'application/json', 'x-ride': '1', 'x-ride-enrollment': '1',
        ...(session && { 'x-ride-session': session }) },
    })
    if (outboundError) throw outboundError
    assert([expected].flat().includes(response.status), (body?.action || route) + ' 응답 ' + response.status +
      ' (외부 요청 ' + outboundCount + '회, 토큰 ' + tokens.length + '개)')
    return response.json()
  }
  async function start(payload) {
    const result = await request('/api/auth-mail', payload)
    assert.deepEqual(Object.keys(result).sort(), ['challengeId', 'expiresAt', 'ok'])
    assert.equal(result.ok, true)
    assert.match(result.challengeId, /^[\da-f-]{36}$/)
    assert(result.expiresAt > Date.now() && result.expiresAt <= Date.now() + 300_000)
    return result.challengeId
  }
  async function challenge(payload) {
    const before = issued.length
    const challengeId = await start(payload)
    assert(challengeId && outbox.length === 1)
    const code = outbox.shift()
    const answer = { ...payload, challengeId, code }
    const confirm = '/api/auth-mail/confirm'
    await request(confirm, { ...answer, code: code === '000000' ? '000001' : '000000' }, 400)
    assert.equal(issued.length, before, '오답에서 Firebase 작업 코드가 생성됨')
    const result = await request(confirm, answer)
    // 가입은 이미 확인된 계정(403) 또는 소모된 번호(400)로 거부될 수 있다.
    await request(confirm, answer, payload.requestType === 'VERIFY_EMAIL' ? [400, 403] : 400)
    assert.equal(issued.length, before + 1)
    assert.equal(issued.at(-1), payload.requestType)
    return result
  }
  const login = (token, status, kind = signupKind) => request('/api', {
    action: 'mailConfirm', idToken: forWorker(token), consent: true, kind,
  }, status)
  async function checkEnrollment(session) {
    assert(session)
    const state = await request('/api', null, 200, session)
    assert(state.mail.verified && state.mail.school)
    assert.equal(state.mail.pilot, 'school')
    assert.equal(state.enrollment.state, 'none')
    for (const action of ['apply', 'taxiJoin']) {
      const denied = await request('/api', {
        action, consent: true, configRev: state.config.rev, inbound: 1000, outbound: 0,
        ...(action === 'apply' ? {
          payout: require('./payout-fixture.cjs'),
          photos: ['data:image/jpeg;base64,' + Buffer.from([255, 216, 7, 255, 217]).toString('base64')],
          receipts: [{ kind: 'other' }],
        } : {}),
      }, 403, session)
      assert.match(denied.error, /수윙스/)
    }
  }
  try {
    const db = await mf.getD1Database('DB')
    await seed(db)
    const unregistered = { requestType: 'PASSWORD_RESET', email: 'unknown-' + randomUUID() + '@syuin.ac.kr' }
    const challengeId = await start(unregistered)
    await request('/api/auth-mail/confirm', { ...unregistered, challengeId, code: '000000' }, 400)
    assert.equal(outboundCount, 0, '미가입 주소가 외부 서비스로 전송됨')
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM mail_challenges').first('n'), 0)
    const credentials = { email, password: randomBytes(16).toString('hex'), returnSecureToken: true }
    const account = await firebase('signUp', credentials)
    await login(account.idToken, 403)
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM student_mail').first('n'), 0)
    const verified = await challenge({ requestType: 'VERIFY_EMAIL', idToken: forWorker(account.idToken) })
    assert(verified.ok && !verified.oobCode)
    assert.deepEqual(attempts, [['VERIFY_EMAIL', 1], ['VERIFY_EMAIL', 2]])
    if (signupKind === 'student') console.log('미가입 주소 외부 발송 차단, 서비스 계정 서명·권한 범위·401 응답 후 토큰 1회 갱신 확인')
    const first = await login(account.idToken)
    // school은 주소의 소속만 표시한다. 동문으로 가입해도 학교 메일로 재설정할 수 있어야 한다.
    const member = () => db.prepare('SELECT student FROM student_mail WHERE school=1 AND account IS NOT NULL').first('student')
    const student = await member()
    assert(student)
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM enrollments').first('n'), 0)
    await checkEnrollment(first.session)
    console.log(label + ' 가입 → 번호 확인 → 삼육동행 로그인 성공, 수윙스 승인 전 교통비·택시 신청 차단 확인')

    const { oobCode } = await challenge({ requestType: 'PASSWORD_RESET', email })
    assert(oobCode)
    assert.equal(tokens.length, 2, '갱신한 토큰을 다시 사용하지 않음')
    assert.deepEqual(attempts.slice(2), [['PASSWORD_RESET', 2]])
    const newPassword = randomBytes(16).toString('hex')
    await firebase('resetPassword', { oobCode, newPassword })
    await firebase('resetPassword', { oobCode, newPassword: credentials.password }, 400)
    await firebase('signInWithPassword', credentials, 400)
    const changed = await firebase('signInWithPassword', { ...credentials, password: newPassword })
    assert.equal(changed.localId, account.localId)
    // 일반 로그인은 가입 유형을 다시 묻지 않고 학교 주소에서 유형을 추론한다.
    const second = await login(changed.idToken, 200, 'student')
    assert.notEqual(first.session, second.session)
    await checkEnrollment(second.session)
    assert.equal(await member(), student)
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM student_mail').first('n'), 1)
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM mail_challenges').first('n'), 0)
    console.log(label + ' 재설정 번호 확인 → 비밀번호 변경 → 새 비밀번호 로그인 성공, 이전 비밀번호·코드 재사용 차단 확인')
    if (signupKind === 'alumni') return
    const primary = 'https://sudonghaeng.kr'
    const route = primary + '/api/auth-mail'
    assert.deepEqual(await (await mf.dispatchFetch(route)).json(), {delivery:'school'})
    assert.equal((await mf.dispatchFetch(route + '/check', {method:'POST'})).status, 404)
    const post = () => mf.dispatchFetch(route, {
      method:'POST', headers:{origin:primary,'content-type':'application/json'},
      body:JSON.stringify({requestType:'PASSWORD_RESET',email})
    })
    // Simulate the last daily reservation without sending another 89 messages.
    await db.prepare('DELETE FROM auth_mail_quota').run()
    await start({ requestType:'PASSWORD_RESET', email })
    const count=outboundCount
    const tomorrow = Math.ceil(Date.now()/86400000)*86400000
    await db.prepare('DELETE FROM auth_mail_quota WHERE expires<>?').bind(tomorrow).run()
    assert.equal(await db.prepare("SELECT count(*) n FROM auth_mail_quota WHERE bucket NOT GLOB 'stat:*' AND bucket NOT GLOB 'last5:*'").first('n'),3)
    // Derive the aggregate test bucket without touching the per-address counter.
    const {hkdfSync,createHmac} = require('node:crypto')
    const digestKey=hkdfSync('sha256',Buffer.from(mailKey,'hex'),'samyook-mail-v1','digest',32)
    const bucket=createHmac('sha256',digestKey).update('address:pilot:school-total').digest('base64')
    await db.prepare('UPDATE auth_mail_quota SET hits=90 WHERE bucket=?').bind(bucket).run()
    assert.equal((await post()).status,429)
    assert.equal(outboundCount,count)
    await db.prepare('DELETE FROM auth_mail_quota').run()
    throttled=true
    const rejected=await post()
    assert.equal(rejected.status,429)
    assert.equal(rejected.headers.get('retry-after'),'181')
    await db.prepare('DELETE FROM auth_mail_quota WHERE expires<?').bind(Date.now()+61000).run()
    assert.equal((await post()).status,429)
    assert.equal(outboundCount,count+1)
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM mail_challenges').first('n'),0)
    console.log('하루 90통 발송 제한, Resend 429 대기 시간과 추가 발송 차단 확인')
  } finally { await mf.dispose() }
}

async function main() {
  const app = await createApp(project)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const local = origin + ':' + server.address().port
    await exercise(local, 'student')
    await exercise(local, 'alumni')
  }
  finally { server.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })

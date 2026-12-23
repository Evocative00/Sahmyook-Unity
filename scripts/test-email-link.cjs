// 빌드된 Worker와 메모리 D1만 사용한다. 메일 미리보기 요청은 인증 코드를 소비하면 안 된다.
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { Miniflare } = require('miniflare')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const files = fs.readdirSync(dist, { recursive: true }).filter(f => f !== 'index.js' && f.endsWith('.js'))
const project = 'test-school-42'
const key = 'AIza' + 'a'.repeat(35)
const otherKey = 'AIza' + 'b'.repeat(35)
const code = 'MOCK_CHECK_ONLY'
const otherHost = 'untrusted.example.test'

async function seed(db) {
  const migrations = path.join(root, 'drizzle')
  for (const file of fs.readdirSync(migrations).filter(f => f.endsWith('.sql')).sort()) {
    for (const sql of fs.readFileSync(path.join(migrations, file), 'utf8').split('--> statement-breakpoint')) {
      if (sql.trim()) await db.prepare(sql.trim()).run()
    }
  }
  await db.prepare('INSERT INTO mail_service(id,secret,enabled,rev) VALUES(1,?,1,1)')
    .bind('firebase-v1:' + project + ':' + key).run()
}

// 실제 응답 스크립트를 격리해 실행한다. 브라우저의 통신과 화면 이동은 기록만 한다.
async function checkBrowser(html, csp, url, label) {
  const script = html.match(/<script nonce="([^"]+)">([\s\S]*?)<\/script>/)
  assert(script && csp.includes("script-src 'nonce-" + script[1] + "'"), label + ' 스크립트 nonce 불일치')
  const info = { email: 'mock-student@syuin.ac.kr', requestType: 'VERIFY_EMAIL' }
  const manual = !url.search
  function open(replies) {
    const calls = [], history = [], redirects = []
    const elements = {
      title: {}, message: {}, confirm: { hidden: true },
      manual: { hidden: true }, link: { value: '' }, prepare: {},
    }
    vm.runInNewContext(script[2], {
      URL, URLSearchParams, AbortSignal,
      document: { getElementById: id => elements[id] },
      history: { replaceState: (state, title, path) => history.push([state, path]) },
      location: { search: url.search, replace: href => redirects.push(href) },
      fetch: async (href, options) => {
        const data = replies[calls.length]
        calls.push({ href, options })
        return { ok: !data?.error, json: async () => data }
      },
    }, { timeout: 1000 })
    if (!manual || history.length) assert.deepEqual(history, [[null, '/auth/email']], label + ' 주소 표시줄에 인증 정보 잔존')
    assert.equal(calls.length, 0, label + ' 클릭 전 인증 요청')
    assert.equal(redirects.length, 0, label + ' 클릭 전 화면 이동')
    assert.equal(elements.manual.hidden, !manual, label + ' 링크 입력란 표시 오류')
    assert.equal(elements.confirm.hidden, manual, label + ' 확인 버튼 표시 오류')
    return { calls, redirects, button: elements.confirm, title: elements.title, elements }
  }

  async function verifyReset({ button, calls, redirects }, test, expectedCode) {
    await button.onclick()
    assert.equal(calls.length, 0, test + ' 비밀번호 재설정 요청을 직접 전송함')
    const dest = new URL('https://' + project + '.firebaseapp.com/__/auth/action')
    dest.search = new URLSearchParams({ mode: 'resetPassword', oobCode: expectedCode, apiKey: key, lang: 'ko' })
    assert.deepEqual(redirects, [dest.href], test + ' 신뢰한 Firebase 페이지로만 이동해야 함')
  }
  if (url.searchParams.get('mode') === 'resetPassword') return verifyReset(open([]), label, code)

  async function verify(view, test, count, success, expectedCode) {
    const { button, calls, redirects, title } = view
    await Promise.all([button.onclick(), button.onclick()])
    assert.equal(calls.length, count, test + ' 요청 횟수 오류')
    for (const [index, { href, options }] of calls.entries()) {
      const action = index === 0 ? 'resetPassword' : 'update'
      assert.equal(href, 'https://identitytoolkit.googleapis.com/v1/accounts:' + action + '?key=' + key, test)
      assert.equal(options.method, 'POST', test)
      assert.equal(options.credentials, 'omit', test)
      assert.equal(options.referrerPolicy, 'no-referrer', test)
      assert.equal(options.redirect, 'error', test)
      assert.deepEqual(JSON.parse(options.body), { oobCode: expectedCode }, test + ' 코드 이외의 값 전송')
    }
    assert.equal(redirects.length, 0, test)
    assert.equal(button.hidden, true, test)
    assert.equal(title.textContent, success ? '학교 이메일 확인 완료' : '링크를 다시 확인해 주세요', test)
  }

  if (manual) {
    for (const id of ['manual', 'link', 'prepare']) assert(html.includes('id="' + id + '"'), label + ' 요소 누락 ' + id)
    const direct = 'https://' + project + '.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=fake&apiKey=&lang=ko'
    const wrap = link => 'https://kor01.safelinks.protection.outlook.com/?url=' + encodeURIComponent(link)
    const foreign = direct.replace(project, 'other-school')
    const reset = direct.replace('verifyEmail', 'resetPassword').replace('apiKey=', 'apiKey=' + otherKey)
      + '&continueUrl=' + encodeURIComponent('https://' + otherHost + '/next')
    for (const [name, pasted, mode, expectedCode = 'fake'] of [
      ['Firebase 원본', direct, 'verifyEmail'],
      ['Outlook 링크', wrap(direct), 'verifyEmail'],
      ['소문자 s가 있는 코드', direct.replace('fake', 'sample'), 'verifyEmail', 'sample'],
      ['비밀번호 재설정', reset, 'resetPassword'],
      ['Outlook 비밀번호 재설정', wrap(reset), 'resetPassword'],
      ['잘못된 주소', 'invalid'],
      ['HTTP 원본', direct.replace('https:', 'http:')],
      ['다른 프로젝트', foreign],
      ['다른 경로', direct.replace('/__/auth/action', '/other')],
      ['허용하지 않은 계정 복구', direct.replace('verifyEmail', 'recoverEmail')],
      ['코드 누락', direct.replace('fake', '')],
      ['공백이 있는 코드', direct.replace('fake', 'fa%20ke')],
      ['중복 코드', direct + '&oobCode=other'],
      ['Outlook 내부의 다른 프로젝트', wrap(foreign)],
      ['Outlook 중첩', wrap(wrap(direct))],
      ['Outlook 유사 주소', wrap(direct).replace('outlook.com', 'outlook.com.' + otherHost)],
      ['HTTP Outlook 링크', wrap(direct).replace('https:', 'http:')],
    ]) {
      const test = label + ' · ' + name
      const view = open([info, {}])
      const { link, prepare } = view.elements
      link.value = pasted
      const ready = prepare.onclick()
      assert.equal(link.value, '', test + ' 입력한 링크가 남아 있음')
      await ready
      assert.equal(view.button.hidden, !mode, test + ' 확인 버튼 표시 오류')
      assert.equal(view.calls.length, 0, test + ' 확인 전 요청')
      assert.equal(view.redirects.length, 0, test + ' 확인 전 화면 이동')
      if (mode === 'verifyEmail') await verify(view, test, 2, true, expectedCode)
      if (mode === 'resetPassword') await verifyReset(view, test, expectedCode)
    }
    return
  }

  const expired = { error: { message: 'EXPIRED_OOB_CODE' } }
  for (const [name, replies, success] of [
    ['인증 성공', [info, {}], true],
    ['조회 전 만료', [expired], false],
    ['조회 후 만료', [info, expired], false],
    ['다른 유형 거절', [{ ...info, requestType: 'PASSWORD_RESET' }], false],
    ['개인 메일의 학교 인증 거절', [{ ...info, email: 'alumni@example.test' }], false],
  ]) {
    await verify(open(replies), label + ' · ' + name, replies.length, success, code)
  }
}

async function exercise(withBindings) {
  const source = withBindings ? '환경 변수와 D1' : 'D1 단독'
  let outbound = 0
  const mf = new Miniflare({
    compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
    modulesRoot: dist,
    modules: ['index.js', ...files].map(file => ({ type: 'ESModule', path: path.join(dist, file) })),
    d1Databases: ['DB'], d1Persist: false,
    bindings: {
      MAIL_KEY: randomBytes(32).toString('hex'),
      ...(withBindings ? { FIREBASE_PROJECT_ID: project, FIREBASE_WEB_KEY: key } : {}),
    },
    outboundService: () => { outbound++; throw Error('메일 링크 조회 중 외부 요청 차단') },
  })
  async function check(mode, method, untrusted = false) {
    const url = new URL('https://owner.test/auth/email')
    if (mode) url.search = new URLSearchParams({ mode, oobCode: code, apiKey: untrusted ? otherKey : '', lang: 'ko' })
    if (untrusted) url.searchParams.set('continueUrl', 'https://' + otherHost + '/next')
    const label = [source, mode || '직접 입력', method, untrusted ? '외부 키와 이동 주소' : '빈 키'].join(' · ')
    const res = await mf.dispatchFetch(url.href, { method, redirect: 'manual' })
    const body = await res.text()
    assert.equal(outbound, 0, label + ' 외부 요청 발생')
    assert.equal(res.status, 200, label)
    assert.match(res.headers.get('content-type') || '', /^text\/html\b/i, label)
    assert.match(res.headers.get('cache-control') || '', /\bno-store\b/i, label)
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer', label)
    const csp = res.headers.get('content-security-policy') || ''
    assert.match(csp, /(?:^|;)\s*frame-ancestors\s+'none'\s*(?:;|$)/i, label)
    for (const value of [code, otherKey, otherHost]) {
      assert(!body.includes(value) && ![...res.headers.values()].some(h => h.includes(value)), label + ' URL 입력값 노출')
    }
    if (method === 'HEAD') {
      assert.equal(body, '', label)
    } else {
      assert.match(body, /삼육동행/, label)
      assert(body.includes(key), label + ' 연결된 Firebase 웹 키 누락')
      await checkBrowser(body, csp, url, label)
    }
  }
  try {
    await seed(await mf.getD1Database('DB'))
    await check('', 'GET')
    for (const mode of ['verifyEmail', 'resetPassword']) {
      await check(mode, 'GET')
      await check(mode, 'HEAD')
      await check(mode, 'GET', true)
    }
    console.log(source + ' · 메일 미리보기, 직접 입력 및 Outlook 링크, 보안 헤더, 인증 성공·만료·유형 거절, 비밀번호 재설정 이동 검사 통과')
  } finally { await mf.dispose() }
}

exercise(true).then(() => exercise(false)).catch(error => { console.error(error); process.exitCode = 1 })

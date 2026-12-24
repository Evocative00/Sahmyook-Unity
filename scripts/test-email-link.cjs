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
  const alumni = { ...info, email: 'alumni@example.test' }
  const resetInfo = { ...info, requestType: 'PASSWORD_RESET' }
  const expired = { error: { message: 'EXPIRED_OOB_CODE' } }
  const invalidTitle = '링크를 다시 확인해 주세요'
  const schoolTitle = '학교 이메일 확인 완료'
  const password = 'Example!1234'
  const mode = url.searchParams.get('mode')
  const manual = !url.search
  function open(replies) {
    const calls = [], history = [], redirects = []
    const elements = Object.create(null)
    for (const [tag, id] of html.matchAll(/<[^<>]*?\sid="([^"]+)"[^<>]*>/g)) {
      elements[id] = { hidden: /\shidden\b/.test(tag), value: '', textContent: '', disabled: false, focus() {} }
    }
    for (const id of ['title', 'message', 'confirm', 'manual', 'link', 'prepare', 'reset', 'password', 'repeat', 'save', 'error', 'login']) {
      assert(elements[id], label + ' 요소 누락 ' + id)
    }
    elements.reset.reset = () => { elements.password.value = elements.repeat.value = '' }
    vm.runInNewContext(script[2], {
      URL, URLSearchParams, AbortSignal,
      document: { getElementById: id => elements[id] },
      history: { replaceState: (state, title, path) => history.push([state, path]) },
      location: { search: url.search, href: url.href, origin: url.origin, replace: href => redirects.push(href) },
      fetch: async (href, options) => {
        const data = replies[calls.length]
        calls.push({ href, options })
        return { ok: !data?.error, json: async () => data }
      },
    }, { timeout: 1000 })
    if (!manual || history.length) assert.deepEqual(history, [[null, '/auth/email']], label + ' 주소 표시줄에 인증 정보 잔존')
    assert.equal(calls.length, 0, label + ' 클릭 전 인증 요청')
    assert.equal(redirects.length, 0, label + ' 클릭 전 화면 이동')
    if (!url.searchParams.has('return')) {
      assert.equal(elements.manual.hidden, !manual, label + ' 링크 입력란 표시 오류')
      assert.equal(elements.confirm.hidden, manual || mode === 'resetPassword', label + ' 확인 버튼 표시 오류')
    }
    assert.equal(elements.reset.hidden, mode !== 'resetPassword', label + ' 재설정 양식 표시 오류')
    return { calls, redirects, button: elements.confirm, title: elements.title, elements }
  }

  if (url.searchParams.has('return')) {
    const { title } = open([])
    assert.doesNotMatch(title.textContent, /완료/, label + ' 코드 없이 성공 표시')
    return
  }
  if (['recoverEmail', 'verifyAndChangeEmail', 'revertSecondFactorAddition'].includes(mode)) {
    const { button, calls, redirects } = open([])
    await button.onclick()
    assert.equal(calls.length, 0, label + ' 계정 복구 요청을 직접 보냄')
    const dest = new URL('https://' + project + '.firebaseapp.com/__/auth/action')
    dest.search = new URLSearchParams({ mode, oobCode: code, apiKey: key, lang: 'ko' })
    assert.deepEqual(redirects, [dest.href], label + ' 신뢰한 Firebase 페이지로만 이동해야 함')
    return
  }

  function checkCalls({ calls, redirects }, test, count, expectedCode, reset = false) {
    assert.equal(calls.length, count, test + ' 요청 횟수 오류')
    for (const [index, { href, options }] of calls.entries()) {
      const action = index === 0 || reset ? 'resetPassword' : 'update'
      assert.equal(href, 'https://identitytoolkit.googleapis.com/v1/accounts:' + action + '?key=' + key, test)
      assert.equal(options.method, 'POST', test)
      assert.equal(options.credentials, 'omit', test)
      assert.equal(options.referrerPolicy, 'no-referrer', test)
      assert.equal(options.redirect, 'error', test)
      const payload = { oobCode: expectedCode }
      if (reset && index === 1) payload.newPassword = password
      assert.deepEqual(JSON.parse(options.body), payload, test + ' 요청 본문 오류')
    }
    assert.equal(redirects.length, 0, test + ' 예기치 않은 화면 이동')
  }
  async function verify(view, test, count, expectedTitle, expectedCode) {
    const { button, title } = view
    await Promise.all([button.onclick(), button.onclick()])
    checkCalls(view, test, count, expectedCode)
    assert.equal(button.hidden, true, test)
    assert.equal(title.textContent, expectedTitle, test)
    if (expectedTitle === '이메일 확인 완료') {
      assert.doesNotMatch(view.elements.message.textContent, /수윙스|재학 인증 완료|학교 이메일 확인 완료/, test)
    }
  }

  function submit(elements) {
    let prevented = false
    const result = elements.reset.onsubmit({ preventDefault() { prevented = true } })
    assert(prevented, label + ' 기본 폼 전송 차단 필요')
    return result
  }
  function enterPassword(elements, first = password, second = first) {
    elements.password.value = first
    elements.repeat.value = second
  }
  async function verifyReset(view, test, expectedCode, count = 2, success = true) {
    const { elements, title } = view
    assert.equal(elements.reset.hidden, false, test)
    enterPassword(elements)
    await Promise.all([submit(elements), submit(elements)])
    checkCalls(view, test, count, expectedCode, true)
    assert.equal(title.textContent, success ? '비밀번호 변경 완료' : invalidTitle, test)
    if (success) {
      assert.equal(elements.reset.hidden, true, test)
      assert.equal(elements.password.value, '', test)
      assert.equal(elements.repeat.value, '', test)
    }
  }

  if (mode === 'resetPassword') {
    for (const [name, first, second] of [
      ['8자 미만', 'short'],
      ['256자 초과', 'a'.repeat(257)],
      ['재입력 불일치', password, 'Mismatched!1234'],
    ]) {
      const view = open([])
      enterPassword(view.elements, first, second)
      await submit(view.elements)
      checkCalls(view, label + ' · ' + name, 0, code, true)
      assert(!view.elements.reset.hidden && !view.elements.save.disabled && view.elements.error.textContent, name)
    }
    for (const [name, replies, success] of [
      ['재학생 비밀번호 변경', [resetInfo, {}], true],
      ['동문 비밀번호 변경', [{ ...resetInfo, email: alumni.email }, {}], true],
      ['조회 전 만료', [expired], false],
      ['조회 후 만료', [resetInfo, expired], false],
      ['인증용 코드로 비밀번호 변경 거절', [info], false],
    ]) {
      await verifyReset(open(replies), label + ' · ' + name, code, replies.length, success)
    }
    const weak = open([resetInfo, { error: { message: 'WEAK_PASSWORD' } }])
    enterPassword(weak.elements)
    await submit(weak.elements)
    checkCalls(weak, label + ' · 비밀번호 규칙 미충족', 2, code, true)
    assert(!weak.elements.reset.hidden && !weak.elements.save.disabled && weak.elements.error.textContent, label + ' 비밀번호 규칙 오류 시 재시도 가능')
    return
  }

  if (manual) {
    const direct = 'https://' + project + '.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=fake&apiKey=&lang=ko'
    const own = direct.replace('https://' + project + '.firebaseapp.com/__/auth/action', 'https://sudonghaeng.kr/auth/email')
    const ownReset = own.replace('verifyEmail', 'resetPassword')
    const wrap = link => 'https://kor01.safelinks.protection.outlook.com/?url=' + encodeURIComponent(link)
    const foreign = direct.replace(project, 'other-school')
    const reset = direct.replace('verifyEmail', 'resetPassword').replace('apiKey=', 'apiKey=' + otherKey)
      + '&continueUrl=' + encodeURIComponent('https://' + otherHost + '/next')
    for (const [name, pasted, mode, expectedCode = 'fake'] of [
      ['Firebase 원본', direct, 'verifyEmail'],
      ['Outlook 링크', wrap(direct), 'verifyEmail'],
      ['삼육동행 원본', own, 'verifyEmail'],
      ['삼육동행 Outlook 링크', wrap(own), 'verifyEmail'],
      ['삼육동행 비밀번호 재설정', ownReset, 'resetPassword'],
      ['삼육동행 Outlook 비밀번호 재설정', wrap(ownReset), 'resetPassword'],
      ['소문자 s가 있는 코드', direct.replace('fake', 'sample'), 'verifyEmail', 'sample'],
      ['비밀번호 재설정', reset, 'resetPassword'],
      ['Outlook 비밀번호 재설정', wrap(reset), 'resetPassword'],
      ['잘못된 주소', 'invalid'],
      ['HTTP 원본', direct.replace('https:', 'http:')],
      ['다른 프로젝트', foreign],
      ['다른 경로', direct.replace('/__/auth/action', '/other')],
      ['삼육동행 유사 주소', own.replace('.kr', '.kr.' + otherHost)],
      ['삼육동행 다른 경로', own.replace('/auth/email', '/other')],
      ['삼육동행 중복 모드', own + '&mode=resetPassword'],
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
      const view = open([mode === 'resetPassword' ? resetInfo : info, {}])
      const { link, prepare } = view.elements
      link.value = pasted
      const ready = prepare.onclick()
      assert.equal(link.value, '', test + ' 입력한 링크가 남아 있음')
      await ready
      assert.equal(view.button.hidden, mode !== 'verifyEmail', test + ' 확인 버튼 표시 오류')
      assert.equal(view.elements.reset.hidden, mode !== 'resetPassword', test + ' 재설정 양식 표시 오류')
      assert.equal(view.calls.length, 0, test + ' 확인 전 요청')
      assert.equal(view.redirects.length, 0, test + ' 확인 전 화면 이동')
      if (mode === 'verifyEmail') await verify(view, test, 2, schoolTitle, expectedCode)
      if (mode === 'resetPassword') await verifyReset(view, test, expectedCode)
    }
    return
  }

  for (const [name, replies, expectedTitle] of [
    ['학교 메일 확인', [info, {}], schoolTitle],
    ['동문 개인 메일 확인', [alumni, {}], '이메일 확인 완료'],
    ['조회 전 만료', [expired], invalidTitle],
    ['조회 후 만료', [info, expired], invalidTitle],
    ['다른 유형 거절', [resetInfo], invalidTitle],
  ]) {
    await verify(open(replies), label + ' · ' + name, replies.length, expectedTitle, code)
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
    if (mode.startsWith('return=')) url.search = mode
    else if (mode) url.search = new URLSearchParams({ mode, oobCode: code, apiKey: untrusted ? otherKey : '', lang: 'ko' })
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
      assert.match(body, /<header>[\s\S]*?href="tel:112"[\s\S]*?<\/header>/, label + ' 긴급 전화 링크')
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
      await check('return=' + mode, 'GET')
    }
    for (const mode of ['recoverEmail', 'verifyAndChangeEmail', 'revertSecondFactorAddition']) await check(mode, 'GET', true)
    console.log(source + ' · 메일 미리보기, 삼육동행·Firebase·Outlook 링크, 보안 헤더, 학교·동문 인증, 비밀번호 변경과 계정 복구 검사 통과')
  } finally { await mf.dispose() }
}

exercise(true).then(() => exercise(false)).catch(error => { console.error(error); process.exitCode = 1 })

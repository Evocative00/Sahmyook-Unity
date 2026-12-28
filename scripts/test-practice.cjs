// Run against the compiled Worker with two disposable Miniflare D1 databases.
// All accounts, receipts, balances, and keys are synthetic. Never use live bindings.
const assert = require('node:assert/strict')
const payout = require('./payout-fixture.cjs')
const { randomBytes, createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Miniflare } = require('miniflare')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const files = fs.readdirSync(dist, { recursive: true }).filter(f => f !== 'index.js' && f.endsWith('.js'))
const origin = 'https://practice.test'
const hex = () => randomBytes(32).toString('hex')
const digest = (value, format = 'hex') => createHash('sha256').update(value).digest(format)
const consoleView = { 'x-ride-console': '1' }
const route = role => '/api/practice?role=' + role
const admin = route('admin'), student = route('student'), donor = route('donor')
const start = { action: 'start' }, reset = { action: 'reset' }
const ref = ({ id, rev }) => ({ id, rev })
const receipt = n => Buffer.from([255, 216, 1, n, 3, 255, 217])
const bill = (configRev, photo) => ({
  action: 'apply', configRev, inbound: 2100, outbound: 1400, consent: true,
  photos: ['data:image/jpeg;base64,' + photo.toString('base64')],
})

async function migrate(db) {
  const dir = path.join(root, 'drizzle')
  for (const file of fs.readdirSync(dir).filter(file => file.endsWith('.sql')).sort()) {
    const statements = fs.readFileSync(path.join(dir, file), 'utf8').split('--> statement-breakpoint')
      .map(sql => sql.trim()).filter(Boolean)
    if (statements.length) await db.batch(statements.map(sql => db.prepare(sql)))
  }
}
async function markPractice(db) {
  await db.prepare('CREATE TABLE practice_instance(id INTEGER PRIMARY KEY CHECK(id=1))').run()
  await db.prepare('INSERT INTO practice_instance(id) VALUES(1)').run()
}

async function exercise(mode) {
  const enabled = mode !== 'missing'
  const sites = mode === 'sites'
  const key = hex()
  let outbound = 0
  const mf = new Miniflare({
    compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
    modulesRoot: dist,
    modules: ['index.js', ...files].map(file => ({ type: 'ESModule', path: path.join(dist, file) })),
    d1Databases: enabled ? ['DB', 'PRACTICE_DB'] : ['DB'], d1Persist: false,
    bindings: {
      FREE_PROOFS: '1', OWNER_KEY_HASH: digest(key), MAIL_KEY: hex(), PAYMENT_KEY: hex(),
      ...(sites ? { TRUST_SITES_AUTH: '1', ADMIN_EMAIL: 'admin@example.test' } : {}),
    },
    outboundService: () => { outbound++; throw Error('Unexpected outbound request') },
  })
  async function request(url, headers = {}, body) {
    const res = await mf.dispatchFetch(origin + url, {
      headers: { ...(body ? { origin, 'content-type': 'application/json', 'x-ride': '1' } : {}), ...headers },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    })
    if (!sites) assert.match(res.headers.get('cache-control') || '', /no-store/)
    return res
  }
  async function json(url, headers, body) {
    const res = await request(url, headers, body)
    const data = await res.json()
    assert.equal(res.status, 200, [url, body?.action || 'GET', res.status, data.error].join(' '))
    return data
  }
  async function denied(url, headers, body, statuses = [401, 403]) {
    const res = await request(url, headers, body)
    assert(statuses.includes(res.status), [url, body?.action || 'GET', res.status].join(' '))
    await res.arrayBuffer()
  }
  async function page(headers, expected) {
    // Inspect the redirect itself when practice is unavailable. Following it
    // would test the /admin shell instead of the disabled practice route.
    const res = await mf.dispatchFetch(origin + '/admin/practice', { headers, redirect: 'manual' })
    const html = await res.text()
    assert(res.status < 400)
    if (!sites) assert.match(res.headers.get('cache-control') || '', /no-store/)
    if (expected === 'disabled') {
      assert(res.status >= 300)
      assert.equal(new URL(res.headers.get('location'), origin).href, origin + '/admin')
    }
    assert.equal(res.headers.get('x-admin-shell'), expected === 'disabled' ? null : '1')
    assert.equal(html.includes('data-owner-practice="true"'), expected === 'practice')
    if (expected !== 'disabled') {
      assert.equal(res.status, 200)
      assert.equal(html.includes('data-owner-login="true"'), expected === 'login')
      assert(!html.includes('data-owner-console="true"'))
      assert.match(res.headers.get('content-type') || '', /^text\/html\b/i)
      assert.equal(res.headers.get('x-frame-options'), 'DENY')
      assert.equal(res.headers.get('set-cookie'), null)
      if (expected === 'login') assert.match(html, /연습 화면/)
      const head = await mf.dispatchFetch(origin + '/admin/practice', { method: 'HEAD', headers })
      assert.equal(head.status, 200)
      assert.equal(head.headers.get('x-admin-shell'), '1')
      assert.match(head.headers.get('cache-control') || '', /no-store/)
      assert.equal(await head.text(), '')
    }
    assert(!html.includes(key) && !html.includes(digest(key)))
  }
  try {
    const db = await mf.getD1Database('DB')
    const sandbox = enabled ? await mf.getD1Database('PRACTICE_DB') : null
    await migrate(db)
    if (sandbox) await migrate(sandbox)
    if (sites) {
      await markPractice(sandbox)
      const trusted = { ...consoleView, 'oai-authenticated-user-id': 'test', 'oai-authenticated-user-email': 'admin@example.test' }
      assert.equal((await json('/api', trusted)).admin, true)
      const consolePage = await request('/admin', trusted)
      assert.equal(consolePage.headers.get('x-admin-shell'), null)
      await consolePage.arrayBuffer()
      await page(trusted, 'disabled')
      await denied(admin, trusted, start, [401])
      return
    }
    const login = await request('/owner', {}, { action: 'login', key })
    assert.equal(login.status, 200)
    const session = { cookie: login.headers.get('set-cookie').split(';')[0] }
    const owner = { ...session, ...consoleView }
    if (!enabled) {
      await page(session, 'disabled')
      await denied(admin, session, start, [503])
      assert.doesNotMatch(await (await request('/admin', session)).text(), /href="\/admin\/practice"/)
      console.log('연습 DB 미설정 시 운영자도 연습 시작 불가')
      return
    }
    // An arbitrary D1 binding must not be initialized as a practice DB by the application.
    await denied(admin, session, start, [503])
    await markPractice(sandbox)
    await page({}, 'login')
    await page(session, 'practice')
    await page({ ...consoleView, 'oai-authenticated-user-id': 'test', 'oai-authenticated-user-email': 'admin@example.test' }, 'login')
    const consolePage = await request('/admin', session)
    assert.equal(consolePage.headers.get('x-admin-shell'), '1')
    assert.match(await consolePage.text(), /data-owner-console="true"/)
    assert.doesNotMatch(await (await request('/admin')).text(), /href="\/admin\/practice"/)
    await denied(admin, consoleView)
    await denied(admin, {}, start)
    await denied(admin, { ...session, origin: 'https://elsewhere.test' }, start)
    await denied(admin, { ...session, 'x-ride': '' }, start)
    await denied(admin, { ...session, 'sec-fetch-site': 'cross-site' }, start)
    for (const url of ['/api/practice', '/api/practice?role=other', student + '&role=admin']) {
      await denied(url, session, undefined, [400])
    }
    const practice = (url, body) => json(url, session, body)
    const blocked = (url, body) => denied(url, session, body, [403])
    await blocked(student, start)
    assert.equal((await practice(admin)).ready, false)
    await denied(student, session, bill(1, receipt(1)), [409])

    // Give the regular API its own account, active proof and previous payout.
    // Close both public gates again before starting the private rehearsal.
    const token = hex(), liveStudent = { 'x-ride-session': token }
    const liveImage = receipt(12), practiceImage = receipt(83)
    await db.batch([
      db.prepare("INSERT INTO student_mail(student,address,code,account) VALUES('student:live','live','mail:live','live')"),
      db.prepare("INSERT INTO student_sessions(digest,student,expires) VALUES(?,'student:live',?)")
        .bind(digest('student-session:' + token, 'base64'), Date.now() + 600000),
      db.prepare("INSERT INTO enrollments(id,student,numberKey,state,note,hint,updated) VALUES('live','student:live','live','approved','','suwings-auto',1)"),
      db.prepare("INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev) VALUES('ABCD00001111','archived:old','old',0,0,7200,'done',0,0,1)"),
    ])
    const event = { action: 'save', name: '일반 접수 모의 행사', date: '2090-03-13', place: '강당', contact: '문의처', cap: 30000, funding: 0 }
    await json('/api', owner, { ...event, accepting: 1, rev: (await json('/api', owner)).config.rev })
    const rev = (await json('/api', liveStudent)).config.rev
    const live = await json('/api', liveStudent, { ...bill(rev, liveImage), payout, receipts: [{ kind: 'other' }] })
    await json('/api', owner, { ...event, accepting: 0, rev })
    const baseline = await json('/api', owner)
    assert.equal(baseline.config.accepting + baseline.config.funding, 0)
    assert.equal(baseline.stats.total, 7200)
    const emptyImpact = { approved: 0, confirmed: 0, reserved: 0, needed: 0, instantAmount: 0, confirmAmount: 0, applicants: 0, supported: 0, waiting: 0 }
    assert.deepEqual(baseline.fundingImpact, emptyImpact)
    assert.equal(baseline.queue[0].id, live.id)
    assert.equal(baseline.queue[0].ktx, undefined)
    await denied(student, liveStudent)
    await denied(admin, liveStudent, start)
    async function regular() {
      const [publicView, operator, member] = await Promise.all([
        json('/api'), json('/api', owner), json('/api', liveStudent),
      ])
      for (const view of [publicView, operator, member]) {
        assert.deepEqual(view.config, baseline.config)
        assert.deepEqual(view.stats, baseline.stats)
        assert.deepEqual(view.fundingBoard, baseline.fundingBoard)
      }
      assert.deepEqual(operator.queue, baseline.queue)
      assert.deepEqual(operator.fundingImpact, emptyImpact)
      assert.equal(publicView.fundingImpact, undefined)
      assert.equal(member.fundingImpact, undefined)
      assert.deepEqual(operator.enrollment, baseline.enrollment)
      assert.deepEqual(operator.reconciliationLog, [])
      assert.equal(operator.mail.manager.total, 1)
      assert.deepEqual(member.mine.map(row => row.id), [live.id])
      assert.equal(member.enrollment.state, 'approved')
      assert.deepEqual(member.inbox, [])
    }
    // Exercise overlapping requests to catch accidental per-isolate binding changes.
    await Promise.all([practice(admin, start), regular()])
    // Rehearsal stays isolated even on the date of the live event.
    await sandbox.prepare("UPDATE settings SET date='2026-12-28' WHERE id=1").run()
    const [pupil, operator, guest] = await Promise.all([practice(student), practice(admin), practice(donor), regular()])
    assert.equal(pupil.config.date, '2026-12-28')
    assert.equal(pupil.config.accepting + pupil.config.funding, 2)
    assert.notEqual(pupil.config.name, baseline.config.name)
    assert.equal(pupil.enrollment.state, 'approved')
    assert.equal(operator.admin, true)
    assert.deepEqual(operator.queue, [])
    assert.equal(operator.stats.total, 0)
    for (const view of [guest, pupil]) {
      assert.equal(view.admin, false)
      assert.deepEqual(view.queue, [])
      assert.equal(view.mail.manager, undefined)
      assert.deepEqual(view.mine, [])
      assert.deepEqual(view.giving, [])
    }
    await blocked(donor, reset)
    for (const action of ['save', 'archive', 'mailToggle', 'mailDisconnect', 'mailCapacity', 'mailConfirm', 'alertSave', 'enrollApprove']) {
      await blocked(admin, { action, consent: true, confirm: '마감 후 삭제', rev: 1 })
    }
    const claim = bill(pupil.config.rev, practiceImage)
    await blocked(student, { ...claim, payout })
    await denied(student, session, { ...claim, settlement: 'ABCD1234' }, [400])
    await blocked(donor, claim)
    const [{ id }] = await Promise.all([practice(student, claim), regular()])
    // Reopening a running rehearsal preserves its claims and participant identities.
    await practice(admin, start)
    const [row] = (await practice(admin)).queue
    assert.equal(row.id, id)
    assert.equal(row.state, 'pending')
    assert.equal(row.amount, 3500)
    assert.equal(row.ktx, undefined)
    assert.equal(await sandbox.prepare('SELECT payout FROM requests WHERE id=?').bind(id).first('payout'), null)
    assert.doesNotMatch(await sandbox.prepare('SELECT scan FROM requests WHERE id=?').bind(id).first('scan'), /checkinEvent/)
    const memberView = await json(student, { ...owner, ...liveStudent })
    assert.equal(memberView.admin, false)
    assert.deepEqual(memberView.queue, [])
    assert.deepEqual(memberView.mine.map(r => r.id), [id])
    const approve = { action: 'approve', ...ref(row), riskConfirmed: true }
    await blocked(student, approve)
    await blocked(donor, approve)
    const proof = '&proof=' + id + '&n=0'
    await denied(admin + proof, {})
    await blocked(admin + '&evidence=practice')
    await blocked(student + proof)
    await blocked(donor + proof)
    await denied('/api?proof=' + id, session, undefined, [404])
    await denied(admin + '&proof=' + live.id, session, undefined, [404])
    const image = await request(admin + proof, session)
    assert.equal(image.status, 200)
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), practiceImage)
    await practice(admin, approve)
    await denied(admin + proof, session, undefined, [404])
    assert.equal((await practice(donor)).stats.waiting, 1)
    const approvedImpact = { ...emptyImpact, approved: 3500, needed: 3500, applicants: 1, waiting: 1 }
    assert.deepEqual((await practice(donor)).fundingImpact, approvedImpact)
    const gift = { action: 'match', max: 3500, sender: '연습후원자', split: false, consent: true, configRev: guest.config.rev }
    await blocked(student, gift)
    const [match] = await Promise.all([practice(donor, gift), regular()])
    const share = async () => (await practice(donor)).giving[0]
    const offer = await share()
    assert.equal(match.id, offer.id)
    assert.equal(offer.parent, id)
    assert.equal(offer.state, 'offered')
    assert.equal((await practice(student)).mine[0].parts[0].id, offer.id)
    const payment = { bank: '가상은행', holder: '연습학생', account: '0000000000' }
    const accept = { action: 'accept', ...ref(offer), ...payment, consent: true }
    await blocked(donor, accept)
    await blocked(donor, { action: 'reveal', ...ref(offer) })
    for (const invalid of [{ bank: '다른은행' }, { holder: '다른학생' }, { account: '1111111111' }]) {
      await denied(student, session, { ...accept, ...invalid }, [400])
    }
    await practice(student, accept)
    const authorized = await share()
    assert.equal(authorized.state, 'authorized')
    const reveal = { action: 'reveal', ...ref(authorized) }
    await blocked(student, reveal)
    await blocked(admin, reveal)
    const { status, accountViewedAt, transferExpiresAt, serverNow, remainingSeconds, canReportTransfer, ...opened } = await practice(donor, reveal)
    assert.deepEqual(opened, payment)
    assert.deepEqual([status, transferExpiresAt - accountViewedAt, canReportTransfer], ['authorized', 600000, true])
    assert(serverNow >= accountViewedAt && remainingSeconds > 590 && remainingSeconds <= 600)
    assert.equal((await practice(admin)).stats.total, 0)
    await blocked(student, { action: 'send', ...ref(authorized) })
    await practice(donor, { action: 'send', ...ref(authorized) })
    const sent = await share()
    assert.equal(sent.state, 'sent')
    assert.deepEqual((await practice(student)).fundingImpact, { ...approvedImpact, reported: 3500, reserved: 3500, needed: 0, waiting: 0 })
    assert.equal((await practice(admin)).stats.total, 0)
    assert.equal(await sandbox.prepare('SELECT payment FROM parts WHERE id=?').bind(sent.id).first('payment'), null)
    await blocked(donor, { action: 'reveal', ...ref(sent) })
    await blocked(donor, { action: 'receive', ...ref(sent) })
    await Promise.all([practice(student, { action: 'receive', ...ref(sent) }), regular()])
    const completed = await practice(admin)
    assert.equal(completed.stats.total, 3500)
    assert.deepEqual((await practice(donor)).myImpact, { confirmed: 3500, students: 1 })
    assert.equal(completed.myImpact, undefined)
    assert.equal((await practice(student)).myImpact, undefined)
    assert.deepEqual(completed.fundingImpact, { ...approvedImpact, confirmed: 3500, needed: 0, waiting: 0, supported: 1 })
    for (const headers of [consoleView, session, { 'x-ride-summary': 'public' }]) {
      assert.equal((await json('/api', headers)).fundingImpact, undefined)
    }
    const [done] = completed.queue
    assert.equal(done.state, 'done')
    assert.equal(done.received, 3500)
    const reconcile = { action: 'reconcile', ...ref(done), amount: done.received, version: 0, checked: true }
    await blocked(student, reconcile)
    await practice(admin, reconcile)
    assert.equal((await practice(admin)).queue[0].reconciliation.checked, true)
    await regular()

    await json('/owner', session, { action: 'logout' })
    await page(session, 'login')
    await denied(admin, session)
    await denied(admin, session, reset)
    const again = await request('/owner', {}, { action: 'login', key })
    session.cookie = again.headers.get('set-cookie').split(';')[0]
    owner.cookie = session.cookie
    assert.equal((await practice(admin)).stats.total, 3500)
    await Promise.all([practice(admin, reset), regular()])
    assert.equal((await practice(admin)).ready, false)
    for (const table of ['settings', 'student_mail', 'enrollments', 'requests', 'parts', 'proof_chunks', 'match_events', 'reconciliation_log']) {
      assert.equal(await sandbox.prepare('SELECT COUNT(*) n FROM ' + table).first('n'), 0, table)
    }
    await practice(admin, start)
    assert.deepEqual((await practice(student)).mine, [])
    assert.deepEqual((await practice(donor)).giving, [])
    assert.equal((await practice(admin)).stats.total, 0)
    await denied(student, session, claim, [409])
    await practice(student, bill((await practice(student)).config.rev, practiceImage))
    await practice(admin, reset)
    // A private Kakao T trial uses the same pending/approval lifecycle. A
    // resized capture of the same ride must still count as the same trip.
    await practice(admin, start)
    const configRev = (await practice(student)).config.rev
    const kakao = {
      date: '2026-12-20', eventDate: '2026-12-20', start: '16:05', end: '16:31',
      amount: 15100, confirmed: true, direction: 'inbound',
      origin: { state: 'outside' }, destination: { state: 'campus', label: '삼육대학교 정문' },
    }
    const upload = { ...bill(configRev, practiceImage), inbound: 15100, outbound: 0, kakao }
    await denied('/api', liveStudent, upload, [403])
    await denied(student, {}, upload, [401])
    await blocked(donor, upload)
    for (const change of [
      { amount: 10800 }, { direction: 'outbound' }, { eventDate: '2026-12-21' },
      { destination: { state: 'outside' } }, { destination: { state: 'campus', label: 'untrusted' } },
    ]) await denied(student, session, { ...upload, kakao: { ...kakao, ...change } }, [400])
    await practice(student, { ...upload, kakao: { ...kakao, destination: { state: 'near' }, raw: 'untrusted' } })
    const [pending] = (await practice(admin)).queue
    assert.equal(pending.state, 'pending')
    assert(pending.risk.some(v => v.includes('학교 인근')))
    assert(!JSON.stringify(pending).includes('practiceTrip'))
    assert.equal((await practice(student)).mine[0].practiceTrip, '2026-12-20/16:05/16:31/15100')
    assert(!JSON.stringify(await practice(donor)).includes('16:05'))
    const scan = await sandbox.prepare('SELECT scan FROM requests WHERE id=?').bind(pending.id).first('scan')
    assert(!scan.includes('untrusted'))
    const otherImage = bill(configRev, receipt(22))
    const reused = await request(student, session, { ...upload, photos: otherImage.photos })
    assert.equal(reused.status, 409)
    assert.match((await reused.json()).error, /이미 접수된 영수증/)
    const approveKakao = { action: 'approve', ...ref(pending) }
    await denied(admin, session, approveKakao, [409])
    await practice(admin, { ...approveKakao, riskConfirmed: true })
    await practice(admin, reset)
    assert.equal(await sandbox.prepare('SELECT COUNT(*) n FROM proof_chunks').first('n'), 0)
    const liveProof = await request('/api?proof=' + live.id, session)
    assert.deepEqual(Buffer.from(await liveProof.arrayBuffer()), liveImage)
    await regular()
    assert.equal(await sandbox.prepare('SELECT COUNT(*) n FROM owner_sessions').first('n'), 0)
    // A marker on the regular DB must disable practice even with a valid owner cookie.
    await markPractice(db)
    await denied(admin, session, start, [503])
    assert.equal(outbound, 0)
    console.log('운영자 전용 연습 · 역할별 권한, 신청·후원·정산, 병행 요청과 초기화, 일반 접수 DB 격리 통과')
  } finally { await mf.dispose() }
}

exercise('missing').then(() => exercise('sites')).then(() => exercise('enabled'))
  .catch(error => { console.error(error); process.exitCode = 1 })

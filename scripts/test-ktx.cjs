// Run after build. Only this disposable Worker sees the event clock and test accounts.
const assert = require('node:assert/strict')
const { createHash, randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Miniflare, Response } = require('miniflare')
const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const files = fs.readdirSync(dist, { recursive: true }).filter(f => f.endsWith('.js'))
const hex = (n = 32) => randomBytes(n).toString('hex')
const digest = s => createHash('sha256').update(s).digest('base64')
const day = '2026-12-28'
const at = Date.parse(day + 'T15:12:00+09:00')
let now = at, external = 0
const clock = {
  type: 'ESModule', path: path.join(dist, 'local-ktx-clock.js'),
  contents: `import worker from './index.js'
    let clock
    Date.now = () => clock
    export default { fetch(req, env, ctx) {
      clock = Number(req.headers.get('x-local-clock'))
      return worker.fetch(req, env, ctx)
    } }`,
}
const mf = new Miniflare({
  cf: false, compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
  modulesRoot: dist, modules: [clock, ...files.map(file => ({ type: 'ESModule', path: path.join(dist, file) }))],
  d1Databases: ['DB'], r2Buckets: ['BUCKET'], d1Persist: false, r2Persist: false,
  bindings: { TRUST_SITES_AUTH: '1', ADMIN_EMAIL: 'operator@example.test', MAIL_KEY: hex(), PAYMENT_KEY: hex() },
  outboundService: () => { external++; return new Response('External traffic disabled', { status: 503 }) },
})
const key = hex(20)
const actors = {
  owner: { 'x-ride-console': '1', 'oai-authenticated-user-id': 'operator', 'oai-authenticated-user-email': 'operator@example.test' },
  donor: { 'x-ride-receipt': key },
}
async function api(actor, action, fields = {}, status = 200) {
  const res = await mf.dispatchFetch('http://ktx.test/api', {
    headers: { ...actors[actor], 'content-type': 'application/json', 'x-ride': '1', 'x-local-clock': String(now) },
    ...(action ? { method: 'POST', body: JSON.stringify({ ...fields, action }) } : {}),
  })
  const body = await res.json()
  assert.equal(res.status, status, [actor, action || 'GET', res.status, body.error].join(' '))
  return body
}

async function test() {
  const db = await mf.getD1Database('DB')
  const bucket = await mf.getR2Bucket('BUCKET')
  const folder = path.join(root, 'drizzle')
  for (const file of fs.readdirSync(folder).filter(f => f.endsWith('.sql')).sort()) {
    const ddl = fs.readFileSync(path.join(folder, file), 'utf8').split('--> statement-breakpoint')
    await db.batch(ddl.map(q => q.trim()).filter(Boolean).map(q => db.prepare(q)))
  }
  await db.prepare('INSERT INTO mail_service(id,secret,enabled,rev) VALUES(1,?,1,1)')
    .bind('firebase-v1:demo-school:AI' + 'za' + 'f'.repeat(35)).run()
  for (const name of ['before', 'after', 'general', 'unverified']) {
    const student = 'student:' + name, token = hex()
    actors[name] = { 'x-ride-session': token }
    await db.prepare('INSERT INTO student_mail(student,address,code,account) VALUES(?,?,?,?)')
      .bind(student, name, 'mail:' + name, name).run()
    await db.prepare('INSERT INTO student_sessions(digest,student,expires) VALUES(?,?,?)')
      .bind(digest('student-session:' + token), student, at + 86400000).run()
    if (name !== 'unverified') await db.prepare("INSERT INTO enrollments(id,student,numberKey,state,image,note,hint,updated) VALUES(?,?,?,'approved',NULL,'','suwings-auto',?)")
      .bind(hex(12), student, 'number:' + name, now).run()
  }
  let config = (await api('owner')).config
  const policy = '모의 행사 안내 · 실제 위치를 수집하지 않는 격리 시험'
  async function save(accepting, ktxPolicy = policy) {
    await api('owner', 'save', { name: '모의 총회', date: day, place: '대강당', contact: '모의 문의처',
      cap: 100000, accepting, funding: 0, stage: 'event', rev: config.rev, ktxPolicy, ktxReviewed: true })
    config = (await api()).config
    assert.deepEqual([config.accepting, config.funding], [accepting, 0])
  }
  const checkin = (actor, patch = {}, status = 200) => api(actor, 'ktxCheckin', { consent: true, configRev: config.rev,
    position: { latitude: 37.643927, longitude: 127.105538, accuracy: 15, measuredAt: now, ...patch } }, status)
  const count = () => db.prepare('SELECT COUNT(*) n FROM ktx_checkins').first('n')
  const inbound = { kind: 'ktx', direction: 'inbound', station: '서울', date: '2026-12-27', time: '22:15', amount: 35000 }
  const outbound = { ...inbound, direction: 'outbound', station: '용산', date: '2026-12-29', time: '08:20' }
  const apply = (actor, receipt, status = 200) => api(actor, 'apply', {
    configRev: config.rev, consent: true, inbound: receipt.direction === 'outbound' ? 0 : receipt.amount || 1500,
    outbound: receipt.direction === 'outbound' ? receipt.amount : 0, receipts: [receipt],
    photos: ['data:image/jpeg;base64,' + Buffer.from('ffd8' + hex(24) + 'ffd9', 'hex').toString('base64')],
  }, status)
  const row = async id => (await api('owner')).queue.find(r => r.id === id)
  const approve = (id, patch, status) => api('owner', 'approve', { id, rev: 1, riskConfirmed: true, ...patch }, status)

  // A disabled policy blocks both location collection and KTX intake, even on the event day.
  await save(1, '')
  assert.equal(config.ktxPolicy, '')
  await checkin('before', {}, 409)
  await apply('before', inbound, 409)
  await api('owner', 'save', { ...config, ktxPolicy: policy, ktxReviewed: false }, 400)
  assert.equal(await count(), 0)
  // Check-in can precede applications even when both admission and funding are closed.
  await save(0)
  await api('before','ktxCheckin',{consent:true,configRev:config.rev-1},409)
  assert.equal((await api()).serverNow, at)
  await apply('before', inbound, 409)
  await checkin('donor', {}, 403)
  await checkin('unverified', {}, 403)
  await api('before', 'ktxCheckin', { consent: false }, 400)
  await checkin('before', { longitude: 127.1088311 }, 400)
  await checkin('before', { accuracy: 101 }, 400)
  await checkin('before', { measuredAt: at - 61000 }, 400)
  assert.equal(await count(), 0)
  const retries = await Promise.all([checkin('before'), checkin('before')])
  assert.deepEqual(retries, [{ ok: true, at }, { ok: true, at }])
  now += 60000
  assert.equal((await checkin('before')).at, at)
  assert.deepEqual(await db.prepare('SELECT * FROM ktx_checkins').first(), { event: day, student: 'student:before', at })
  assert.equal((await api('after')).ktxCheckinAt, undefined)
  assert.deepEqual((await api()).config, config)

  await save(1)
  await apply('before', { ...inbound, station: '광명' }, 400)
  await apply('before', { ...outbound, date: '2026-12-27' }, 400)
  const late = (await apply('before', { ...inbound, date: day, time: '17:00' })).id
  assert.match((await approve(late, { ktxAt: at }, 409)).error, /도착 시각/)
  await api('owner', 'reject', { id: late, rev: 1, note: '도착 시각 확인' })
  const first = (await apply('before', inbound)).id
  assert.deepEqual((await row(first)).ktx, { at, hold: '' })
  await approve(first, {}, 409)
  await approve(first, { ktxAt: now }, 409)
  await approve(first, { ktxAt: at, riskConfirmed: false }, 409)
  await approve(first, { ktxAt: at })
  assert.equal((await row(first)).state, 'ready')
  const back = (await apply('before', outbound)).id
  assert.equal((await row(back)).ktx.at, at)
  assert.match((await approve(back, { ktxAt: at }, 409)).error, /이용 시각/)

  const second = (await apply('after', { ...inbound, date: day, time: '13:20' })).id
  assert.equal((await row(second)).ktx.at, null)
  assert.match((await approve(second, { ktxAt: now }, 409)).error, /현장 인증/)
  assert.equal((await api('after')).mine[0].ktx.at, null)
  assert.equal((await checkin('after')).at, now)
  assert.deepEqual((await api('after')).mine[0].ktx, { at: now, hold: '' })
  await approve(second, { ktxAt: now })
  const early = (await apply('after', { ...outbound, date: day, time: '14:03' })).id
  assert.match((await approve(early, { ktxAt: now }, 409)).error, /출발 시각/)
  const general = (await apply('general', { kind: 'other' })).id
  assert.match((await approve(general, {}, 409)).error, /일반 교통/)
  await approve(general, { generalConfirmed: true })
  assert.equal(await count(), 2)

  // Simulate an existing donor's view without opening matching, even in this test.
  await save(0)
  await api('donor', 'match', { consent: true, max: 50000, sender: '테스트' }, 400)
  await db.prepare("INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev,expiresAt) VALUES('P11223344556',?,?,35000,'offered',?,?,1,?)")
    .bind(first, 'guest:' + digest('ride:v1:' + key), now, now, now + 1800000).run()
  const donor = await api('donor')
  assert.equal(donor.giving[0].parent, first)
  for (const view of [donor, await api()]) {
    const { ktxPolicy, ...publicConfig } = view.config
    assert.equal(ktxPolicy, policy)
    assert.doesNotMatch(JSON.stringify({ ...view, config: publicConfig }), /"ktx|"receipts"|"station"|"latitude"|"longitude"|"accuracy"/)
  }
  now = Date.parse('2026-12-29T08:21:00+09:00')
  await checkin('general', {}, 400)
  assert.equal((await row(back)).ktx.hold, '')
  await approve(back, { ktxAt: at })
  assert.equal((await row(back)).state, 'ready')
  for (const { id, rev, state } of (await api('owner')).queue) {
    if (state !== 'rejected') await api('owner', 'cancel', { id, rev })
  }
  assert.equal((await bucket.list({ prefix: 'proof/' })).objects.length, 0)
  await api('owner', 'mailToggle', { open: false, rev: 1 })
  await api('owner', 'archive', { confirm: '마감 후 삭제' })
  assert.equal(await count(), 0)
  assert.equal(await db.prepare('SELECT COUNT(*) n FROM requests WHERE scan IS NOT NULL').first('n'), 0)
  assert.deepEqual((await api()).config, config)
  assert.equal(external, 0)
  console.log('KTX 통과 · 신청 전후 현장 인증, 동시 요청, 왕복 승인, 후원자 정보 분리, 마감 삭제')
}

test().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => mf.dispose())

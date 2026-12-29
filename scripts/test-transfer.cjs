// Run after build. The ten-minute transfer window on a disposable Worker and D1.
// Only this local wrapper has a controllable clock. The app itself has none.
const assert = require('node:assert/strict')
const { createHash, randomBytes, webcrypto } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Miniflare, Response } = require('miniflare')
const root = path.resolve(__dirname, '..'), dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const files = fs.readdirSync(dist, { recursive: true }).filter(f => f.endsWith('.js'))
const hex = (n = 32) => randomBytes(n).toString('hex')
const sha = s => createHash('sha256').update(s).digest('base64')
const minute = 60_000, limit = 10 * minute, day = 24 * 60 * minute
let now = Date.parse('2026-12-28T15:00:00+09:00'), external = 0, checks = 0
const sqlNow = "ROUND((julianday('now')-2440587.5)*86400000)"
const clock = {
  type: 'ESModule', path: path.join(dist, 'local-transfer-clock.js'),
  contents: `import worker from './index.js'
    import { env as shared } from 'cloudflare:workers'
    let time = 0
    Date.now = () => time
    const prepare = shared.DB.prepare.bind(shared.DB)
    shared.DB.prepare = sql => prepare(sql.replaceAll('unixepoch()', String(Math.floor(time / 1000)))
      .replaceAll(${JSON.stringify(sqlNow)}, String(time)))
    export default { async fetch(req, env, ctx) {
      time = Number(req.headers.get('x-local-clock'))
      const cron = req.headers.get('x-local-cron')
      if (!cron) return worker.fetch(req, env, ctx)
      await worker.scheduled({ cron, scheduledTime: time }, env, ctx)
      return new Response('ok')
    } }`,
}
const logs = []
const paymentKey = randomBytes(32)
const mf = new Miniflare({
  cf: false, compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
  modulesRoot: dist, modules: [clock, ...files.map(file => ({ type: 'ESModule', path: path.join(dist, file) }))],
  d1Databases: ['DB'], r2Buckets: ['BUCKET'], d1Persist: false, r2Persist: false,
  bindings: { TRUST_SITES_AUTH: '1', ADMIN_EMAIL: 'operator@example.test', MAIL_KEY: hex(), PAYMENT_KEY: paymentKey.toString('hex') },
  outboundService: () => { external++; return new Response('off', { status: 503 }) },
  handleRuntimeStdio: (out, err) => { for (const s of [out, err]) s.on('data', d => logs.push(String(d))) },
})
const actors = { owner: { 'x-ride-console': '1', 'oai-authenticated-user-id': 'operator', 'oai-authenticated-user-email': 'operator@example.test' } }
const balancePayout = { ...require('./payout-fixture.cjs'), version: 'balance-v1' }
// Older clients retain their original three-use and single-use scopes.
const splitPayout = { ...balancePayout, version: 'split-v1' }
const payout = { ...splitPayout, version: 'next-v1' }
const deferred = { ...splitPayout, share: false, version: 'confirm-v2' }
const { account } = payout, secrets = [account, payout.bank, payout.holder, paymentKey.toString('hex')]
let db, serial = 0
const one = (sql, ...args) => db.prepare(sql).bind(...args).first()
const count = async (table, where, ...args) => (await one(`SELECT COUNT(*) n FROM ${table} WHERE ${where}`, ...args)).n
const part = id => one('SELECT * FROM parts WHERE id=?', id)
const timeout = id => one('SELECT * FROM transfer_timeouts WHERE id=?', id)
const notices = (id, kind) => count('match_events', 'ref=? AND kind=?', id, kind)

async function raw(actor, action, data = {}) {
  const res = await mf.dispatchFetch('http://transfer.test/api', {
    headers: { ...actors[actor], 'content-type': 'application/json', 'x-ride': '1', 'x-local-clock': String(now) },
    ...(action ? { method: 'POST', body: JSON.stringify({ ...data, action }) } : {}),
  })
  return { status: res.status, cache: res.headers.get('cache-control'), body: await res.json() }
}
async function api(actor, action, data, status = 200) {
  const r = await raw(actor, action, data)
  assert.equal(r.status, status, [actor, action || 'GET', r.status, r.body.error].join(' '))
  return r.body
}
async function cron() {
  const r = await mf.dispatchFetch('http://transfer.test/', { headers: { 'x-local-clock': String(now), 'x-local-cron': '* * * * *' } })
  assert.equal(r.status, 200)
}
function guest() {
  const name = 'guest' + ++serial, key = hex(20)
  actors[name] = { 'x-ride-receipt': key }
  secrets.push(key)
  return name
}
async function student() {
  const name = 'student' + ++serial, id = 'student:' + name, token = hex()
  actors[name] = { 'x-ride-session': token }
  await db.batch([
    db.prepare('INSERT INTO student_mail(student,address,code,account) VALUES(?,?,?,?)').bind(id, name + '@example.test', 'mail:' + name, name),
    db.prepare('INSERT INTO student_sessions(digest,student,expires) VALUES(?,?,?)').bind(sha('student-session:' + token), id, now + 30 * day),
    db.prepare("INSERT INTO enrollments(id,student,numberKey,state,note,hint,updated) VALUES(?,?,?,'approved','','suwings-auto',?)").bind(hex(), id, 'n:' + name, now),
  ])
  return name
}
async function claim(owner, amount, created = now, state = 'ready') {
  const id = 'C' + hex(6).slice(0, 11).toUpperCase()
  await db.prepare("INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev) VALUES(?,?,?,?,0,?,?,?,?,1)")
    .bind(id, 'student:' + owner, 'mail:' + id, amount, amount, state, created, created).run()
  return id
}
// Older applications held a private draft pending the student's explicit
// approval. Reproduce that stored format locally, without reopening submission.
async function legacyHeldClaim(s, state = 'pending') {
  const id = await claim(s, 30000, now, state)
  const { bank, holder, account } = deferred
  const key = await webcrypto.subtle.importKey('raw', paymentKey, 'AES-GCM', false, ['encrypt'])
  const iv = randomBytes(12)
  const additionalData = Buffer.from(JSON.stringify(['confirm-v1', id, 'student:' + s]))
  const encrypted = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key,
    Buffer.from(JSON.stringify({ bank, holder, account })))
  const held = iv.toString('base64') + '.' + Buffer.from(encrypted).toString('base64')
  await db.prepare('UPDATE requests SET heldAccount=?, payoutUntil=? WHERE id=?').bind(held, now + day, id).run()
  return id
}
const view = async (who, status = 200) => api(who, undefined, undefined, status)
async function match(donor, max, split = true, directConsent) {
  const d = await view(donor)
  return raw(donor, 'match', { max, split, sender: '연습후원', cheer: '', consent: true, directConsent, configRev: d.config.rev, matchVersion: d.matchVersion })
}
async function matched(donor, max) {
  const r = await match(donor, max)
  assert.equal(r.status, 200, r.body.error)
  return r.body.id
}
async function act(who, action, id, extra = {}, status = 200) {
  return api(who, action, { id, rev: (await part(id))?.rev ?? 0, ...extra }, status)
}
const accept = (who, id) => act(who, 'accept', id, { bank: '가상은행', holder: '테스트학생', account, consent: true })
const answer = (who, id, value, status) => act(who, 'answerTransfer', id, { answer: value, confirm: true }, status)
// Drain the pool so each case only sees its own claim.
async function clean() {
  for (const t of ['disputes', 'match_events', 'parts', 'transfer_timeouts', 'requests']) await db.prepare('DELETE FROM ' + t).run()
  // Miniflare can supply a default guest IP. Keep its counters local to each case.
  await db.prepare("DELETE FROM auth_mail_quota WHERE bucket GLOB 'payout:*'").run()
}
async function linked(amount = 30000, max = amount) {
  await clean()
  const s = await student(), donor = guest(), parent = await claim(s, amount)
  const id = await matched(donor, max)
  await accept(s, id)
  return { s, donor, parent, id }
}
async function expired(amount, max) {
  const x = await linked(amount, max)
  await act(x.donor, 'reveal', x.id)
  now += limit
  await cron()
  assert.equal((await part(x.id)).state, 'overdue')
  return x
}
// approved = received + live and reported + under review + still open, always.
async function balance(parent, open) {
  const owner = await view('owner'), r = owner.queue.find(q => q.id === parent)
  const allocated = r.parts.reduce((n, p) => n + p.amount, 0)
  assert.equal(r.remaining + allocated, r.amount)
  assert.equal(r.remaining, open)
  assert(allocated <= r.amount)
}
const cases = []
const test = (name, run) => cases.push([name, run])

test('timer starts on the first disclosure only and never resets', async () => {
  const { s, donor, id } = await linked()
  assert.equal((await part(id)).transferExpiresAt, null, 'consent must not start the timer')
  now += 7 * day
  await view(donor); await cron()
  assert.equal((await part(id)).state, 'authorized', 'an unopened account is outside this limit')
  assert.equal((await view(donor)).giving[0].legacyTransfer, undefined)
  const start = now
  const [a, b, c] = await Promise.all([1, 2, 3].map(() => act(donor, 'reveal', id)))
  for (const r of [a, b, c]) {
    assert.equal(r.account, account)
    assert.equal(r.accountViewedAt, start)
    assert.equal(r.transferExpiresAt, start + 600_000)
    assert.equal(r.serverNow, start)
    assert.equal(r.remainingSeconds, 600)
    assert.equal(r.canReportTransfer, true)
    assert.equal(r.status, 'authorized')
  }
  assert.equal(await notices(id, 'opened'), 1)
  now += 4 * minute
  const later = await act(donor, 'reveal', id)
  assert.equal(later.transferExpiresAt, start + limit)
  assert.equal(later.remainingSeconds, 360)
  // The same guest key on another device is the same donor and the same deadline.
  assert.equal((await view(donor)).giving[0].transferExpiresAt, start + limit)
  assert.equal((await view(s)).mine[0].parts[0].transferExpiresAt, start + limit)
})

for (const [label, left] of [['9:59', 599], ['3:00', 180], ['1:00', 60], ['0:01', 1]]) {
  test(label + ' left is still payable', async () => {
    const { donor, id } = await linked()
    await act(donor, 'reveal', id)
    now += limit - left * 1000
    assert.equal((await act(donor, 'reveal', id)).remainingSeconds, left)
    await cron()
    assert.equal((await part(id)).state, 'authorized')
    await act(donor, 'send', id)
    assert.equal((await part(id)).state, 'sent')
  })
}
for (const [label, extra, viaCron] of [['600 seconds', 0, false], ['601 seconds', 1000, true], ['a day', day, false]]) {
  test('no disclosure or normal report after ' + label, async () => {
    const { donor, id, parent } = await linked()
    await act(donor, 'reveal', id)
    now += limit + extra
    if (viaCron) await cron()
    for (const action of ['reveal', 'send']) {
      const r = await act(donor, action, id, {}, 409)
      assert.equal(r.state, 'overdue')
      assert(!JSON.stringify(r).includes(account))
    }
    const p = await part(id), t = await timeout(id)
    assert.equal(p.state, 'overdue')
    assert.equal(p.payment, null, 'the stored account is erased')
    assert.equal(t.deadline, t.openedAt + limit)
    await balance(parent, 0)
  })
}

test('a timely report stays reserved after automatic closure and permits late confirmation', async () => {
  const { s, donor, id, parent } = await linked()
  await act(donor, 'reveal', id)
  now += 5 * minute
  const rev = (await part(id)).rev, at = now
  await Promise.all([1, 2, 3].map(() => api(donor, 'send', { id, rev })))
  assert.equal(await notices(id, 'sent'), 1)
  assert.equal((await part(id)).reportedAt, at)
  now += 2 * day - 1
  await cron()
  assert.equal((await part(id)).state, 'sent')
  assert.equal((await view('owner')).fundingImpact.reported, 30000)
  now++
  await cron()
  assert.equal((await part(id)).state, 'unconfirmed')
  assert.equal((await view('owner')).fundingImpact.autoClosed, 30000)
  assert.equal((await view(s)).mine[0].parts[0].autoClosed, true)
  assert.equal((await view(donor)).giving[0].autoClosed, true)
  assert.equal(await timeout(id), null)
  const before = (await view('owner')).stats
  assert.equal(before.total, 0, 'a report is not a receipt')
  await balance(parent, 0)
  await act(s, 'receive', id)
  assert.equal((await view('owner')).stats.total, 30000)
})

test('silence alone never reopens the money; the donor\'s own answer does', async () => {
  const { s, donor, id, parent } = await expired()
  now += 3 * day
  await cron(); await view(s)
  assert.equal((await part(id)).state, 'overdue')
  await balance(parent, 0)
  assert.equal((await match(guest(), 30000)).status, 409)
  const blocked = await match(donor, 30000)
  assert.equal(blocked.status, 409)
  const created = (await one('SELECT created FROM requests WHERE id=?', parent)).created
  const rev = (await part(id)).rev
  const results = await Promise.all([1, 2, 3].map(() => raw(donor, 'answerTransfer', { id, rev, answer: 'none', confirm: true })))
  assert(results.every(r => r.status === 200))
  assert.equal(await part(id), null)
  assert.equal(await notices(id, 'lapsed'), 1)
  await balance(parent, 30000)
  const t = await timeout(id)
  assert.equal(t.releasedBy, 'donor'); assert.equal(t.releasedAt, now)
  assert.equal((await one('SELECT created FROM requests WHERE id=?', parent)).created, created)
  // The ended connection stays in the donor's history and opens nothing.
  const own = await view(donor)
  assert.equal(own.lapsed[0].id, id)
  assert.equal((await api(donor, 'reveal', { id, rev }, 409)).state, 'lapsed')
  // The same donor is not sent back to the same claim.
  assert.equal((await match(donor, 30000)).status, 409)
  const next = guest(), fresh = await matched(next, 30000)
  assert.notEqual(fresh, id)
  assert.equal((await part(fresh)).state, 'offered', 'consent is not inherited')
  await act(next, 'reveal', fresh, {}, 403)
  await accept(s, fresh)
  now += 3 * minute
  assert.equal((await act(next, 'reveal', fresh)).transferExpiresAt, now + limit)
  await act(donor, 'reveal', fresh, {}, 403)
  assert.equal(await count('parts', 'parent=?', parent), 1)
})

test('only the unpaid share of a split claim is offered again', async () => {
  await clean()
  const s = await student(), [a, b, c, d] = [guest(), guest(), guest(), guest()], parent = await claim(s, 50000)
  const A = await matched(a, 20000); await accept(s, A); await act(a, 'reveal', A); await act(a, 'send', A); await act(s, 'receive', A)
  const B = await matched(b, 15000); await accept(s, B); await act(b, 'reveal', B); await act(b, 'send', B)
  const C = await matched(c, 15000); await accept(s, C); await act(c, 'reveal', C)
  await balance(parent, 0)
  now += limit
  await cron()
  await balance(parent, 0)
  await answer(c, C, 'none')
  await balance(parent, 15000)
  assert.equal((await part(A)).state, 'done')
  assert.equal((await part(B)).state, 'sent')
  const D = await matched(d, 1000000)
  assert.equal((await part(D)).amount, 15000)
  await balance(parent, 0)
  assert.equal((await one('SELECT received FROM requests WHERE id=?', parent)).received, 20000)
  // The schema refuses an over-allocation even outside the matching query.
  await assert.rejects(db.prepare("INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev) VALUES('PAAAAAAAAAAA',?,'guest:x',1,'offered',?,?,1)").bind(parent, now, now).run(), /allocation exceeds claim/)
})

test('an expired share does not hold up the rest of the claim', async () => {
  const { s, id, parent } = await expired(50000, 20000)
  const other = guest(), second = await matched(other, 30000)
  await accept(s, second)
  assert.equal((await act(other, 'reveal', second)).account, account)
  assert.equal((await part(id)).state, 'overdue')
  await balance(parent, 0)
})

test('the original waiting order survives a rematch', async () => {
  const first = await expired(20000)
  const later = await student(), younger = await claim(later, 20000, now)
  await answer(first.donor, first.id, 'none')
  const id = await matched(guest(), 20000)
  assert.equal((await part(id)).parent, first.parent)
  assert.notEqual((await part(id)).parent, younger)
})

test('already sent: the donor reports late and the student confirms', async () => {
  const { s, donor, id, parent } = await expired()
  await answer(donor, id, 'paid')
  const p = await part(id)
  assert.equal(p.state, 'sent'); assert(p.reportedAt >= p.transferExpiresAt)
  await balance(parent, 0)
  await answer(donor, id, 'none', 409)
  assert.equal((await part(id)).state, 'sent')
  await act(s, 'receive', id)
  assert.equal((await part(id)).state, 'done')
  assert.equal((await timeout(id)).studentAnswer, 'paid')
})

test('the student can confirm a receipt straight from the expired state', async () => {
  const { s, donor, id } = await expired()
  await act(s, 'receive', id)
  assert.equal((await part(id)).state, 'done')
  await answer(donor, id, 'none', 409)
  assert.equal((await timeout(id)).releasedAt, 0)
})

test('contradicting answers go to the existing report review, not the pool', async () => {
  const { s, donor, id, parent } = await expired()
  await answer(s, id, 'none')
  assert.equal((await part(id)).state, 'overdue', 'one side is not enough')
  assert.equal(await notices(id, 'unreceived'), 1)
  await answer(s, id, 'none')
  assert.equal(await notices(id, 'unreceived'), 1)
  await answer(donor, id, 'paid')
  assert.equal((await part(id)).state, 'hold')
  const d = await one('SELECT * FROM disputes WHERE ref=?', id)
  assert.deepEqual([d.studentAnswer, d.donorAnswer, d.closed], ['none', 'paid', 0])
  await balance(parent, 0)
  assert.equal((await match(guest(), 30000)).status, 409)
})

test('operator release needs evidence, a note and contact with both sides', async () => {
  const { s, donor, id, parent } = await expired()
  const ok = { note: '양쪽 미송금 확인', contacted: true, confirm: true }
  await act('owner', 'releaseTransfer', id, ok, 409)
  await act(donor, 'releaseTransfer', id, ok, 403)
  await act(s, 'releaseTransfer', id, ok, 403)
  await answer(s, id, 'none')
  await act('owner', 'releaseTransfer', id, { ...ok, contacted: false }, 400)
  await act('owner', 'releaseTransfer', id, { ...ok, note: '' }, 400)
  const rev = (await part(id)).rev
  const all = await Promise.all([1, 2].map(() => raw('owner', 'releaseTransfer', { id, rev, ...ok })))
  assert.equal(all.filter(r => r.status === 200).length, 1)
  await balance(parent, 30000)
  const t = await timeout(id)
  assert.deepEqual([t.releasedBy, t.note, t.releasedAt], ['operator', ok.note, now])
})
test('operator can also release after the extra review period', async () => {
  const { id } = await expired()
  const ok = { note: '연락 후 미송금 확인', contacted: true, confirm: true }
  now += day - minute * 2
  await act('owner', 'releaseTransfer', id, ok, 409)
  now += minute * 2
  await act('owner', 'releaseTransfer', id, ok)
  assert.equal(await part(id), null)
})

test('a report racing the deadline ends in exactly one state', async () => {
  for (let i = 0; i < 6; i++) {
    const { donor, id, parent } = await linked()
    await act(donor, 'reveal', id)
    const rev = (await part(id)).rev
    now += limit - (i % 2)
    await Promise.all([raw(donor, 'send', { id, rev }), cron(), raw(donor, 'reveal', { id, rev }), view(donor)])
    const p = await part(id), t = await timeout(id)
    assert(i % 2 ? p.state === 'sent' && !t : p.state === 'overdue' && t, p.state)
    await balance(parent, 0)
  }
})
test('donor release, student receipt and operator release cannot all win', async () => {
  for (let i = 0; i < 4; i++) {
    const { s, donor, id, parent } = await expired()
    await answer(s, id, 'none')
    const rev = (await part(id)).rev
    const r = await Promise.all([
      raw(donor, 'answerTransfer', { id, rev, answer: 'none', confirm: true }),
      raw(s, 'receive', { id, rev }),
      raw('owner', 'releaseTransfer', { id, rev, note: '미송금 확인함', contacted: true, confirm: true }),
    ])
    const p = await part(id)
    assert(r.some(x => x.status === 200))
    await balance(parent, p ? 0 : 30000)
    assert.equal(await notices(id, 'lapsed') + await notices(id, 'received'), 1)
  }
})
test('two new donors cannot both take the returned share', async () => {
  const { donor, id, parent } = await expired(20000)
  await answer(donor, id, 'none')
  const r = await Promise.all([guest(), guest(), guest()].map(g => match(g, 20000)))
  assert.equal(r.filter(x => x.status === 200).length, 1)
  await balance(parent, 0)
})
test('repeated and overlapping scheduler runs settle each share once', async () => {
  const { id, donor } = await linked()
  await act(donor, 'reveal', id)
  now += limit
  await Promise.all([cron(), cron(), cron(), view(donor)])
  await cron()
  assert.equal(await notices(id, 'overdue'), 1)
  assert.equal(await count('transfer_timeouts', 'id=?', id), 1)
})
test('one failing row rolls back whole and does not stop the others', async () => {
  await clean()
  const rows = []
  for (let i = 0; i < 3; i++) {
    const s = await student(), donor = guest()
    await claim(s, 10000, now + i)
    const id = await matched(donor, 10000)
    await accept(s, id); await act(donor, 'reveal', id)
    rows.push({ id, donor })
  }
  const bad = rows[1].id
  await db.prepare(`CREATE TRIGGER broken BEFORE UPDATE ON parts WHEN NEW.id='${bad}' BEGIN SELECT RAISE(ABORT,'broken'); END`).run()
  now += limit
  await cron()
  assert.equal((await part(rows[0].id)).state, 'overdue')
  assert.equal((await part(rows[2].id)).state, 'overdue')
  assert.equal((await part(bad)).state, 'authorized')
  assert.equal(await timeout(bad), null, 'its history was rolled back')
  assert.equal(await notices(bad, 'overdue'), 0)
  // Even while settlement fails, the account and a normal report stay closed.
  await act(rows[1].donor, 'reveal', bad, {}, 409)
  await db.prepare('DROP TRIGGER broken').run()
  await cron()
  assert.equal((await part(bad)).state, 'overdue')
})
test('many expired shares are processed in bounded rounds', async () => {
  await clean()
  const statements = []
  for (let i = 0; i < 230; i++) {
    const parent = 'CB' + String(i).padStart(10, '0'), id = 'PB' + String(i).padStart(10, '0')
    statements.push(
      db.prepare("INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev) VALUES(?,?,?,1000,0,1000,'ready',?,?,1)").bind(parent, 'student:bulk' + i, parent, now, now),
      db.prepare("INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev,payment,accountOpenedAt,transferExpiresAt) VALUES(?,?,?,1000,'authorized',?,?,2,'v2:x',?,?)").bind(id, parent, 'guest:bulk' + i, now, now, now, now + limit))
  }
  for (let i = 0; i < statements.length; i += 100) await db.batch(statements.slice(i, i + 100))
  now += limit
  await cron()
  assert.equal(await count('parts', "state='overdue'"), 230)
  assert.equal(await count('match_events', "kind='overdue'"), 230)
})

test('a late transfer after release freezes the claim without a second allocation', async () => {
  const { s, donor, id, parent } = await expired()
  await api(donor, 'reportLate', { id, confirm: true }, 409)
  await answer(donor, id, 'none')
  await Promise.all([1, 2].map(() => api(donor, 'reportLate', { id, confirm: true })))
  assert.equal(await notices(id, 'late'), 1)
  assert.equal(await part(id), null)
  assert.equal((await match(guest(), 30000)).status, 409)
  await balance(parent, 30000)
  const done = { id, confirm: true, note: '입금 확인', result: 'received', lateAnswer: 'paid' }
  await api('owner', 'closeLate', done, 409)
  await api(s, 'closeLate', done, 403)
  await api(s, 'answerLate', { id, confirm: true, answer: 'paid', lateAnswer: '' })
  await api('owner', 'closeLate', done)
  assert.equal((await part(id)).state, 'done')
  assert.equal((await one('SELECT state,received FROM requests WHERE id=?', parent)).state, 'done')
  await api('owner', 'closeLate', done, 409)
})
test('a late transfer after a rematch is flagged as a possible duplicate', async () => {
  const { s, donor, id, parent } = await expired()
  await answer(donor, id, 'none')
  const next = guest(), second = await matched(next, 30000)
  await accept(s, second)
  await api(donor, 'reportLate', { id, confirm: true })
  await act(next, 'reveal', second, {}, 409)
  const row = (await view('owner')).queue.find(r => r.id === parent)
  assert.equal(row.timeouts[0].successors, 1); assert.equal(row.frozen, true)
  await api(s, 'answerLate', { id, confirm: true, answer: 'paid', lateAnswer: '' })
  await api('owner', 'closeLate', { id, confirm: true, lateAnswer: 'paid', note: '중복 입금 확인', result: 'received' }, 409)
  assert.equal(await count('parts', 'parent=?', parent), 1)
  await api('owner', 'closeLate', { id, confirm: true, lateAnswer: 'paid', note: '중복 입금 반환 확인', result: 'closed' })
  await act(next, 'reveal', second)
})

async function reported() {
  const x = await expired()
  await answer(x.donor, x.id, 'none')
  await api(x.donor, 'reportLate', { id: x.id, confirm: true })
  return x
}
const requestRef = parent => one('SELECT id,rev FROM requests WHERE id=?', parent)
const close = (id, lateAnswer, result = 'closed') => ({ id, lateAnswer, result, confirm: true, note: '양쪽 거래 내역 확인' })
const reply = (id, lateAnswer, answer) => ({ id, lateAnswer, answer, confirm: true })

test('a single released share stays visible and locks cancellation until resolved', async () => {
  const { id, s, parent } = await reported()
  const row = (await view(s)).mine.find(r => r.id === parent)
  assert.equal(row.frozen, true)
  assert.equal(row.parts.length, 0)
  assert.equal(row.timeouts[0].id, id)
  assert.equal(row.timeouts[0].lateAnswer, '')
  for (const actor of [s, 'owner']) await api(actor, 'cancel', await requestRef(parent), 409)
  assert.equal((await one('SELECT state FROM requests WHERE id=?', parent)).state, 'ready')
  await api('owner', 'closeLate', close(id, ''), 409)
  await api('owner', 'closeLate', close(id, 'none'), 409)
  assert.equal((await timeout(id)).lateClosedAt, 0)
  await api(s, 'answerLate', reply(id, '', 'none'))
  await api('owner', 'closeLate', close(id, 'none'))
  assert.equal((await view(s)).mine[0].frozen, undefined)
  assert.equal((await part(await matched(guest(), 30000))).parent, parent)
})

test('a corrected receipt blocks stale answers and closing without recording the payment', async () => {
  const { id, parent, s } = await reported()
  await api(s, 'answerLate', reply(id, '', 'none'))
  const stale = close(id, 'none')
  await api(s, 'answerLate', reply(id, 'none', 'paid'))
  await api(s, 'answerLate', reply(id, 'none', 'none'), 409)
  await api('owner', 'closeLate', stale, 409)
  await api('owner', 'closeLate', close(id, 'paid'), 409)
  await api('owner', 'closeLate', close(id, undefined, 'received'), 409)
  assert.equal((await timeout(id)).lateClosedAt, 0)
  assert.equal((await match(guest(), 30000)).status, 409)
  const results = await Promise.all([1, 2].map(() => raw('owner', 'closeLate', close(id, 'paid', 'received'))))
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
  assert.equal((await one('SELECT received FROM requests WHERE id=?', parent)).received, 30000)
  assert.equal(await count('parts', 'parent=?', parent), 1)
  assert.equal(await notices(id, 'received'), 1)
})

for (const full of [false, true]) {
  test('late report blocks ' + (full ? 'reconciliation' : 'partial closure') + ' but preserves an existing transfer', async () => {
    const { id, donor, s, parent } = await expired(50000, 20000)
    await answer(donor, id, 'none')
    const next = guest(), amount = full ? 50000 : 30000
    const other = await matched(next, amount)
    await accept(s, other)
    await act(next, 'reveal', other)
    await api(donor, 'reportLate', { id, confirm: true })
    await act(next, 'send', other)
    await act(s, 'receive', other)
    const ref = await requestRef(parent)
    const action = full ? 'reconcile' : 'closePartial'
    const data = full ? { ...ref, checked: true, version: 0, amount } : ref
    await api('owner', action, data, 409)
    await api(s, 'answerLate', reply(id, '', 'none'))
    await api('owner', 'closeLate', close(id, 'none'))
    await api('owner', action, data)
    assert.equal((await one('SELECT received FROM requests WHERE id=?', parent)).received, amount)
  })
}

for (const known of [true, false]) test('legacy connection stays payable without another disclosure, opening known: ' + known, async () => {
  const { id, s, donor } = await linked()
  await db.prepare('UPDATE parts SET accountOpenedAt=? WHERE id=?').bind(known ? now - day : null, id).run()
  now += day
  await cron()
  const gift = (await view(donor)).giving[0]
  assert.equal(gift.legacyTransfer, true)
  assert.equal(gift.accountOpenedAt, undefined)
  assert.equal((await view(s)).mine[0].parts[0].legacyTransfer, undefined)
  await act(donor, 'send', id)
  await act(s, 'receive', id)
  assert.equal((await part(id)).state, 'done')
  assert.equal((await part(id)).transferExpiresAt, null)
})

test('older connections without a deadline keep working', async () => {
  const { s, donor, id } = await linked()
  await db.prepare('UPDATE parts SET accountOpenedAt=? WHERE id=?').bind(now - day, id).run()
  now += day
  await cron()
  assert.equal((await part(id)).state, 'authorized')
  const r = await act(donor, 'reveal', id)
  assert.equal(r.account, account); assert.equal(r.transferExpiresAt, undefined)
  await act(donor, 'send', id); await act(s, 'receive', id)
  assert.equal((await part(id)).state, 'done')
})

test('accounts stay out of lists, statistics, notices and logs', async () => {
  const { s, donor, id } = await linked()
  const outsider = guest(), rev = (await part(id)).rev
  await api(outsider, 'reveal', { id, rev }, 403)
  await api(s, 'reveal', { id, rev }, 403)
  await api('owner', 'reveal', { id, rev }, 401)
  const opened = await raw(donor, 'reveal', { id, rev })
  assert.match(opened.cache, /no-store/)
  now += limit
  await answer(outsider, id, 'none', 403)
  await answer(outsider, id, 'paid', 403)
  for (const who of [donor, s, outsider, 'owner']) {
    const text = JSON.stringify(await view(who))
    for (const secret of secrets) assert(!text.includes(secret), who + ' dashboard')
    if (who !== 'owner') assert(!text.includes('openedAt') && !text.includes('accountOpenedAt'))
  }
  assert.equal((await view(outsider)).lapsed.length, 0)
  const events = JSON.stringify((await db.prepare('SELECT * FROM match_events').all()).results)
  const history = JSON.stringify((await db.prepare('SELECT * FROM transfer_timeouts').all()).results)
  for (const secret of secrets) assert(!events.includes(secret) && !history.includes(secret))
})

// Invalid data common to both forms of advance authorization.
const invalidDirectPayouts = [
  { collect: false }, { share: false }, { share: 1 }, { version: 'next-v0' },
  { bank: '' }, { holder: '' }, { account: '1234' },
]
const claimRow = id => one('SELECT * FROM requests WHERE id=?', id)
const register = async (s, id, data = payout, status = 200) =>
  api(s, 'registerPayout', { ...await requestRef(id), payout: data }, status)
const mine = async (s, id) => (await view(s)).mine.find(r => r.id === id)
const approve = async id => api('owner', 'approve', { ...await requestRef(id), riskConfirmed: true })
const taxiBill = data => ({
  configRev: 1, inbound: 30000, outbound: 0, consent: true, payout: data,
  photos: ['data:image/jpeg;base64,' + Buffer.from([255, 216, 42, 67, 255, 217]).toString('base64')],
  receipts: [{ kind: 'kakao', direction: 'inbound', manual: true }],
})
function noAccount(value, ...ciphers) {
  const text = JSON.stringify(value)
  for (const field of [payout.bank, payout.account, payout.holder, ...ciphers]) assert(!text.includes(field), 'private payout data leaked')
}
async function direct(donor, amount = 30000) {
  const res = await match(donor, amount, true, true)
  assert.equal(res.status, 200, res.body.error)
  assert.equal(res.body.immediate, true)
  noAccount(res.body)
  const gift = await part(res.body.id)
  assert.equal(gift.state, 'authorized')
  assert.equal(gift.expiresAt, null)
  assert.equal(gift.accountOpenedAt, 0)
  assert.equal(gift.transferExpiresAt, null)
  assert.match(gift.payment, /^v2:/)
  noAccount(gift)
  assert.equal(await notices(gift.id, 'matched'), 1)
  assert.equal(await notices(gift.id, 'accepted'), 1)
  return gift
}

test('payout at submission is private through review and can be opened only by its matched donor', async () => {
  await clean()
  const s = await student(), donor = guest(), other = guest()
  const { id: parent } = await api(s, 'apply', taxiBill(splitPayout))
  const row = await claimRow(parent)
  assert.equal(row.state, 'pending')
  assert(row.payout && row.payoutUntil === now + day)
  noAccount(row)
  const pending = await mine(s, parent)
  assert.equal(pending.payoutRegistered, true)
  assert.equal(pending.payoutSharesLeft, 3)
  assert(!pending.canRegisterPayout)
  assert.equal((await match(donor, 30000, true, true)).status, 409)
  await api('owner', 'approve', await requestRef(parent), 409)
  assert.equal((await claimRow(parent)).payout, row.payout)
  for (const actor of [s, donor, other, 'owner', null]) {
    const dashboard = await view(actor)
    noAccount(dashboard, row.payout)
    if (actor !== s) assert.doesNotMatch(JSON.stringify(dashboard), /"payoutRegistered"|"canRegisterPayout"|"payoutSharesLeft"/)
  }
  await approve(parent)
  assert.equal((await mine(s, parent)).payoutRegistered, true)
  now += minute
  const gift = await direct(donor)
  assert.equal(gift.parent, parent)
  assert.equal(gift.payoutUntil, row.payoutUntil)
  const event = await one("SELECT payoutConsentAt FROM match_events WHERE ref=? AND kind='matched'", gift.id)
  assert.equal(event.payoutConsentAt, row.created)
  assert.notEqual(gift.payment, row.payout)
  assert.equal((await claimRow(parent)).payout, null)
  assert(!(await mine(s, parent)).payoutRegistered)
  for (const actor of [s, donor, other, 'owner', null]) noAccount(await view(actor), row.payout, gift.payment)
  noAccount((await db.prepare('SELECT * FROM match_events').all()).results, row.payout, gift.payment)
  for (const actor of [s, other]) noAccount(await act(actor, 'reveal', gift.id, {}, 403))
  noAccount(await act('owner', 'reveal', gift.id, {}, 401))
  await act(donor, 'send', gift.id, {}, 409)
  now += 31 * minute // The old student response deadline must not apply.
  const opened = await raw(donor, 'reveal', { id: gift.id, rev: gift.rev })
  assert.match(opened.cache, /no-store/)
  assert.deepEqual([opened.body.bank, opened.body.holder, opened.body.account], [payout.bank, payout.holder, account])
  assert.equal(opened.body.transferExpiresAt, now + limit)
  assert.equal((await part(gift.id)).payoutUntil, null)
  now += minute // Reopening after the UI hides the account must not reset the deadline.
  assert.equal((await act(donor, 'reveal', gift.id)).remainingSeconds, 540)
  await act(donor, 'send', gift.id)
  assert.equal((await part(gift.id)).payment, null)
  await act(s, 'receive', gift.id)
  assert.equal((await claimRow(parent)).received, 30000)
  assert.equal((await claimRow(parent)).payout, null)
})

test('new applications require account details and valid consent before storing the claim or proof', async () => {
  await clean()
  const s = await student()
  const bucket = await mf.getR2Bucket('BUCKET')
  const proofs = async () => (await bucket.list({ prefix: 'proof/' })).objects.length
  const before = await proofs()
  for (const missing of [undefined, null, false, {}, []])
    noAccount(await api(s, 'apply', taxiBill(missing), 400))
  for (const bad of [...invalidDirectPayouts, { version: undefined }, { share: undefined },
    { version: 'confirm-v2' }, deferred, { version: 'next-v1' }, { version: 'confirm-v1', share: false }])
    noAccount(await api(s, 'apply', taxiBill({ ...splitPayout, ...bad }), 400))
  assert.equal(await count('requests', '1=1'), 0)
  assert.equal(await proofs(), before)
  const { id } = await api(s, 'apply', taxiBill(splitPayout))
  assert((await claimRow(id)).payout)
  assert.equal((await mine(s, id)).payoutRegistered, true)
})

async function splitClaim(data = splitPayout) {
  await clean()
  const s = await student(), { id } = await api(s, 'apply', taxiBill(data))
  await approve(id)
  return { s, id, until: now + day }
}

async function instantForm(donor, max = 30000) {
  const { config, matchVersion } = await view(donor)
  return { max, split: true, sender: '즉시후원', consent: true, directConsent: true,
    instantOnly: true, configRev: config.rev, matchVersion }
}

test('instant checkout validates consent and version, reveals separately and rejects replay', async () => {
  const { s, id } = await splitClaim()
  const donor = guest(), form = await instantForm(donor)
  const original = await claimRow(id)
  for (const bad of [{ directConsent: undefined }, { directConsent: false }, { directConsent: 1 },
    { matchVersion: undefined }, { matchVersion: -1 }, { consent: false }]) {
    noAccount(await api(donor, 'match', { ...form, ...bad }, 400), original.payout)
  }
  assert.deepEqual(await claimRow(id), original)
  assert.equal(await count('parts', '1=1'), 0)
  const result = await api(donor, 'match', form)
  assert.equal(result.immediate, true)
  const gift = await part(result.id)
  noAccount(result, original.payout, gift.payment)
  assert.equal(gift.parent, id)
  assert.equal(gift.state, 'authorized')
  assert.equal(gift.accountOpenedAt, 0)
  assert.equal(gift.transferExpiresAt, null)
  const opened = await act(donor, 'reveal', result.id)
  assert.equal(opened.account, account)
  assert.equal(opened.transferExpiresAt, now + limit)
  await act(donor, 'send', result.id)
  await act(s, 'receive', result.id)
  const other = await student(), next = await claim(other, 30000)
  await register(other, next)
  const grant = await claimRow(next)
  noAccount(await api(donor, 'match', form, 409), grant.payout)
  assert.deepEqual(await claimRow(next), grant)
  assert.equal(await count('parts', '1=1'), 1)
  const fresh = await api(donor, 'match', await instantForm(donor))
  assert.equal(fresh.immediate, true)
  assert.equal((await part(fresh.id)).parent, next)
  assert.equal((await act(donor, 'reveal', fresh.id)).account, account)
})

test('instant checkout skips unregistered and private drafts without changing the legacy queue', async () => {
  await clean()
  const older = await claim(await student(), 30000, now - minute)
  const held = await legacyHeldClaim(await student(), 'ready')
  const before = await claimRow(held)
  const donor = guest(), form = await instantForm(donor)
  noAccount(await api(donor, 'match', form, 409), before.heldAccount)
  assert.equal(await count('parts', '1=1'), 0)
  assert.equal(await count('match_events', "kind IN ('matched','accepted')"), 0)
  now += minute
  const s = await student(), { id } = await api(s, 'apply', taxiBill(splitPayout))
  await approve(id)
  const result = await api(donor, 'match', form)
  assert.equal(result.immediate, true)
  assert.equal((await part(result.id)).parent, id)
  assert.equal((await act(donor, 'reveal', result.id)).account, account)
  assert.deepEqual(await claimRow(held), before)
  assert.equal(await count('parts', "state='offered'"), 0)
  const legacy = await matched(guest(), 30000)
  assert.equal((await part(legacy)).parent, older)
  assert.equal((await part(legacy)).state, 'offered')
})

test('instant checkout respects the original expiry and withdrawal even when the form is already open', async () => {
  for (const expiry of [true, false]) {
    const { s, id, until } = await splitClaim()
    const donor = guest(), form = await instantForm(donor)
    if (expiry) now = until
    else await api(s, 'removePayout', await requestRef(id))
    noAccount(await api(donor, 'match', form, 409))
    assert.equal(await count('parts', 'parent=?', id), 0)
    assert.equal((await view(donor)).matchVersion, form.matchVersion)
    assert.equal((await claimRow(id)).payout, null)
    await balance(id, 30000)
  }
})

test('instant checkout races four donors for three grants without reserving a manual offer', async () => {
  const { id } = await splitClaim()
  const donors = Array.from({ length: 4 }, guest)
  const forms = await Promise.all(donors.map(d => instantForm(d, 5000)))
  const results = await Promise.all(donors.map((donor, i) => raw(donor, 'match', forms[i])))
  assert.deepEqual(results.map(r => r.status).sort(), [200, 200, 200, 409])
  for (const [i, r] of results.entries()) {
    noAccount(r.body)
    if (r.status === 409) {
      assert.equal((await view(donors[i])).matchVersion, forms[i].matchVersion)
      await api(donors[i], 'match', forms[i], 409)
    } else {
      assert.equal(r.body.immediate, true)
      assert.equal((await act(donors[i], 'reveal', r.body.id)).account, account)
    }
  }
  assert.equal(await count('parts', "state='authorized'"), 3)
  assert.equal(await count('parts', "state='offered'"), 0)
  assert.equal(await count('match_events', "kind='matched'"), 3)
  assert.equal((await claimRow(id)).payout, null)
  await balance(id, 15000)
})

async function enableConfirmation(id, student, donor = null) {
  await db.prepare("INSERT INTO match_events(id,ref,kind,amount,at,student,donor) SELECT ?,id,'confirmationEnabled',amount,?,?,? FROM requests WHERE id=?")
    .bind(hex(16), now, 'student:' + student, donor, id).run()
}

async function confirmationForm(donor, max = 5000) {
  const { config, matchVersion } = await view(donor)
  return { max, split: true, sender: '확인후원', consent: true, confirmOnly: true,
    confirmConsent: true, configRev: config.rev, matchVersion }
}

async function prioritizeNext(id, owner, amount) {
  await db.prepare("INSERT INTO match_events(id,ref,kind,amount,at,student) VALUES(?,?,'nextMatchPriority',?,?,?)")
    .bind(hex(16), id, amount, now, 'student:' + owner).run()
}

test('next-match priority ranks only eligible claims and expires with the first partial offer', async () => {
  await clean()
  const s = await student(), other = await student(), donor = guest()
  const earlier = await claim(other, 15000, now - minute), id = await claim(s, 11600)
  await enableConfirmation(earlier, other)
  await enableConfirmation(id, s)
  const before = await view(s)
  await prioritizeNext(id, s, 11600)
  assert.deepEqual((await view(s)).inbox, before.inbox)
  const form = await confirmationForm(donor)
  await api(donor, 'match', await instantForm(donor), 409)
  await api(donor, 'match', { ...form, split: false }, 409)
  await api(donor, 'match', { ...form, confirmConsent: false }, 400)
  assert.equal(await notices(id, 'nextMatchPriority'), 1)
  const first = await api(donor, 'match', form)
  const offer = await part(first.id)
  assert.equal(offer.parent, id)
  assert.equal(offer.state, 'offered')
  assert.equal(offer.payment, null)
  await act(donor, 'reveal', first.id, {}, 403)
  assert.equal(await notices(id, 'nextMatchPriority'), 0)
  assert.equal(await notices(id, 'matchPriorityUsed'), 1)
  assert.doesNotMatch(JSON.stringify(await view(s)), /nextMatchPriority|matchPriorityUsed/)
  now = offer.expiresAt
  const next = guest()
  const gift = await api(next, 'match', await confirmationForm(next))
  assert.equal(await part(first.id), null)
  assert.equal((await part(gift.id)).parent, earlier)
})

test('the next-match flag cannot override self-exclusion or be consumed twice by concurrent pledges', async () => {
  await clean()
  const s = await student(), other = await student()
  const id = await claim(s, 15000)
  await enableConfirmation(id, s)
  await prioritizeNext(id, s, 15000)
  await api(s, 'match', await confirmationForm(s), 409)
  const earlier = await claim(other, 20000, now - minute)
  await enableConfirmation(earlier, other)
  const donors = [guest(), guest()]
  const forms = await Promise.all(donors.map(who => confirmationForm(who)))
  const gifts = await Promise.all(donors.map((who, i) => api(who, 'match', forms[i])))
  assert.equal(gifts.length, 2)
  assert.equal(await count('parts', 'parent=?', id), 1)
  assert.equal(await count('parts', 'parent=?', earlier), 1)
  assert.equal(await notices(id, 'matchPriorityUsed'), 1)
})

test('confirmation checkout considers only matching flags and never consumes private or instant grants', async () => {
  await clean()
  const s = await student(), other = await student(), donor = guest()
  const id = await claim(s, 30000)
  const held = await legacyHeldClaim(other, 'ready')
  await enableConfirmation(held, other)
  await enableConfirmation(id, other)
  await enableConfirmation(id, s, 'guest:unexpected')
  const form = await confirmationForm(donor)
  assert.equal((await view(donor)).fundingImpact.confirmAmount, 0)
  await api(donor, 'match', form, 409)
  const before = await view(s)
  await enableConfirmation(id, s)
  const enabled = await view(s)
  assert.deepEqual(enabled.inbox, before.inbox)
  assert.doesNotMatch(JSON.stringify(enabled), /confirmationEnabled/)
  assert.equal(enabled.fundingImpact.confirmAmount, 30000)
  await register(s, id, balancePayout)
  const grant = await claimRow(id), draft = await claimRow(held)
  const { fundingImpact } = await view(donor)
  assert.equal(fundingImpact.confirmAmount, 0)
  assert.equal(fundingImpact.instantAmount, 30000)
  noAccount(await api(donor, 'match', form, 409), grant.payout, draft.heldAccount)
  assert.equal(await count('parts', '1=1'), 0)
  assert.deepEqual(await claimRow(id), grant)
  assert.deepEqual(await claimRow(held), draft)
})

test('confirmation checkout requires donor opt-in and individual student approval on an existing balance', async () => {
  const { s, id } = await splitClaim()
  const prior = await Promise.all(Array.from({ length: 3 }, () => direct(guest(), 5000)))
  const a = guest(), b = guest(), form = await confirmationForm(a)
  await api(a, 'match', form, 409)
  await enableConfirmation(id, s)
  for (const directConsent of [undefined, true])
    assert.equal((await match(a, 5000, true, directConsent)).status, 409)
  const earlier = await claim(await student(), 30000, now - minute)
  const { fundingImpact } = await view(a)
  assert.equal(fundingImpact.needed, 45000)
  assert.equal(fundingImpact.confirmAmount, 15000)
  assert.equal(fundingImpact.instantAmount, 0)
  await api(a, 'match', await instantForm(a), 409)
  for (const bad of [{ confirmConsent: undefined }, { confirmConsent: false }, { confirmConsent: 1 },
    { instantOnly: true }, { directConsent: true }, { configRev: undefined }, { matchVersion: undefined }])
    noAccount(await api(a, 'match', { ...form, ...bad }, 400))
  assert.equal(await count('parts', "state='offered'"), 0)
  const first = await api(a, 'match', form)
  const second = await api(b, 'match', await confirmationForm(b, 15000))
  noAccount([first, second])
  assert(!first.immediate && !second.immediate)
  const open = await part(first.id), pending = await part(second.id)
  assert.equal(open.amount, 5000)
  assert.equal(pending.amount, 10000)
  for (const gift of [open, pending]) {
    assert.equal(gift.parent, id)
    assert.equal(gift.state, 'offered')
    assert.equal(gift.payment, null)
    assert.equal(gift.heldAccount, null)
    assert.equal(gift.payoutUntil, null)
    assert.equal(await notices(gift.id, 'accepted'), 0)
  }
  assert.equal((await view(a)).fundingImpact.confirmAmount, 0)
  await act(a, 'reveal', first.id, {}, 403)
  await act(s, 'accept', first.id, { consent: false }, 400)
  await act(s, 'accept', first.id, useRegistered, 409)
  await accept(s, first.id)
  assert.equal((await act(a, 'reveal', first.id)).account, account)
  await act(b, 'reveal', first.id, {}, 403)
  await act(b, 'reveal', second.id, {}, 403)
  await act(a, 'send', first.id)
  await act(s, 'receive', first.id)
  await balance(id, 0)
  // Pending manual offers expire on the next API request, even without cron.
  now = pending.expiresAt - 1
  await view(b)
  assert.equal((await part(second.id)).state, 'offered')
  now = pending.expiresAt
  const refreshed = await view(b)
  assert.equal(await part(second.id), null)
  assert.equal(await notices(second.id, 'expired'), 1)
  await api(s, 'accept', { ...useRegistered, id: second.id, rev: pending.rev }, 409)
  assert.equal(refreshed.fundingImpact.confirmAmount, 10000)
  assert.equal((await claimRow(id)).received, 5000)
  assert.equal(await count('parts', 'parent=?', earlier), 0)
  for (const gift of prior) assert.deepEqual(await part(gift.id), gift)
  await balance(id, 10000)
})

test('balance payout authorizes four concurrent gifts and allocates the last balance exactly once', async () => {
  const { s, id, until } = await splitClaim(balancePayout)
  const initial = await claimRow(id)
  assert.match(initial.payout, /^balance-v1:/)
  noAccount(initial)
  now += minute
  const donors = Array.from({ length: 4 }, guest)
  const forms = await Promise.all(donors.map(d => instantForm(d, 5000)))
  const results = await Promise.all(donors.map((d, i) => api(d, 'match', forms[i])))
  const gifts = await Promise.all(results.map(r => part(r.id)))
  assert(results.every(r => r.immediate))
  assert(gifts.every(g => g.parent === id && g.amount === 5000 && g.state === 'authorized' && g.payoutUntil === until))
  assert.equal(new Set(gifts.map(g => g.payment)).size, 4)
  const row = await claimRow(id), studentView = await mine(s, id)
  assert.match(row.payout, /^balance-v1:/)
  assert.equal(row.payoutUntil, until)
  assert.equal(studentView.payoutBalance, true)
  assert.equal(studentView.payoutSharesLeft, undefined)
  const donorView = await view(donors[0])
  noAccount([results, studentView, donorView], initial.payout, row.payout, ...gifts.map(g => g.payment))
  assert.doesNotMatch(JSON.stringify(donorView), /payoutBalance|payoutSharesLeft/)
  await act(donors[0], 'reveal', gifts[1].id, {}, 403)
  await balance(id, 10000)

  const last = [guest(), guest()]
  const offers = await Promise.all(last.map(async d => raw(d, 'match', await instantForm(d, 15000))))
  assert.deepEqual(offers.map(r => r.status).sort(), [200, 409])
  const winner = offers.findIndex(r => r.status === 200)
  const final = await part(offers[winner].body.id)
  assert.equal(final.amount, 10000)
  assert.equal(final.payoutUntil, until)
  assert.equal((await claimRow(id)).payout, null)
  assert.equal((await mine(s, id)).payoutBalance, undefined)
  assert.equal(await count('parts', "state='offered'"), 0)
  await balance(id, 0)
  donors.push(last[winner])
  gifts.push(final)
  for (const [i, gift] of gifts.entries()) {
    assert.equal((await act(donors[i], 'reveal', gift.id)).account, account)
    await act(donors[i], 'send', gift.id)
    await act(s, 'receive', gift.id)
  }
  assert.equal((await claimRow(id)).received, 30000)
})

for (const uses of [1, 3]) test('balance payout requires renewed consent after ' + uses + ' legacy grants', async () => {
  const { s, id } = await splitClaim()
  if (uses === 1) {
    await api(s, 'removePayout', await requestRef(id))
    await register(s, id, payout)
  }
  const first = guest(), gift = await direct(first, 5000)
  await act(first, 'reveal', gift.id)
  await act(first, 'send', gift.id)
  const pending = await part(gift.id)
  for (let i = 1; i < uses; i++) await direct(guest(), 5000)
  assert.equal((await claimRow(id)).payout, null)
  const donor = guest(), form = await instantForm(donor, 5000)
  await api(donor, 'match', form, 409)
  assert.equal(await count('parts', 'parent=?', id), uses)
  for (const bad of [{ collect: false }, { share: false }, { share: 1 }, { version: undefined }])
    noAccount(await register(s, id, { ...balancePayout, ...bad }, 400))
  assert.equal((await claimRow(id)).payout, null)
  now += minute
  await register(s, id, balancePayout)
  assert.equal((await api(donor, 'match', form)).immediate, true)
  assert.equal((await mine(s, id)).payoutBalance, true)
  assert.equal((await claimRow(id)).payoutUntil, now + day)
  assert.deepEqual(await part(gift.id), pending)
  await balance(id, 30000 - (uses + 1) * 5000)
})

test('balance payout withdrawal stops an open checkout without invalidating an existing gift', async () => {
  const { s, id } = await splitClaim(balancePayout)
  const first = guest(), gift = await direct(first, 5000)
  const second = guest(), form = await instantForm(second)
  await api(s, 'removePayout', await requestRef(id))
  await api(second, 'match', form, 409)
  assert.equal((await claimRow(id)).payout, null)
  assert.deepEqual(await part(gift.id), gift)
  assert.equal((await act(first, 'reveal', gift.id)).account, account)
  await balance(id, 25000)
})

test('balance payout keeps the separate donor limit of three pending receipts', async () => {
  await clean()
  const donor = guest(), students = [], gifts = []
  for (let i = 0; i < 4; i++) {
    const s = await student(), id = await claim(s, 5000, now + i - 4)
    await register(s, id, balancePayout)
    students.push({ s, id })
  }
  for (const { id } of students.slice(0, 3)) {
    const gift = await api(donor, 'match', await instantForm(donor, 5000))
    assert.equal((await part(gift.id)).parent, id)
    await act(donor, 'reveal', gift.id)
    await act(donor, 'send', gift.id)
    gifts.push(gift)
  }
  const form = await instantForm(donor, 5000)
  const fourth = await claimRow(students[3].id)
  await api(donor, 'match', form, 409)
  assert.deepEqual(await claimRow(fourth.id), fourth)
  assert.equal(await count('parts', "state='sent'"), 3)
  await act(students[0].s, 'receive', gifts[0].id)
  const next = await api(donor, 'match', form)
  assert.equal(next.immediate, true)
  assert.equal((await part(next.id)).parent, fourth.id)
})

test('split payout authorizes at most three simultaneous donors, each with a separate payment', async () => {
  const { s, id, until } = await splitClaim()
  const donors = Array.from({ length: 4 }, guest)
  const offers = await Promise.all(donors.map(async donor => {
    const res = await match(donor, 5000, true, true)
    assert.equal(res.status, 200, res.body.error)
    noAccount(res.body)
    assert.equal(res.body.payoutSharesLeft, undefined)
    return { donor, gift: await part(res.body.id), immediate: !!res.body.immediate }
  }))
  const grants = offers.filter(x => x.immediate)
  assert.equal(grants.length, 3)
  assert.equal(new Set(grants.map(x => x.gift.payment)).size, 3)
  const manual = offers.find(x => !x.immediate)
  assert.equal(manual.gift.state, 'offered')
  assert.equal(manual.gift.payment, null)
  assert.equal(manual.gift.heldAccount, null)
  assert.equal(await notices(manual.gift.id, 'accepted'), 0)
  await act(manual.donor, 'reveal', manual.gift.id, {}, 403)
  for (const { donor, gift } of grants) {
    assert.equal(gift.state, 'authorized')
    assert.equal(gift.parent, id)
    assert.equal(gift.payoutUntil, until)
    assert.match(gift.payment, /^v2:/)
    assert.equal(await notices(gift.id, 'accepted'), 1)
    await act(manual.donor, 'reveal', gift.id, {}, 403)
    await act(grants.find(g => g.donor !== donor).donor, 'reveal', gift.id, {}, 403)
    const opened = await act(donor, 'reveal', gift.id)
    assert.equal(opened.account, account)
    assert.equal(opened.transferExpiresAt, now + limit)
    for (const privateField of ['payoutSharesLeft', 'scope', 'remaining']) assert(!Object.hasOwn(opened, privateField))
  }
  assert.equal((await claimRow(id)).payout, null)
  assert.equal((await mine(s, id)).payoutSharesLeft, undefined)
  await balance(id, 10000)
})

test('split payout rotates the grant, never refunds a released share, and keeps the original consent time', async () => {
  const { s, id, until } = await splitClaim()
  const initial = await claimRow(id), first = guest()
  now += minute
  const a = await direct(first, 5000)
  const rotated = await claimRow(id)
  assert.match(initial.payout, /^split-v1:3:/)
  assert.match(rotated.payout, /^split-v1:2:/)
  assert(rotated.payout && rotated.payout !== initial.payout)
  assert.equal(rotated.payoutUntil, until)
  assert.equal((await mine(s, id)).payoutSharesLeft, 2)
  for (const actor of [first, 'owner', guest(), null]) {
    const dashboard = await view(actor)
    noAccount(dashboard, initial.payout, rotated.payout, a.payment)
    assert.doesNotMatch(JSON.stringify(dashboard), /payoutSharesLeft/)
  }
  await act(first, 'reveal', a.id)
  now += limit
  await cron()
  await answer(first, a.id, 'none')
  assert.equal(await part(a.id), null)
  assert.equal((await mine(s, id)).payoutSharesLeft, 2)
  const b = await direct(guest(), 5000)
  const last = await claimRow(id)
  assert(last.payout && last.payout !== rotated.payout)
  assert.equal(last.payoutUntil, until)
  assert.equal((await mine(s, id)).payoutSharesLeft, 1)
  const c = await direct(guest(), 5000)
  for (const gift of [a, b, c]) {
    assert.equal(gift.payoutUntil, until)
    const event = await one("SELECT payoutConsentAt FROM match_events WHERE ref=? AND kind='matched'", gift.id)
    assert.equal(event.payoutConsentAt, initial.created)
  }
  assert.equal((await claimRow(id)).payout, null)
  const next = await match(guest(), 5000, true, true)
  assert.equal(next.status, 200)
  assert.equal((await part(next.body.id)).state, 'offered')
  await balance(id, 15000)
})

for (const [scope, data] of [['split', splitPayout], ['balance', balancePayout]])
test(scope + ' payout closes registration and all unopened shares at the original deadline', async () => {
  const { s, id, until } = await splitClaim(data)
  const first = guest(), second = guest()
  now = until - 2 * minute
  const a = await direct(first, 5000)
  now += minute
  const b = await direct(second, 5000)
  assert.equal(a.payoutUntil, until)
  assert.equal(b.payoutUntil, until)
  if (scope === 'balance') assert.equal((await mine(s, id)).payoutBalance, true)
  else assert.equal((await mine(s, id)).payoutSharesLeft, 1)
  const opened = await act(first, 'reveal', a.id)
  assert.equal(opened.transferExpiresAt, now + limit)
  now = until
  await cron()
  assert.equal((await claimRow(id)).payout, null)
  assert.equal((await claimRow(id)).payoutUntil, null)
  assert.equal(await part(b.id), null)
  assert.equal(await notices(b.id, 'expired'), 1)
  await api(second, 'reveal', { id:b.id, rev:b.rev }, 409)
  assert.equal((await act(first, 'reveal', a.id)).remainingSeconds, 540)
  const late = guest()
  await api(late, 'match', await instantForm(late, 5000), 409)
  const next = await match(guest(), 5000, true, true)
  assert.equal(next.status, 200)
  assert.equal((await part(next.body.id)).state, 'offered')
  await balance(id, 20000)
})

test('split payout withdrawal after the first match stops future grants and preserves the linked gift', async () => {
  const { s, id } = await splitClaim()
  const stale = await requestRef(id), first = guest(), second = guest()
  const a = await direct(first, 10000)
  await api(s, 'removePayout', stale, 409)
  await api(s, 'removePayout', await requestRef(id))
  assert.equal((await claimRow(id)).payout, null)
  assert.deepEqual(await part(a.id), a)
  const b = await match(second, 10000, true, true)
  assert.equal(b.status, 200)
  assert.equal((await part(b.body.id)).state, 'offered')
  await act(second, 'reveal', b.body.id, {}, 403)
  assert.equal((await act(first, 'reveal', a.id)).account, account)
})

test('split payout stops when fully allocated even with unused shares', async () => {
  const { s, id } = await splitClaim()
  await direct(guest(), 10000)
  const donor = guest(), final = await direct(donor, 20000)
  assert.equal((await claimRow(id)).payout, null)
  assert.equal((await mine(s, id)).payoutSharesLeft, undefined)
  await act(donor, 'reveal', final.id)
  now += limit
  await cron()
  await answer(donor, final.id, 'none')
  const next = await match(guest(), 20000, true, true)
  assert.equal(next.status, 200)
  assert.equal((await part(next.body.id)).state, 'offered')
  await balance(id, 0)
})

test('split payout discards the remaining grant if an older donor client cannot participate', async () => {
  const { id } = await splitClaim()
  await direct(guest(), 10000)
  const old = guest(), ref = await matched(old, 10000)
  assert.equal((await part(ref)).state, 'offered')
  assert.equal((await claimRow(id)).payout, null)
  await act(old, 'reveal', ref, {}, 403)
  await act(old, 'release', ref)
  const next = await match(guest(), 10000, true, true)
  assert.equal(next.status, 200)
  assert.equal((await part(next.body.id)).state, 'offered')
})

test('private registration reminder is visible only to the target and stops when read or registered', async () => {
  await clean()
  const s = await student(), other = await student(), outsider = await student()
  const id = await claim(s, 30000, now, 'pending'), otherId = await claim(other, 30000)
  await claim(outsider, 30000, now, 'pending')
  for (const ref of [id, otherId]) await db.prepare(
    "INSERT INTO match_events(id,ref,kind,amount,at,student) SELECT lower(hex(randomblob(16))),id,'payoutInvite',amount,?,student FROM requests WHERE id=?"
  ).bind(now,ref).run()
  const notices = async actor => (await view(actor)).inbox.filter(n=>n.kind==='payoutInvite')
  for (const who of [outsider,guest(),null,'owner']) assert.deepEqual(await notices(who),[])
  assert.deepEqual((await notices(s)).map(n=>n.ref),[id])
  assert.deepEqual((await notices(other)).map(n=>n.ref),[otherId])
  const ids = [(await notices(s))[0].id]
  await api(other,'readNotices',{ids})
  assert.equal((await notices(s))[0].read,false)
  await api(s,'readNotices',{ids})
  assert.equal((await notices(s))[0].read,true)
  await register(other,otherId)
  assert.deepEqual(await notices(other),[])
  await api(other,'removePayout',await requestRef(otherId))
  assert.equal((await notices(other))[0].read,true)
})

async function renewalClaim() {
  const { s, id } = await splitClaim()
  const existing = []
  for (const state of ['done', 'done', 'sent']) {
    const donor = guest(), gift = await direct(donor, 5000)
    await act(donor, 'reveal', gift.id)
    await act(donor, 'send', gift.id)
    if (state === 'done') await act(s, 'receive', gift.id)
    existing.push({ donor, gift: await part(gift.id) })
  }
  assert.equal((await claimRow(id)).payout, null)
  await balance(id, 15000)
  now += 11 * minute // Use a fresh guest network window for subsequent donors.
  const event = hex(16)
  await db.prepare("INSERT INTO match_events(id,ref,kind,amount,at,student,donor) VALUES(?,?,'payoutRenewal',15000,?,?,NULL)")
    .bind(event, id, now, 'student:' + s).run()
  return { s, id, event, existing }
}

async function renewalNotices(actor) {
  const { inbox } = await view(actor)
  assert(!inbox.some(n => n.kind === 'payoutRenewal'))
  return inbox.filter(n => n.kind === 'payoutInvite')
}

function rematchNotice(d, parent, amount) {
  const row = d.mine.find(r => r.id === parent)
  const invites = d.inbox.filter(n => n.kind === 'payoutInvite' && n.ref === parent)
  assert(!d.inbox.some(n => n.kind === 'rematchPayoutInvite'))
  assert.equal(!!row.needsRematchPayout, !!amount)
  assert.equal(invites.length, amount ? 1 : 0)
  if (!amount) return
  const [n] = invites
  assert.equal(row.canRegisterPayout, true)
  assert.equal(n.role, 'student')
  assert.equal(n.amount, amount)
  assert.equal(n.renewal, true)
  assert.equal(n.rematch, true)
  noAccount(n)
  return n
}

test('rematch consent is private, stable across reads, and renewed only for a new release', async () => {
  const { s, donor, id, parent } = await expired(7700)
  rematchNotice(await view(s), parent) // overdue, not yet released
  await answer(donor, id, 'none')
  // The applicant need not be online. Repeated scheduled runs must not
  // deliver another copy, and must not change the available balance.
  await cron()
  await cron()
  assert.equal(await notices(parent, 'rematchPayoutInvite'), 1)
  const snapshots = await Promise.all([view(s), view(s)])
  const first = rematchNotice(snapshots[0], parent, 7700)
  assert.equal(first.read, false)
  assert.deepEqual(rematchNotice(snapshots[1], parent, 7700), first)
  await cron()
  const other = await student(), unrelated = await claim(other, 7700, now + 1)
  rematchNotice(await view(other), unrelated)
  for (const actor of [other, donor, 'owner', null]) assert.deepEqual(await renewalNotices(actor), [])
  await api(other, 'readNotices', { ids: [first.id] })
  assert.deepEqual(rematchNotice(await view(s), parent, 7700), first)
  await api(s, 'readNotices', { ids: [first.id] })
  assert.deepEqual(rematchNotice(await view(s), parent, 7700), { ...first, read: true })
  await register(s, parent, balancePayout)
  rematchNotice(await view(s), parent)
  const next = guest(), gift = await api(next, 'match', await instantForm(next, 7700))
  assert.equal((await part(gift.id)).parent, parent)
  rematchNotice(await view(s), parent)
  await act(next, 'reveal', gift.id)
  now += limit
  await cron()
  await answer(next, gift.id, 'none')
  const second = rematchNotice(await view(s), parent, 7700)
  assert.notEqual(second.id, first.id)
  assert.equal(await notices(parent, 'rematchPayoutInvite'), 2)
  assert.equal(second.read, false)
  await api(next, 'reportLate', { id: gift.id, confirm: true })
  rematchNotice(await view(s), parent) // no request for fresh consent during late-transfer review
})

for (const release of ['manual', 'expired']) {
  test('rematch consent preserves the parent and open amount after an offered share is ' + release, async () => {
    await clean()
    const s = await student(), parent = await claim(s, 30000), donor = guest()
    rematchNotice(await view(s), parent)
    const retained = await matched(guest(), 22300)
    await accept(s, retained)
    const ref = await matched(donor, 7700)
    if (release === 'manual') await act(donor, 'release', ref)
    else now = (await part(ref)).expiresAt
    const notice = rematchNotice(await view(s), parent, 7700)
    assert.equal(notice.read, false)
    assert.equal(await part(ref), null)
    assert.equal((await part(retained)).state, 'authorized')
    assert.deepEqual(rematchNotice(await view(s), parent, 7700), notice)
    await act(s, 'report', retained, { category: 'missing', note: '미입금 확인 요청', confirm: true })
    rematchNotice(await view(s), parent)
  })
}

test('rematch consent skips a usable balance grant and the enabled student-confirmation path', async () => {
  const { s, id } = await splitClaim(balancePayout)
  const donor = guest(), gift = await direct(donor, 5000)
  await act(donor, 'reveal', gift.id)
  now += limit
  await cron()
  await answer(donor, gift.id, 'none')
  const active = await view(s)
  assert.equal(active.fundingImpact.instantAmount, 30000)
  rematchNotice(active, id)
  await cron()
  assert.equal(await notices(id, 'rematchPayoutInvite'), 0)
  await clean()
  const parent = await claim(s, 7700), other = guest()
  await enableConfirmation(parent, s)
  const offer = await api(other, 'match', await confirmationForm(other, 7700))
  await act(other, 'release', offer.id)
  const enabled = await view(s)
  assert.equal(enabled.fundingImpact.confirmAmount, 7700)
  rematchNotice(enabled, parent)
  await cron()
  assert.equal(await notices(parent, 'rematchPayoutInvite'), 0)
  assert.equal(await notices(parent, 'payoutRenewal'), 0)
})

test('payout renewal addresses only the partial applicant and prevents new manual offers', async () => {
  const { s, id, event, existing } = await renewalClaim()
  const other = await student(), donor = guest()
  const invites = await renewalNotices(s)
  assert.equal(invites.length, 1)
  const [notice] = invites
  assert.equal(notice.id, event)
  assert.equal(notice.ref, id)
  assert.equal(notice.amount, 15000)
  assert.equal(notice.role, 'student')
  assert.equal(notice.renewal, true)
  assert.equal(notice.read, false)
  assert.equal((await mine(s, id)).canRegisterPayout, true)
  for (const actor of [other, donor, 'owner', null, ...existing.map(x => x.donor)])
    assert.deepEqual(await renewalNotices(actor), [])
  await api(other, 'readNotices', { ids: [event] })
  await register(s, id, payout, 409)
  assert.deepEqual(await renewalNotices(s), invites)
  const { fundingImpact } = await view(donor)
  assert.equal(fundingImpact.needed, 15000)
  assert.equal(fundingImpact.confirmAmount, 0)
  assert.equal(fundingImpact.instantAmount, 0)
  for (const directConsent of [undefined, true])
    assert.equal((await match(donor, 5000, true, directConsent)).status, 409)
  await api(donor, 'match', await confirmationForm(donor), 409)
  await api(donor, 'match', await instantForm(donor), 409)
  assert.equal(await count('parts', 'parent=?', id), 3)
  const unrelated = await claim(other, 5000)
  const normal = await part(await matched(donor, 5000))
  assert.equal(normal.parent, unrelated)
  assert.equal(normal.state, 'offered')
  assert.deepEqual(await renewalNotices(s), invites)
  for (const { gift } of existing) assert.deepEqual(await part(gift.id), gift)
  await balance(id, 15000)
})

test('payout renewal unlocks only instant checkout for the remaining amount and preserves prior transfers', async () => {
  const { s, id, existing } = await renewalClaim()
  await register(s, id, balancePayout)
  assert.deepEqual(await renewalNotices(s), [])
  const grant = await claimRow(id)
  const donor = guest()
  assert.equal((await view(donor)).fundingImpact.instantAmount, 15000)
  await api(donor, 'match', await confirmationForm(donor), 409)
  for (const directConsent of [undefined, true])
    assert.equal((await match(donor, 5000, true, directConsent)).status, 409)
  assert.deepEqual(await claimRow(id), grant)
  for (const amount of [4000, 4000, 4000, 3000]) {
    const d = guest(), result = await api(d, 'match', await instantForm(d, 4000))
    noAccount(result, grant.payout)
    assert.equal(result.immediate, true)
    assert.equal(result.amount, amount)
    assert.equal((await part(result.id)).parent, id)
    assert.equal((await act(d, 'reveal', result.id)).account, account)
  }
  assert.equal((await claimRow(id)).payout, null)
  assert.deepEqual(await renewalNotices(s), [])
  for (const { gift } of existing) assert.deepEqual(await part(gift.id), gift)
  await balance(id, 0)
})

test('payout renewal keeps the original notice read after an unused registration expires', async () => {
  const { s, id, event } = await renewalClaim()
  await register(s, id, balancePayout)
  assert.deepEqual(await renewalNotices(s), [])
  now += day
  await cron()
  const noticesAfterExpiry = await renewalNotices(s)
  assert.equal(noticesAfterExpiry.length, 1)
  assert.equal(noticesAfterExpiry[0].id, event)
  assert.equal(noticesAfterExpiry[0].read, true)
  assert.equal(noticesAfterExpiry[0].renewal, true)
  assert.equal(await notices(id, 'payoutRenewal'), 1)
  assert.equal((await claimRow(id)).payout, null)
  assert.equal((await match(guest(), 5000)).status, 409)
  await balance(id, 15000)
})

test('earlier pending claims can add an account or wait for a donor without reapplying', async () => {
  await clean()
  const s = await student(), other = await student(), donor = guest()
  const id = await claim(s, 30000, now - minute, 'pending')
  const original = await claim(other, 30000, now, 'pending')
  assert.equal((await mine(s, id)).canRegisterPayout, true)
  for (const bad of invalidDirectPayouts) noAccount(await register(s, id, { ...payout, ...bad }, 400))
  for (const bad of [splitPayout, deferred]) noAccount(await register(s, id, bad, 400))
  assert.equal((await claimRow(id)).payout, null)
  await register(s, id)
  assert.equal((await mine(s, id)).payoutSharesLeft, undefined)
  await approve(id)
  await approve(original)
  assert.equal((await mine(other, original)).canRegisterPayout, true)
  assert.equal((await direct(guest())).parent, id)
  const offer = await match(donor, 30000, true, true)
  assert.equal(offer.status, 200)
  const gift = await part(offer.body.id)
  assert.equal(gift.parent, original)
  assert.equal(gift.state, 'offered')
  assert.equal(gift.payment, null)
  await act(donor, 'reveal', gift.id, {}, 403)
  await accept(other, gift.id)
  assert.equal((await act(donor, 'reveal', gift.id)).account, account)
  assert.equal(await count('requests', '1=1'), 2)
})

const useRegistered = { consent: true, useRegistered: true }
test('deferred payout is confidential through a split and requires consent for that donor only', async () => {
  await clean()
  const s = await student(), other = await student(), a = guest(), b = guest()
  const id = await legacyHeldClaim(s)
  const row = await claimRow(id)
  assert(row.heldAccount && row.payoutUntil === now + day)
  assert.equal(row.payout, null)
  noAccount(row)
  assert.equal((await mine(s, id)).confirmPayout, true)
  assert.equal((await mine(s, id)).payoutSharesLeft, undefined)
  await register(s, id, payout, 409)
  await approve(id)
  const offers = await Promise.all([a,b].map(async who => ({ who, result: await match(who,15000,true,true) })))
  for (const { result } of offers) {
    assert.equal(result.status, 200)
    assert(!result.body.immediate)
    noAccount(result.body, row.heldAccount)
  }
  const gifts = await Promise.all(offers.map(({ result }) => part(result.body.id)))
  const i = gifts.findIndex(g => g.heldAccount === row.heldAccount)
  assert.notEqual(i, -1)
  const first = gifts[i], second = gifts[1-i], donor = offers[i].who
  assert.equal(first.state, 'offered')
  assert.equal(first.payment, null)
  assert.equal(second.heldAccount, null)
  assert.equal((await claimRow(id)).heldAccount, null)
  assert.equal((await claimRow(id)).payoutUntil, null)
  assert.equal((await mine(s,id)).parts.find(p => p.id === first.id).confirmPayout, true)
  for (const who of [null, 'owner', other, a, b, s]) {
    const dashboard = await view(who)
    noAccount(dashboard, row.heldAccount)
    if (who !== s) assert(!JSON.stringify(dashboard).includes('confirmPayout'))
  }
  await act(donor, 'reveal', first.id, {}, 403)
  await act(other, 'accept', first.id, useRegistered, 403)
  await act(s, 'accept', first.id, { useRegistered: true }, 400)
  await act(s, 'accept', second.id, useRegistered, 409)
  await act(s, 'accept', first.id, useRegistered)
  const authorized = await part(first.id)
  assert.equal(authorized.heldAccount, null)
  assert.match(authorized.payment, /^v2:/)
  await act(offers[1-i].who, 'reveal', first.id, {}, 403)
  const open = await act(donor, 'reveal', first.id)
  assert.equal(open.account, account)
  assert.equal(open.transferExpiresAt, now + limit)
  await act(donor, 'send', first.id)
  await act(s, 'receive', first.id)
  assert.equal((await claimRow(id)).received, 15000)
  await accept(s, second.id)
})

test('deferred payout is cleared on withdrawal, rejection, cancellation or registration expiry', async () => {
  for (const how of ['removePayout','reject','cancel','expiry']) {
    await clean()
    const s = await student()
    const id = await legacyHeldClaim(s)
    if (how === 'expiry') { now += day; await cron() }
    else await api(how === 'reject' ? 'owner' : s, how, { ...await requestRef(id), note: '테스트 확인' })
    const row = await claimRow(id)
    assert.equal(row.heldAccount, null)
    assert.equal(row.payoutUntil, null)
    assert.equal(row.payout, null)
    if (how === 'removePayout') {
      await register(s, id)
      await approve(id)
      assert.equal((await direct(guest())).parent, id)
    }
  }
})

test('deferred payout never follows an expired or released connection', async () => {
  for (const how of ['student','donor','expire','tooLate','replace']) {
    await clean()
    const s = await student(), donor = guest()
    const id = await legacyHeldClaim(s)
    await approve(id)
    if (how === 'tooLate') now += day
    const ref = await matched(donor, 30000)
    const gift = await part(ref)
    assert.equal(!!gift.heldAccount, how !== 'tooLate')
    if (how === 'replace') {
      await act(s, 'accept', ref, { bank:payout.bank, holder:payout.holder, account:'0000001234', consent:true })
      assert.equal((await part(ref)).heldAccount, null)
      assert.equal((await act(donor, 'reveal', ref)).account, '0000001234')
      continue
    }
    if (how === 'expire') {
      now = gift.expiresAt - 1
      await cron()
      assert((await part(ref)).heldAccount)
      now = gift.expiresAt
      await cron()
      assert.equal((await part(ref))?.heldAccount ?? null, null)
      await api(s, 'accept', { ...useRegistered, id:ref, rev:gift.rev }, 409)
    } else await act(how === 'student' ? s : donor, 'release', ref)
    assert.equal(await part(ref), null)
    const next = await matched(guest(), 30000)
    await act(s, 'accept', next, useRegistered, 409)
    assert.equal((await part(next)).heldAccount, null)
    await accept(s, next)
  }
})

test('payout burst on a shared guest network falls back to manual consent without blocking donations', async () => {
  await clean()
  for(let i=0;i<7;i++){
    const s=await student(), donor=guest()
    actors[donor]['cf-connecting-ip']='192.0.2.12'
    const id = i === 6 ? (await api(s, 'apply', taxiBill(splitPayout))).id : await claim(s, 30000)
    if(i===6)await approve(id)
    else await register(s,id)
    if(i===6){
      const original = await claimRow(id)
      noAccount(await api(donor, 'match', await instantForm(donor, 10000), 409), original.payout)
      assert.deepEqual(await claimRow(id), original)
      assert.equal(await count('parts', 'parent=?', id), 0)
    }
    const result=await match(donor,i===6?10000:30000,true,true)
    assert.equal(result.status,200)
    assert.equal(!!result.body.immediate,i<6)
    if(i===6){
      assert.equal((await part(result.body.id)).state,'offered')
      assert.equal((await claimRow(id)).payout,null)
      assert.equal((await mine(s,id)).payoutSharesLeft,undefined)
      await act(donor,'reveal',result.body.id,{},403)
      await accept(s,result.body.id)
      assert.equal((await act(donor,'reveal',result.body.id)).account,account)
    }
  }
  const {results}=await db.prepare("SELECT bucket,hits FROM auth_mail_quota WHERE bucket GLOB 'payout:*'").all()
  assert.equal(results.length,1)
  const [quota]=results
  assert.equal(quota.hits,6)
  assert(!quota.bucket.includes('192.0.2.12'))
  now+=10*minute
  await cron()
  assert.equal(await count('auth_mail_quota',"bucket GLOB 'payout:*'"),0)
})

test('payout registration and withdrawal require the owner and the current revision', async () => {
  await clean()
  const s = await student(), other = await student(), donor = guest(), id = await claim(s, 30000)
  const first = await requestRef(id)
  await register(null, id, payout, 401)
  for (const actor of [other, donor]) await register(actor, id, payout, 403)
  await register(s, id)
  const updated = await requestRef(id)
  assert.equal(updated.rev, first.rev + 1)
  await api(s, 'registerPayout', { ...first, payout }, 409)
  await api(s, 'removePayout', first, 409)
  for (const actor of [other, donor]) await api(actor, 'removePayout', updated, 403)
  assert.equal((await mine(s, id)).payoutRegistered, true)
  await api(s, 'removePayout', updated)
  assert.equal((await claimRow(id)).payout, null)
  assert.equal((await mine(s, id)).canRegisterPayout, true)
  await api(s, 'registerPayout', { ...updated, payout }, 409)
  const r = await match(donor, 30000, true, true)
  assert.equal(r.status, 200)
  assert(!r.body.immediate)
  assert.equal((await part(r.body.id)).state, 'offered')
  await act(donor, 'reveal', r.body.id, {}, 403)
  await accept(s, r.body.id)
  assert.equal((await act(donor, 'reveal', r.body.id)).account, account)
})

test('payout checks student eligibility again at registration, match and first disclosure', async () => {
  await clean()
  const s = await student(), parent = await claim(s, 30000), donor = guest()
  const eligible = flag => db.prepare('UPDATE student_mail SET school=? WHERE student=?').bind(+flag, 'student:' + s).run()
  await eligible(false)
  await register(s, parent, payout, 403)
  await eligible(true)
  await register(s, parent)
  await eligible(false)
  assert.equal((await match(donor, 30000, true, true)).status, 409)
  await eligible(true)
  const gift = await direct(donor)
  await eligible(false)
  noAccount(await act(donor, 'reveal', gift.id, {}, 403))
  assert.equal((await part(gift.id)).accountOpenedAt, 0)
  await eligible(true)
  assert.equal((await act(donor, 'reveal', gift.id)).account, account)
})

test('payout is erased on cancellation or rejection and cannot be added to a closed claim', async () => {
  for (const action of ['cancel', 'reject']) {
    await clean()
    const s = await student(), { id } = await api(s, 'apply', taxiBill(splitPayout))
    await api(action === 'cancel' ? s : 'owner', action, { ...await requestRef(id), note: '사진 재확인' })
    assert.equal((await claimRow(id)).payout, null)
    await register(s, id, payout, 409)
    assert.equal((await match(guest(), 30000, true, true)).status, 409)
  }
})

test('payout for the remaining balance is discarded when a partly received claim is closed', async () => {
  const { s, parent, id, donor } = await linked(50000, 10000)
  await act(donor, 'reveal', id)
  await act(donor, 'send', id)
  await act(s, 'receive', id)
  await register(s, parent)
  await api('owner', 'closePartial', await requestRef(parent))
  const row = await claimRow(parent)
  assert.equal(row.state, 'partial')
  assert.equal(row.received, 10000)
  assert.equal(row.payout, null)
  assert.equal((await match(guest(), 40000, true, true)).status, 409)
})

test('payout consumed by one of two simultaneous split matches, with no access for the other', async () => {
  await clean()
  const s = await student(), parent = await claim(s, 30000)
  await register(s, parent)
  const donors = [guest(), guest()]
  const results = await Promise.all(donors.map(d => match(d, 15000, true, true)))
  assert.deepEqual(results.map(r => r.status), [200, 200])
  assert.equal(results.filter(r => r.body.immediate).length, 1)
  const directIndex = results.findIndex(r => r.body.immediate)
  const { id } = results[directIndex].body, other = 1 - directIndex, second = results[other].body.id
  assert.equal((await part(second)).state, 'offered')
  assert.equal((await part(second)).payment, null)
  assert.equal(await notices(second, 'accepted'), 0)
  await act(donors[other], 'reveal', second, {}, 403)
  await act(donors[other], 'reveal', id, {}, 403)
  assert.equal((await act(donors[directIndex], 'reveal', id)).account, account)
  await register(s, parent, payout, 409)
  await balance(parent, 0)
})

test('payout registration, withdrawal and reuse for a new split leave existing gifts intact', async () => {
  const { s, parent, id, donor } = await linked(60000, 20000)
  const { transferExpiresAt } = await act(donor, 'reveal', id)
  const offered = await matched(guest(), 10000)
  const oldRows = await Promise.all([part(id), part(offered)])
  const otherAccount = '101234567890'
  secrets.push(otherAccount)
  await register(s, parent)
  await api(s, 'removePayout', await requestRef(parent))
  await register(s, parent, { ...payout, account: otherAccount })
  const next = await student(), gift = await direct(next)
  assert.equal((await act(next, 'reveal', gift.id)).account, otherAccount)
  assert.deepEqual(await Promise.all([part(id), part(offered)]), oldRows)
  now += minute
  const reopened = await act(donor, 'reveal', id)
  assert.equal(reopened.account, account)
  assert.equal(reopened.transferExpiresAt, transferExpiresAt)
  await act(donor, 'send', id)
  await act(s, 'receive', id)
  await balance(parent, 0)
  assert.equal((await claimRow(parent)).received, 20000)
})

test('payout consent does not carry over from an older donor client to a new donor', async () => {
  await clean()
  const s = await student(), id = await claim(s, 30000), old = guest()
  await register(s, id)
  const initial = await matched(old, 10000)
  assert.equal((await part(initial)).state, 'offered')
  assert.equal((await claimRow(id)).payout, null)
  const res = await match(guest(), 20000, true, true)
  assert.equal(res.status, 200)
  assert(!res.body.immediate)
  assert.equal((await part(res.body.id)).state, 'offered')
  await accept(s, initial)
  assert.equal((await act(old, 'reveal', initial)).account, account)
})

test('payout preserves queue order and a failed match does not consume the next grant', async () => {
  await clean()
  const earlier = await claim(await student(), 30000, now - minute)
  const s = await student(), later = await claim(s, 30000)
  await register(s, later)
  const donor = guest(), first = await match(donor, 30000, true, true)
  assert.equal(first.status, 200)
  assert.equal((await part(first.body.id)).parent, earlier)
  assert(!first.body.immediate)
  assert.equal((await match(donor, 30000, true, true)).status, 409)
  assert((await mine(s, later)).payoutRegistered)
  assert.equal((await direct(guest())).parent, later)
})

test('payout withdrawal racing a new match cannot both succeed and disclose the account', async () => {
  await clean()
  const s = await student(), parent = await claim(s, 30000), donor = guest()
  await register(s, parent)
  const ref = await requestRef(parent)
  const { config, matchVersion } = await view(donor)
  const [offer, withdrawal] = await Promise.all([
    raw(donor, 'match', { max: 30000, split: true, sender: '연습후원', consent: true, directConsent: true, configRev: config.rev, matchVersion }),
    raw(s, 'removePayout', ref),
  ])
  assert([200, 409].includes(offer.status))
  assert([200, 409].includes(withdrawal.status))
  if (offer.body.immediate) {
    assert.equal(withdrawal.status, 409)
    assert.equal((await act(donor, 'reveal', offer.body.id)).account, account)
  } else {
    assert.equal(withdrawal.status, 200)
    if (offer.status === 200) await act(donor, 'reveal', offer.body.id, {}, 403)
  }
  assert.equal((await claimRow(parent)).payout, null)
})

test('payout registration expires after 24 hours before a match, even without a scheduled run', async () => {
  for (const scheduled of [true, false]) {
    await clean()
    const s = await student(), id = await claim(s, 30000), donor = guest()
    await register(s, id)
    now += day
    if (scheduled) {
      await cron()
      assert.equal((await claimRow(id)).payout, null)
    }
    const result = await match(donor, 30000, true, true)
    assert.equal(result.status, 200)
    assert(!result.body.immediate)
    assert.equal((await part(result.body.id)).state, 'offered')
    await act(donor, 'reveal', result.body.id, {}, 403)
    assert.equal((await claimRow(id)).payout, null)
  }
})

test('unopened payout expires once and the next donor must wait for new consent', async () => {
  await clean()
  const s = await student(), parent = await claim(s, 30000), donor = guest()
  await register(s, parent)
  now += minute // The old single-use grant retains its full post-match window.
  const gift = await direct(donor)
  assert.equal(gift.payoutUntil, now + day)
  now += day
  await Promise.all([cron(), cron()])
  assert.equal(await part(gift.id), null)
  assert.equal(await notices(gift.id, 'expired'), 1)
  await balance(parent, 30000)
  noAccount(await api(donor, 'reveal', { id: gift.id, rev: gift.rev }, 409))
  const next = await match(guest(), 30000, true, true)
  assert.equal(next.status, 200)
  assert.equal((await part(next.body.id)).state, 'offered')
})

test('opening payout just before the unopened deadline starts a full ten minutes', async () => {
  await clean()
  const s = await student(), parent = await claim(s, 30000), donor = guest()
  await register(s, parent)
  const { id } = await direct(donor)
  now += day - minute
  const opened = await act(donor, 'reveal', id)
  assert.equal(opened.transferExpiresAt, now + limit)
  now += minute
  await cron()
  assert.equal((await act(donor, 'reveal', id)).remainingSeconds, 540)
  now += limit - minute
  await cron()
  assert.equal((await part(id)).state, 'overdue')
  assert.equal((await part(id)).payment, null)
  assert.equal(await notices(id, 'expired'), 0)
  await balance(parent, 0)
  await answer(donor, id, 'none')
  const next = await match(guest(), 30000, true, true)
  assert.equal(next.status, 200)
  assert.equal((await part(next.body.id)).state, 'offered')
})

;(async () => {
  db = await mf.getD1Database('DB')
  for (const f of fs.readdirSync(root + '/drizzle').filter(f => f.endsWith('.sql')).sort())
    await db.batch(fs.readFileSync(root + '/drizzle/' + f, 'utf8').split('--> statement-breakpoint').map(s => s.trim()).filter(Boolean).map(s => db.prepare(s)))
  await api('owner', 'save', { name: '모의 총회', date: '2026-12-28', place: '모의 장소', contact: '모의 문의처', cap: 100000, accepting: 1, funding: 1, stage: 'settle', rev: 0 })
  const only = process.argv[2], failed = []
  for (const [name, run] of cases) {
    if (only && !name.includes(only)) continue
    try { await run(); checks++; console.log('✓', name) }
    catch (e) { failed.push(name); console.error('✗', name, '\n', e.stack.split('\n').slice(0, 5).join('\n')) }
  }
  const output = logs.join('')
  for (const secret of secrets) assert(!output.includes(secret), 'server log contains private data')
  assert.equal(external, 0)
  console.log(checks + ' transfer deadline checks passed')
  if (failed.length) process.exitCode = 1
})().catch(e => { console.error(e); process.exitCode = 1 }).finally(() => mf.dispose())

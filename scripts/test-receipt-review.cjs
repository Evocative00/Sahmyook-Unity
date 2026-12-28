// Only the in-memory Worker sees the synthetic approval. Never change the built files.
const assert = require('node:assert/strict')
const { createHash, randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Miniflare, Response } = require('miniflare')
const root = path.resolve(__dirname, '..'), dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const hex = (size = 32) => randomBytes(size).toString('hex')
const sha = (text, encoding = 'base64') => createHash('sha256').update(text).digest(encoding)
const ref = 'P' + hex(6).slice(1).toUpperCase(), parent = hex(6).toUpperCase()
const amount = 8500, minute = 60000, created = Date.now() - 20 * minute, rev = 3
const openedAt = created + 2000, received = openedAt + 25000
const approval = sha([ref, parent, amount, rev, created, openedAt, received].join('|'), 'hex')
const source = fs.readFileSync(path.join(root, 'app/receipt-review-server.ts'), 'utf8')
const original = source.match(/const approval\s*=\s*['"]([a-f0-9]{64})['"]/)[1]
const files = fs.readdirSync(dist, { recursive: true }).filter(f => f !== 'index.js' && f.endsWith('.js'))
const modules = ['index.js', ...files].map(file => {
  const filename = path.join(dist, file)
  const contents = fs.readFileSync(filename, 'utf8').replaceAll(original, approval)
  return { type: 'ESModule', path: filename, contents }
})
assert(modules.some(m => m.contents.includes(approval)), 'Review code missing from built worker')
const mf = new Miniflare({
  cf: false, compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
  modulesRoot: dist, modules, d1Databases: ['DB'], r2Buckets: ['BUCKET'], d1Persist: false, r2Persist: false,
  bindings: { TRUST_SITES_AUTH: '1', ADMIN_EMAIL: 'organizer@example.test', MAIL_KEY: hex(), PAYMENT_KEY: hex() },
  outboundService: () => new Response('offline', { status: 503 }),
})
const student = 'student:fixture', session = hex(), receipt = hex(20), donor = 'guest:' + sha('ride:v1:' + receipt)
const actors = {
  owner: { 'x-ride-console': '1', 'oai-authenticated-user-id': 'organizer', 'oai-authenticated-user-email': 'organizer@example.test' },
  student: { 'x-ride-session': session }, donor: { 'x-ride-receipt': receipt }, other: { 'x-ride-receipt': hex(20) },
}
const { 'x-ride-console': _console, ...participantTab } = actors.owner
actors.participantTab = participantTab
async function api(actor, data, expected = 200) {
  const response = await mf.dispatchFetch('http://fixture.test/api', {
    headers: { ...actors[actor], 'x-ride': '1', 'content-type': 'application/json' },
    ...(data && { method: 'POST', body: JSON.stringify(data) }),
  })
  const result = await response.json()
  if (expected !== 'race') assert.equal(response.status, expected, actor + ' ' + response.status + ' ' + result.error)
  return expected === 'race' ? response.status : result
}

async function run() {
  const db = await mf.getD1Database('DB')
  const stmt = (sql, ...args) => db.prepare(sql).bind(...args)
  for (const file of fs.readdirSync(path.join(root, 'drizzle')).filter(f => f.endsWith('.sql')).sort()) {
    for (const sql of fs.readFileSync(path.join(root, 'drizzle', file), 'utf8').split('--> statement-breakpoint'))
      if (sql.trim()) await db.prepare(sql.trim()).run()
  }
  await api('owner', { action: 'save', name: '모의 총회', date: '2090-03-13', place: '모의 장소', contact: '모의 문의처',
    cap: 100000, accepting: 1, funding: 1, stage: 'settle', rev: 0 })
  await db.batch([
    stmt("INSERT INTO student_mail(student,address,code,account) VALUES(?,'student@example.test','mail:fixture','fixture')", student),
    stmt('INSERT INTO student_sessions(digest,student,expires) VALUES(?,?,?)', sha('student-session:' + session), student, Date.now() + 60 * minute),
    stmt("INSERT INTO enrollments(id,student,numberKey,state,note,hint,updated) VALUES(?,?,?,'approved','','suwings',?)", hex(), student, hex(), created),
    stmt("INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev,received) VALUES(?,?,'mail:fixture',?,0,?,'done',?,?,5,?)",
      parent, student, amount, amount, created - minute, received, amount),
    stmt(`INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev,accountOpenedAt,transferExpiresAt)
      VALUES(?,?,?,?,'done',?,?,?,?,?)`, ref, parent, donor, amount, created, received, rev, openedAt, openedAt + 10 * minute),
    ...Object.entries({ matched: created, accepted: created, opened: openedAt, received })
      .map(([kind, at]) => stmt('INSERT INTO match_events(id,ref,kind,amount,at,student,donor) VALUES(?,?,?,?,?,?,?)',
        hex(16), ref, kind, amount, at, student, donor)),
  ])
  const action = { action: 'reviewReceiptOnce', id: ref, rev, release: true, confirm: true }
  const claim = async () => (await api('owner')).queue.find(r => r.id === parent)
  const events = kind => stmt('SELECT COUNT(*) n FROM match_events WHERE ref=? AND kind=?', ref, kind).first('n')
  const originalReceipt = await stmt("SELECT * FROM match_events WHERE ref=? AND kind='received'", ref).first()
  assert.equal((await claim()).parts[0].canReviewReceipt, true)
  for (const actor of ['participantTab', 'student', 'donor', 'other']) {
    assert(!JSON.stringify(await api(actor)).includes('"canReviewReceipt"'))
    await api(actor, action, 403)
  }
  assert([400, 409].includes(await api('owner', { ...action, confirm: false }, 'race')))
  assert([400, 409].includes(await api('owner', { ...action, release: undefined }, 'race')))
  await api('owner', { ...action, rev: rev - 1 }, 409)
  // Even an otherwise identical receipt with a different revision is out of scope.
  await stmt('UPDATE parts SET rev=rev+1 WHERE id=?', ref).run()
  assert(!(await claim()).parts[0].canReviewReceipt)
  await api('owner', { ...action, rev: rev + 1 }, 409)
  await stmt('UPDATE parts SET rev=? WHERE id=?', rev, ref).run()
  await stmt('INSERT INTO reconciliation_log(id,version,checked,amount,at) VALUES(?,1,1,?,?)', parent, amount, Date.now()).run()
  await api('owner', action, 409)
  await stmt('DELETE FROM reconciliation_log WHERE id=?', parent).run()
  await stmt('UPDATE parts SET reportedAt=? WHERE id=?', received - 1, ref).run()
  await api('owner', action, 409)
  await stmt('UPDATE parts SET reportedAt=NULL WHERE id=?', ref).run()
  assert.equal((await claim()).received, amount)
  assert.equal(await events('released'), 0)

  const race = await Promise.all([api('owner', action, 'race'), api('owner', action, 'race')])
  assert.deepEqual(race.sort(), [200, 409])
  await api('owner', action, 409)
  const restored = await claim()
  assert.deepEqual([restored.state, restored.received, restored.remaining, restored.parts.length], ['ready', 0, amount, 0])
  assert.equal(await stmt('SELECT COUNT(*) n FROM parts WHERE id=?', ref).first('n'), 0)
  assert.equal(await events('received'), 1)
  assert.deepEqual(await stmt("SELECT * FROM match_events WHERE ref=? AND kind='received'", ref).first(), originalReceipt)
  assert.equal(await events('released'), 1)
  assert.equal(await events('reopened'), 0)
  const { disputes } = await api('owner')
  assert.equal(disputes.length, 1)
  const [d] = disputes
  assert.deepEqual([d.ref, d.parent, d.amount, d.state, d.role, d.category, d.studentAnswer, d.donorAnswer],
    [ref, parent, amount, 'released', 'operator', 'missing', '', ''])
  assert(d.reviewed >= received && d.reviewed === d.closed)
  const history = await stmt('SELECT parent,amount,releasedBy,releasedAt,expiredAt,openedAt,deadline,studentAnswer,donorAnswer FROM transfer_timeouts WHERE id=?', ref).first()
  assert.deepEqual(history, { parent, amount, releasedBy: 'exception', releasedAt: d.closed, expiredAt: 0, openedAt,
    deadline: openedAt + 10 * minute, studentAnswer: '', donorAnswer: '' })
  const invites = view => view.inbox.filter(n => n.kind === 'payoutInvite')
  for (const actor of ['student', 'donor', 'other']) {
    const view = await api(actor)
    const notices = view.inbox.filter(n => n.kind === 'released')
    if (actor === 'student') {
      assert(view.mine[0].needsRematchPayout && view.mine[0].canRegisterPayout)
      assert.equal(view.mine[0].timeouts[0].releasedBy, 'exception')
      assert.deepEqual(invites(view).map(n => [n.ref, n.amount, n.role, n.rematch, n.read]), [[parent, amount, 'student', true, false]])
    } else {
      assert.equal(invites(view).length, 0)
      assert(!JSON.stringify(view).includes('"needsRematchPayout"'))
    }
    if (actor === 'other') {
      assert.equal(notices.length, 0)
      assert(!view.disputes?.length)
      continue
    }
    if (actor === 'donor') assert.equal(view.lapsed[0].releasedBy, 'exception')
    assert.equal(notices.length, 1)
    assert.deepEqual([notices[0].ref, notices[0].role, notices[0].read], [ref, actor, false])
    assert.equal(view.disputes[0].id, d.id)
    assert(!('detail' in view.disputes[0]))
  }
  const offer = async (actor, instant, expected) => {
    const { matchVersion, config } = await api(actor)
    return api(actor, {
      action: 'match', max: amount, split: false, sender: '테스트', cheer: '', consent: true,
      matchVersion, configRev: config.rev,
      ...(instant ? { instantOnly: true, directConsent: true } : { confirmOnly: true, confirmConsent: true }),
    }, expected)
  }
  for (const actor of ['other', 'donor']) {
    await offer(actor, true, 409)
    await offer(actor, false, 409)
  }
  assert.equal((await claim()).parts.length, 0)
  const payout = { ...require('./payout-fixture.cjs'), version: 'balance-v1' }
  await api('student', { action: 'registerPayout', id: parent, rev: restored.rev, payout })
  const ready = await api('student')
  assert(ready.mine[0].payoutRegistered && ready.mine[0].payoutBalance)
  assert(!ready.mine[0].needsRematchPayout)
  assert.deepEqual(invites(ready), [])
  await offer('other', false, 409)
  await offer('donor', true, 409)
  const matched = await offer('other', true, 200)
  assert(matched.immediate && matched.amount === amount)
  assert.deepEqual((await claim()).parts.map(p => [p.id, p.state]), [[matched.id, 'authorized']])
  await api('owner', action, 409)
  await api('donor', { action: 'reportLate', id: ref, confirm: true })
  const frozen = await claim()
  assert.deepEqual([frozen.frozen, frozen.received, frozen.timeouts[0].lateRole], [true, 0, 'donor'])
  assert.equal(await events('released'), 1)
  console.log('Single receipt correction: operator scope, evidence, concurrency, private notices, fresh consent, rematch and late report passed')
}
run().finally(() => mf.dispose()).catch(error => { console.error(error); process.exitCode = 1 })

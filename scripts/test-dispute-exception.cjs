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
const id = hex(6).toUpperCase(), ref = 'P' + hex(6).slice(1).toUpperCase(), parent = hex(6).toUpperCase()
const amount = 9300, minute = 60000, created = Date.now() - 150 * minute
const openedAt = created + minute, deadline = openedAt + 10 * minute, reportedAt = openedAt + minute
const opened = created + 75 * minute, studentAt = opened + 5 * minute, reviewed = studentAt + minute
const approval = sha([id, ref, parent, amount, opened, reviewed, studentAt].join('|'), 'hex')
const source = fs.readFileSync(path.join(root, 'app/dispute-exception.ts'), 'utf8')
const original = source.match(/const approval\s*=\s*['"]([a-f0-9]{64})['"]/)[1]
const files = fs.readdirSync(dist, { recursive: true }).filter(f => f !== 'index.js' && f.endsWith('.js'))
const modules = ['index.js', ...files].map(file => {
  const filename = path.join(dist, file)
  const contents = fs.readFileSync(filename, 'utf8').replaceAll(original, approval)
  return { type: 'ESModule', path: filename, contents }
})
assert(modules.some(m => m.contents.includes(approval)), 'Exception code missing from built worker')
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
    stmt("INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev) VALUES(?,?,'mail:fixture',?,0,?,'ready',?,?,5)",
      parent, student, amount, amount, created, opened),
    stmt(`INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev,accountOpenedAt,transferExpiresAt,reportedAt)
      VALUES(?,?,?,?,'hold',?,?,4,?,?,?)`, ref, parent, donor, amount, created, opened, openedAt, deadline, reportedAt),
    stmt(`INSERT INTO disputes(id,ref,parent,amount,student,donor,role,category,detail,state,version,opened,reviewed,studentAnswer,studentAt)
      VALUES(?,?,?,?,?,?,'student','missing','모의 미입금','review',3,?,?,'none',?)`, id, ref, parent, amount, student, donor, opened, reviewed, studentAt),
    ...Object.entries({ matched: created, opened: openedAt, sent: reportedAt, reported: opened, reviewing: reviewed })
      .map(([kind, at]) => stmt('INSERT INTO match_events(id,ref,kind,amount,at,student,donor) VALUES(?,?,?,?,?,?,?)', hex(16), ref, kind, amount, at, student, donor)),
  ])
  const action = { action: 'releaseDisputeOnce', id, version: 3, confirm: true }
  const view = async actor => (await api(actor)).disputes[0]
  const originalCase = await stmt('SELECT * FROM disputes WHERE id=?', id).first()
  assert.equal((await view('owner')).canReleaseOnce, true)
  await api('participantTab', action, 403)
  for (const who of ['student', 'donor']) {
    const record = await view(who)
    assert.equal(record.id, id)
    assert(!Object.hasOwn(record, 'canReleaseOnce'))
    await api(who, action, 403)
  }
  await api('owner', { ...action, action: 'finishDispute', result: 'released', resolution: '미확인 상태' }, 409)
  await api('owner', { ...action, confirm: false }, 409)
  await api('owner', { ...action, version: 2 }, 409)
  await stmt('UPDATE settings SET funding=0 WHERE id=1').run()
  await api('owner', action, 409)
  await stmt('UPDATE settings SET funding=1 WHERE id=1').run()
  await stmt("UPDATE enrollments SET state='rejected' WHERE student=?", student).run()
  await api('owner', action, 409)
  await stmt("UPDATE enrollments SET state='approved' WHERE student=?", student).run()
  // The approval is bound to this exact complaint, not a generic eligibility rule.
  const otherId = hex(6).toUpperCase()
  await stmt('UPDATE disputes SET id=? WHERE id=?', otherId, id).run()
  assert(!(await view('owner')).canReleaseOnce)
  await api('owner', { ...action, id: otherId }, 409)
  await stmt("UPDATE disputes SET id=?,donorAnswer='paid',donorAt=? WHERE id=?", id, Date.now(), otherId).run()
  assert(!(await view('owner')).canReleaseOnce)
  await api('owner', action, 409)
  await stmt("UPDATE disputes SET donorAnswer='',donorAt=0 WHERE id=?", id).run()
  assert.deepEqual(await stmt('SELECT * FROM disputes WHERE id=?', id).first(), originalCase)
  const race = await Promise.all([api('owner', action, 'race'), api('owner', action, 'race')])
  assert.deepEqual(race.sort(), [200, 409])
  await api('owner', action, 409)
  const { closed, resolution, ...result } = await stmt('SELECT * FROM disputes WHERE id=?', id).first()
  assert(closed >= reviewed)
  assert.match(resolution, /미응답/)
  assert.deepEqual({ ...result, closed, resolution }, { ...originalCase, closed, resolution, state: 'released', version: 4 })
  const board = await api('owner')
  assert(!board.disputes[0].canReleaseOnce)
  const claim = board.queue.find(r => r.id === parent)
  assert.equal(claim.state, 'ready')
  assert.equal(claim.received, 0)
  assert.equal(claim.remaining, amount)
  assert.equal(claim.parts.length, 0)
  const history = await stmt('SELECT releasedBy,releasedAt,expiredAt,openedAt,deadline,studentAnswer,studentAt,donorAnswer,donorAt FROM transfer_timeouts WHERE id=?', ref).first()
  assert.deepEqual(history, { releasedBy: 'exception', releasedAt: closed, expiredAt: 0, openedAt, deadline, studentAnswer: 'none', studentAt, donorAnswer: '', donorAt: 0 })
  assert.equal(await stmt("SELECT COUNT(*) n FROM match_events WHERE ref=? AND kind='resolved'", ref).first('n'), 1)
  assert.equal(await stmt("SELECT at FROM match_events WHERE ref=? AND kind='sent'", ref).first('at'), reportedAt)
  assert.equal((await api('donor')).lapsed[0].releasedBy, 'exception')
  assert.equal((await api('student')).mine[0].timeouts[0].releasedBy, 'exception')
  const offer = { action: 'match', max: amount, split: true, sender: '테스트', consent: true }
  await api('donor', offer, 409)
  await api('other', offer)
  assert.equal((await api('owner')).disputeHistory.student[0].rematches.length, 1)
  await api('donor', { action: 'reportLate', id: ref, confirm: true })
  const frozen = (await api('owner')).queue.find(r => r.id === parent)
  assert.equal(frozen.frozen, true)
  assert.equal(frozen.received, 0)
  assert.equal(frozen.timeouts[0].lateRole, 'donor')
  console.log('Single-case release, unaltered evidence, role checks, replay protection and late transfer review passed')
}
run().finally(() => mf.dispose()).catch(error => { console.error(error); process.exitCode = 1 })

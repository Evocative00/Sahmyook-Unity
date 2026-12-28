// Run after build. The simulated clock and fake money exist only inside this
// disposable local Worker. The test never calls a real mail or payment service.
const assert = require('node:assert/strict')
const { createHash, randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Miniflare, Response } = require('miniflare')
const root = path.resolve(__dirname, '..'), dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const files = fs.readdirSync(dist, { recursive: true }).filter(f => f.endsWith('.js'))
const clock = {
  type: 'ESModule', path: path.join(dist, 'local-receipts.js'),
  contents: `import worker from './index.js'
    let now = 0
    Date.now = () => now
    export default { async fetch(req, env, ctx) {
      now = Number(req.headers.get('x-test-clock'))
      if (!req.headers.has('x-test-cron')) return worker.fetch(req, env, ctx)
      await worker.scheduled({ cron: '* * * * *', scheduledTime: now }, env, ctx)
      return new Response('ok')
    } }`,
}
let outbound = 0, db, serial = 0
const mf = new Miniflare({
  cf: false, compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
  modulesRoot: dist, modules: [clock, ...files.map(file => ({ type: 'ESModule', path: path.join(dist, file) }))],
  d1Databases: ['DB'], r2Buckets: ['BUCKET'], d1Persist: false, r2Persist: false,
  bindings: { TRUST_SITES_AUTH: '1', ADMIN_EMAIL: 'operator@example.test', MAIL_KEY: 'b'.repeat(64), PAYMENT_KEY: 'c'.repeat(64) },
  outboundService: () => { outbound++; return new Response('disabled', { status: 503 }) },
})
const hour = 3_600_000, start = Date.parse('2026-12-28T14:00:00+09:00')
let now = start
const q = (sql, ...args) => db.prepare(sql).bind(...args)
const one = (sql, ...args) => q(sql, ...args).first()
const read = id => one('SELECT * FROM ' + (id.startsWith('P') ? 'parts' : 'requests') + ' WHERE id=?', id)
const news = async id => (await q('SELECT kind,donor FROM match_events WHERE ref=? ORDER BY at,rowid', id).all()).results
const audit = id => one('SELECT * FROM disputes WHERE ref=? ORDER BY rowid DESC LIMIT 1', id)
const key = prefix => prefix + (++serial).toString(16).toUpperCase().padStart(11, '0')
function actor() {
  const token = randomBytes(20).toString('hex')
  return { token, id: 'guest:' + createHash('sha256').update('ride:v1:' + token).digest('base64') }
}
async function claim({ amount = 1000, received = 0, direct = false, at = now, student = actor().id, donor = actor().id } = {}) {
  const id = key('C')
  await q(`INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev,received,donor,email)
    VALUES(?,?,?,?,0,?,?,?,?,1,?,?,'mock')`, id, student, id, amount, amount, direct ? 'sent' : 'ready', at - 60000, at, received, direct ? donor : null).run()
  return id
}
async function share(parent, { amount = 1000, at = now, changed = at, state = 'sent', donor = actor().id,
  deadline = at + 60_000, reported = at } = {}) {
  const id = key('P')
  await q(`INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev,reportedAt,transferExpiresAt)
    VALUES(?,?,?,?,?,?,?,1,?,?)`, id, parent, donor, amount, state, at - 60000, changed, reported, deadline).run()
  return id
}
async function cron() {
  const res = await mf.dispatchFetch('http://receipts.test/', { headers: { 'x-test-clock': String(now), 'x-test-cron': '1' } })
  assert.equal(res.status, 200, await res.text())
}
async function dashboard(who, legacy = false) {
  const headers = { 'x-ride': '1', 'x-test-clock': String(now), 'x-ride-receipt': who.token }
  if (!legacy) headers['x-ride-receipt-notices'] = '1'
  const response = await mf.dispatchFetch('http://receipts.test/api', { headers })
  assert.equal(response.status, 200)
  return response.json()
}
async function post(who, action, args) {
  const res = await mf.dispatchFetch('http://receipts.test/api', {
    method: 'POST', headers: { 'x-ride': '1', 'content-type': 'application/json', 'x-test-clock': String(now),
      'x-ride-receipt': who.token },
    body: JSON.stringify({ action, ...args }),
  })
  return { status: res.status, ...await res.json() }
}
async function run() {
  db = await mf.getD1Database('DB')
  for (const f of fs.readdirSync(path.join(root, 'drizzle')).filter(f => f.endsWith('.sql')).sort())
    await db.batch(fs.readFileSync(path.join(root, 'drizzle', f), 'utf8').split('--> statement-breakpoint').map(s => s.trim()).filter(Boolean).map(s => db.prepare(s)))

  const student = actor(), donor = actor(), parent = await claim({ student: student.id })
  const ref = await share(parent, { donor: donor.id, changed: start + hour })
  now = start + 2 * hour - 1
  await cron()
  assert.deepEqual(await news(ref), [])
  now++
  await Promise.all([cron(), cron()])
  assert.deepEqual(await news(ref), [{ kind: 'receiptNudge', donor: null }])
  const waiting = await dashboard(student)
  assert.equal(waiting.mine[0].parts[0].receiptDueAt, start + 48 * hour)
  assert.deepEqual(waiting.inbox.map(n => n.kind), ['receiptNudge'])
  assert.deepEqual((await dashboard(student,true)).inbox.map(n => n.kind), ['sent'])
  assert.equal((await dashboard(donor)).inbox.length, 0)
  now = start + 24 * hour
  await Promise.all([cron(), cron()])
  assert.deepEqual(await news(ref), [{ kind: 'receiptNudge', donor: null }, { kind: 'receiptFinal', donor: null }])
  assert.equal((await read(ref)).rev, 1)
  assert.deepEqual((await dashboard(student)).inbox.map(n => n.kind), ['receiptFinal'])
  now = start + 48 * hour - 1
  await cron()
  assert.equal((await read(ref)).state, 'sent')
  now++
  await Promise.all([cron(), cron()])
  await cron()
  assert.deepEqual(await news(ref), [
    { kind: 'receiptNudge', donor: null }, { kind: 'receiptFinal', donor: null }, { kind: 'receiptClosed', donor: donor.id },
  ])
  assert.equal((await read(ref)).state, 'unconfirmed')
  assert.equal((await read(ref)).rev, 2)
  const autoView = await dashboard(student)
  assert.equal(autoView.mine[0].parts[0].autoClosed,true)
  assert.deepEqual(autoView.inbox.map(n => n.kind), ['receiptClosed'])
  assert.deepEqual((await dashboard(donor,true)).inbox.map(n => n.kind), ['unconfirmed'])
  assert.equal((await dashboard(donor)).giving[0].autoClosed,true)
  assert.equal((await read(parent)).state, 'unconfirmed')
  assert.equal((await read(parent)).received, 0)
  assert.equal((await read(parent)).email, null)
  const closed = await audit(ref)
  assert.equal(closed.role, 'auto')
  assert.equal(closed.state, 'unconfirmed')
  assert.equal(closed.parent, parent)
  assert.equal(closed.closed, now)
  assert.equal(closed.studentAnswer, '')
  assert.equal(closed.donorAnswer, '')
  assert.equal((await one('SELECT count(*) n FROM disputes WHERE ref=?', ref)).n, 1)
  await assert.rejects(share(parent, { amount: 1 }), /allocation exceeds claim/)
  console.log('✓ Concurrent runs at 2h, 24h, 48h, zero confirmed income, no reallocation')

  // Backfill skips earlier stages. One old flat payment, a split with prior
  // receipts, and another with an unassigned remainder are all independent.
  const directStudent = actor()
  const direct = await claim({ direct: true, at: start, student: directStudent.id })
  const mixed = await claim({ amount: 2300, received: 300 })
  const paid = await share(mixed, { amount: 300, state: 'done', at: start })
  const split1 = await share(mixed, { at: start })
  const split2 = await share(mixed, { at: start, reported: null, deadline: null })
  const partial = await claim({ amount: 2000 })
  const pending = await share(partial, { at: start })
  const mid = await share(await claim(), { at: now - 30 * hour })
  await cron()
  for (const id of [direct, split1, split2, pending]) {
    assert.equal((await read(id)).state, 'unconfirmed')
    assert.deepEqual((await news(id)).map(e => e.kind), ['receiptClosed'])
    assert.equal((await audit(id)).role, 'auto')
  }
  assert.equal((await audit(direct)).parent, direct)
  assert.equal((await read(direct)).received, 0)
  assert.equal((await read(direct)).email, null)
  assert.equal((await post(directStudent, 'receive', { id: direct, rev: (await read(direct)).rev })).status, 200)
  assert.equal((await read(direct)).state, 'done')
  assert.equal((await read(mixed)).state, 'unconfirmed')
  assert.equal((await read(mixed)).received, 300)
  assert.deepEqual(await news(paid), [])
  assert.equal((await read(partial)).state, 'ready')
  assert.equal((await read(partial)).email, 'mock')
  assert.equal((await read(partial)).received, 0)
  assert.deepEqual(await news(mid), [{ kind: 'receiptFinal', donor: null }])
  console.log('✓ Existing transfers, legacy dates, split balances and no catch-up bursts')

  const denied = []
  const skipped = async (extra, opts) => {
    const p = await claim(opts)
    const id = await share(p, { at: start, ...extra })
    denied.push(id)
    return [p, id]
  }
  await skipped({ deadline: start })
  await skipped({ state: 'hold' })
  await skipped({ state: 'overdue' })
  await skipped({ state: 'authorized', reported: null, deadline: null })
  await skipped({}, { student: 'archived:test' })
  const [timed, timedId] = await skipped()
  const [late] = await skipped()
  for (const [p, id, prior] of [[timed, timedId, false], [late, key('P'), true]]) {
    await q(`INSERT INTO transfer_timeouts(id,parent,student,donor,amount,openedAt,deadline,expiredAt,lateAt,releasedAt)
      VALUES(?,?,'test','test',1000,1,2,3,?,?)`, id, p, prior ? start : 0, prior ? start - 1 : 0).run()
  }
  const [problem, problemId] = await skipped()
  await q(`INSERT INTO disputes(id,ref,parent,amount,student,donor,role,category,detail,opened)
    VALUES(?,?,?,1000,'test','test','student','missing','test',?)`, key('D'), problemId, problem, start).run()
  await cron()
  for (const id of denied) {
    assert.deepEqual(await news(id), [])
    assert.equal((await read(id)).rev, 1)
  }
  console.log('✓ Late transfers, timeout records, disputes, missing reports and archived students excluded')

  const receiptOwner = actor(), lateParent = await claim({ amount: 1300, received: 300, student: receiptOwner.id })
  await share(lateParent, { state: 'done', amount: 300, at: start })
  const lateId = await share(lateParent, { at: start })
  await cron()
  assert.equal((await read(lateParent)).received, 300)
  await q('INSERT INTO reconciliation_log(id,version,checked,amount,at) VALUES(?,1,1,300,?)', lateParent, now).run()
  const receive = { id: lateId, rev: (await read(lateId)).rev }
  assert.equal((await post(actor(), 'receive', receive)).status, 403)
  assert.equal((await post(receiptOwner, 'receive', receive)).status, 200)
  assert.notEqual((await post(receiptOwner, 'receive', receive)).status, 200)
  assert.equal((await read(lateId)).state, 'done')
  assert.equal((await read(lateParent)).state, 'done')
  assert.equal((await read(lateParent)).received, 1300)
  assert.equal((await one('SELECT checked FROM reconciliation_log WHERE id=? ORDER BY version DESC LIMIT 1', lateParent)).checked, 0)

  const report = { id: ref, rev: (await read(ref)).rev, category: 'missing', note: '입금 내역 없음', confirm: true }
  assert.equal((await post(actor(), 'report', report)).status, 403)
  assert.equal((await post(student, 'report', report)).status, 200)
  assert.equal((await read(ref)).state, 'hold')
  assert.equal((await read(parent)).received, 0)
  assert.equal((await audit(ref)).closed, 0)
  assert.equal((await audit(ref)).category, 'missing')
  assert.equal((await dashboard(student)).mine[0].parts[0].autoClosed, undefined)
  await cron()
  assert.equal((await read(ref)).state, 'hold')

  const manual = actor()
  const manualId = await share(await claim({ student: manual.id }), { at: start })
  await cron()
  // A manual decision following a dispute supersedes the old automatic one.
  await q(`INSERT INTO disputes(id,ref,parent,amount,student,donor,role,category,detail,opened,state,closed)
    SELECT ?,ref,parent,amount,student,donor,'operator','other','재검토',?,'unconfirmed',? FROM disputes WHERE ref=?`,
    key('D'), now, now, manualId).run()
  const manuallyClosed = { id: manualId, rev: (await read(manualId)).rev }
  assert.notEqual((await post(manual, 'receive', manuallyClosed)).status, 200)
  assert.notEqual((await post(manual, 'report', { ...report, ...manuallyClosed })).status, 200)
  assert.equal((await read(manualId)).state, 'unconfirmed')
  console.log('✓ Owner-only late receipt, reconciliation invalidation, dispute reopening and manual decision protection')

  // A simultaneous click can win before the cron or encounter a stale rev.
  // Retrying a stale view must permit the intended action exactly once.
  for (const action of ['report', 'receive']) {
    const owner = actor(), claimId = await claim({ student: owner.id })
    const id = await share(claimId, { at: start })
    const args = { ...(action === 'report' ? report : {}), id, rev: 1 }
    const [result] = await Promise.all([post(owner, action, args), cron()])
    if (result.status === 409) {
      assert.equal((await read(id)).state, 'unconfirmed')
      assert.equal((await post(owner, action, { ...args, rev: (await read(id)).rev })).status, 200)
    } else assert.equal(result.status, 200)
    await cron()
    const received = action === 'receive'
    assert.equal((await read(id)).state, received ? 'done' : 'hold')
    assert.equal((await read(claimId)).received, received ? 1000 : 0)
    assert.equal((await news(id)).filter(e => e.kind === (received ? 'received' : 'reported')).length, 1)
    assert.equal((await one('SELECT COUNT(*) n FROM disputes WHERE ref=? AND closed=0', id)).n, received ? 0 : 1)
  }
  assert.equal(outbound, 0)
  console.log('✓ Receipt confirmation and problem report races converge without lost or duplicate payments')
}
run().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => mf.dispose())

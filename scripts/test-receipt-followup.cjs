// Run after build. The simulated clock and fake money exist only inside this
// disposable local Worker. The test never calls a real mail or payment service.
const assert = require('node:assert/strict')
const { createHash, randomBytes, randomUUID } = require('node:crypto')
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
const identityHeaders = who => who.token ? { 'x-ride-receipt': who.token } : who
async function dashboard(who, legacy = false) {
  const headers = { 'x-ride': '1', 'x-test-clock': String(now), ...identityHeaders(who) }
  if (!legacy) headers['x-ride-receipt-notices'] = '1'
  const response = await mf.dispatchFetch('http://receipts.test/api', { headers })
  assert.equal(response.status, 200)
  return response.json()
}
async function post(who, action, args) {
  const res = await mf.dispatchFetch('http://receipts.test/api', {
    method: 'POST', headers: { 'x-ride': '1', 'content-type': 'application/json', 'x-test-clock': String(now),
      ...identityHeaders(who) },
    body: JSON.stringify({ action, ...args }),
  })
  return { status: res.status, ...await res.json() }
}
async function restoreSentCases() {
  const signedIn = { 'oai-authenticated-user-id': 'operator', 'oai-authenticated-user-email': 'operator@example.test' }
  const admin = { ...signedIn, 'x-ride-console': '1' }
  assert.equal((await post(admin, 'save', { name: '모의 총회', date: '2090-03-13', place: '모의 장소', contact: '모의 문의처',
    cap: 100000, accepting: 1, funding: 1, stage: 'settle', rev: 0 })).status, 200)
  const home = async () => (await dashboard({ 'x-ride-summary': 'public' })).fundingImpact
  const view = async (who, id) => (await dashboard(who)).disputes.find(d => d.id === id)
  const restore = (args, who = admin) => post(who, 'restoreSentDispute', args)
  const transfer = async ({ category = 'other', studentReport = false, answer = '', evidence = true, split = false,
    note = '학생 수령 확인 지연', student = actor() } = {}) => {
    const donor = actor(), at = now - hour
    const received = split ? 300 : 0
    const parent = await claim({ student: student.id, at: at - 60000, received, amount: 1000 + received })
    if (split) await share(parent, { amount: received, state: 'done', at })
    const ref = await share(parent, { at, donor: donor.id, deadline: at + 9 * 60000 })
    await q('UPDATE parts SET accountOpenedAt=? WHERE id=?', at - 60000, ref).run()
    for (const [kind, when] of [['opened', at - 60000], ['sent', at]]) {
      if (!evidence && kind === 'sent') continue
      await q('INSERT INTO match_events(id,ref,kind,amount,at,student,donor) VALUES(?,?,?,1000,?,?,?)',
        randomBytes(16).toString('hex'), ref, kind, when, student.id, donor.id).run()
    }
    assert.equal((await post(studentReport ? student.headers || student : donor, 'report',
      { id: ref, rev: 1, category, note, confirm: true })).status, 200)
    const { id, version } = await audit(ref)
    assert.equal((await post(admin, 'startDispute', { id, version })).status, 200)
    if (answer) assert.equal((await post(donor, 'answerDispute', { id, version: version + 1, answer, confirm: true })).status, 200)
    const args = { id, version: (await audit(ref)).version, confirm: true, delayOnly: true }
    return { student, donor, ref, parent, at, args }
  }

  const { student, donor, ref, parent, at, args } = await transfer({ answer: 'issue' })
  const original = await audit(ref), held = await read(ref)
  assert.ok((await view(admin, args.id)).canRestoreSent)
  for (const who of [student, donor]) assert(!Object.hasOwn(await view(who, args.id), 'canRestoreSent'))
  for (const who of [student, donor, signedIn]) assert.equal((await restore(args, who)).status, 403)
  for (const flag of ['confirm', 'delayOnly']) assert.equal((await restore({ ...args, [flag]: false })).status, 400)
  assert.equal((await restore({ ...args, version: args.version - 1 })).status, 409)
  assert.deepEqual(await read(ref), held)
  assert.deepEqual(await audit(ref), original)
  const before = await home()
  const race = await Promise.all([restore(args), restore(args)])
  assert.deepEqual(race.map(r => r.status).sort(), [200, 409])
  const after = await home(), history = await audit(ref), sent = await read(ref)
  assert.equal((after.reported || 0) - (before.reported || 0), 1000)
  for (const field of ['confirmed', 'reserved', 'approved', 'needed', 'autoClosed']) assert.equal(after[field], before[field])
  assert.equal(history.state, 'restored')
  assert.equal(history.closed, now)
  assert.ok(history.resolution)
  for (const field of ['studentAnswer', 'donorAnswer', 'studentAt', 'donorAt', 'role', 'detail', 'opened', 'reviewed'])
    assert.equal(history[field], original[field])
  assert.equal(sent.state, 'sent')
  assert.equal(sent.reportedAt, at)
  assert.equal(sent.donor, donor.id)
  assert.equal(sent.payment, null)
  assert.equal((await read(parent)).received, 0)
  assert.equal((await news(ref)).filter(e => e.kind === 'resolved').length, 1)
  assert.equal((await news(ref)).filter(e => e.kind === 'sent').length, 1)
  await assert.rejects(share(parent, { amount: 1 }), /allocation exceeds claim/)
  assert.equal((await post(student, 'receive', { id: ref, rev: sent.rev })).status, 200)
  assert.equal((await read(parent)).received, 1000)
  assert.equal((await home()).confirmed, before.confirmed + 1000)
  console.log('✓ Delay-only review restores the original reported amount once, pending actual student confirmation')

  const blocked = async item => {
    assert.ok(!(await view(admin, item.args.id)).canRestoreSent)
    assert.equal((await restore(item.args)).status, 409)
    assert.equal((await read(item.ref)).state, 'hold')
    assert.equal((await audit(item.ref)).closed, 0)
    assert.ok(!(await news(item.ref)).some(e => e.kind === 'resolved'))
  }
  for (const options of [{ studentReport: true }, { category: 'amount' }, { evidence: false }, { answer: 'none' }])
    await blocked(await transfer(options))
  const denied = await transfer()
  assert.equal((await post(denied.student, 'answerDispute', { ...denied.args, answer: 'none' })).status, 200)
  assert.equal((await restore(denied.args)).status, 409)
  denied.args.version++
  await blocked(denied)
  const late = await transfer()
  await q(`INSERT INTO transfer_timeouts(id,parent,student,donor,amount,openedAt,deadline,expiredAt,lateAt,releasedAt)
    VALUES(?,?,?,?,1000,1,2,3,?,?)`, key('P'), late.parent, late.student.id, actor().id, now, now - 1).run()
  await blocked(late)
  console.log('✓ Student disputes, disputed amounts, missing send evidence, unpaid, stale and late transfers stay on hold')

  const senderChange = async options => {
    const item = await transfer({ category: 'duplicate', answer: 'paid', note: '입금자명을 고생했습니다로 바꿔 송금했습니다', ...options })
    delete item.args.delayOnly
    item.args.senderNameOnly = true
    return item
  }
  const recipient = await member()
  const name = await senderChange({ split: true, student: recipient })
  const snapshot = await audit(name.ref)
  await q(`INSERT INTO match_events(id,ref,kind,amount,at,student)
    VALUES(lower(hex(randomblob(16))),?,'studentDepositInquiry',0,?,?)`, name.args.id, now, recipient.id).run()
  const inquiry = async () => (await dashboard({ ...recipient.headers, 'x-ride-inquiry': '1' })).receiptInquiry
  assert.equal((await inquiry()).kind, 'studentDeposit')
  assert.equal((await view(admin, name.args.id)).canRestoreSent, true)
  for (const who of [recipient.headers, name.donor])
    assert(!Object.hasOwn(await view(who, name.args.id), 'canRestoreSent'))
  for (const who of [recipient.headers, name.donor, signedIn])
    assert.equal((await restore(name.args, who)).status, 403)
  const { id, version } = name.args
  assert.equal((await restore({ id, version, confirm: true, delayOnly: true })).status, 400)
  assert.equal((await restore({ ...name.args, confirm: false })).status, 400)
  assert.equal((await restore({ ...name.args, version: version - 1 })).status, 409)
  assert.deepEqual(await audit(name.ref), snapshot)
  const prior = await home()
  const restored = await Promise.all([restore(name.args), restore(name.args)])
  assert.deepEqual(restored.map(r => r.status).sort(), [200, 409])
  const result = await audit(name.ref), current = await home()
  assert.equal(result.state, 'restored')
  assert.equal(result.closed, now)
  assert.equal(await inquiry(), undefined)
  assert.equal((await one("SELECT studentRead FROM match_events WHERE ref=? AND kind='studentDepositInquiry'", id)).studentRead, 0)
  for (const field of ['category', 'detail', 'studentAnswer', 'studentAt', 'donorAnswer', 'donorAt'])
    assert.equal(result[field], snapshot[field])
  assert.equal((await read(name.ref)).state, 'sent')
  assert.equal((await read(name.ref)).reportedAt, name.at)
  assert.equal((await read(name.parent)).received, 300)
  assert.equal(current.reported - (prior.reported || 0), 1000)
  for (const field of ['confirmed', 'reserved', 'needed']) assert.equal(current[field], prior[field])
  for (const kind of ['resolved', 'sent']) assert.equal((await news(name.ref)).filter(e => e.kind === kind).length, 1)
  const variant = await senderChange({ note: '보내는 사람을 다르게 입금해 처리가 안 돼요' })
  assert.equal((await view(admin, variant.args.id)).canRestoreSent, true)
  assert.equal((await restore(variant.args)).status, 200)
  for (const options of [{ answer: '' }, { answer: 'issue' }, { evidence: false }, { studentReport: true },
    { note: '두 번 송금했습니다' }, { note: '입금자명을 바꿨는데 두 번 입금됐습니다' }])
    await blocked(await senderChange(options))
  const twice = await senderChange()
  await q(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor)
    SELECT lower(hex(randomblob(16))),ref,kind,amount,at+1,student,donor FROM match_events WHERE kind='sent' AND ref=?`, twice.ref).run()
  await blocked(twice)
  const conflict = await senderChange()
  assert.equal((await post(conflict.student, 'answerDispute', { ...conflict.args, answer: 'none' })).status, 200)
  assert.equal((await restore(conflict.args)).status, 409)
  conflict.args.version++
  await blocked(conflict)
  console.log('✓ Sender-name correction requires its own confirmation, one reported transfer and no student response')

  const retry = await transfer({ answer: 'paid', split: true })
  assert.equal((await restore(retry.args)).status, 200)
  assert.equal((await read(retry.parent)).received, 300)
  assert.equal((await post(retry.student, 'report', { id: retry.ref, rev: (await read(retry.ref)).rev,
    category: 'missing', note: '입금되지 않았어요', confirm: true })).status, 200)
  assert.equal((await read(retry.ref)).state, 'hold')
  assert.equal((await audit(retry.ref)).category, 'missing')
  const silent = await transfer()
  assert.equal((await restore(silent.args)).status, 200)
  now = silent.at + 48 * hour - 1
  await cron()
  assert.equal((await read(silent.ref)).state, 'sent')
  now++
  await cron()
  assert.equal((await read(silent.ref)).state, 'unconfirmed')
  assert.equal((await audit(silent.ref)).role, 'auto')
  assert.equal((await read(silent.parent)).received, 0)
  assert.equal((await read(retry.ref)).state, 'hold')
  console.log('✓ New reports remain possible and automatic closing uses the original send timestamp')
}
async function member() {
  const id = 'student:' + randomUUID(), token = randomBytes(32).toString('hex')
  const digest = createHash('sha256').update('student-session:' + token).digest('base64')
  await db.batch([
    q('INSERT INTO student_mail(student,address,code,account) VALUES(?,?,?,?)', id, id, key('C'), id),
    q('INSERT INTO student_sessions(digest,student,expires) VALUES(?,?,?)', digest, id, now + hour),
    q("INSERT INTO enrollments(id,student,numberKey,state,note,hint,updated) VALUES(?,?,?,'approved','','suwings',?)",
      key('E'), id, id, now),
  ])
  return { id, headers: { 'x-ride-session': token } }
}
async function unopenedDisputeCases() {
  const signedIn = { 'oai-authenticated-user-id': 'operator', 'oai-authenticated-user-email': 'operator@example.test' }
  const admin = { ...signedIn, 'x-ride-console': '1' }
  const release = (args, who = admin) => post(who, 'releaseUnopenedDispute', args)
  async function fixture() {
    const student = await member(), donor = actor(), at = now - hour / 2
    const parent = await claim({ student: student.id, amount: 1500, received: 500, at: at - hour })
    const siblings = []
    for (const amount of [200, 300]) siblings.push(await share(parent, { amount, state: 'done', at: at - hour }))
    const ref = await share(parent, { state: 'authorized', donor: donor.id, at, deadline: null, reported: null })
    const event = (kind, when) => q(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor)
      VALUES(lower(hex(randomblob(16))),?,?,1000,?,?,?)`, ref, kind, when, student.id, donor.id)
    await db.batch([q("UPDATE parts SET accountOpenedAt=0, payment='mock' WHERE id=?", ref),
      event('matched', at - 60000), event('accepted', at)])
    assert.equal((await post(student.headers, 'report', { id: ref, rev: 1, category: 'missing',
      note: '입금 내역이 없습니다', confirm: true })).status, 200)
    const { id } = await audit(ref)
    const view = async who => (await dashboard(who)).disputes.find(c => c.id === id)
    assert.equal((await post(student.headers, 'answerDispute', { id, version: 1, answer: 'none', confirm: true })).status, 200)
    assert.ok(!(await view(admin)).canReleaseUnopenedDispute)
    assert.equal((await post(admin, 'startDispute', { id, version: 2 })).status, 200)
    return { parent, ref, siblings, student, donor, view, event, args: { id, version: 3, confirm: true, unopenedOnly: true } }
  }
  const { parent, ref, siblings, student, donor, view, event, args } = await fixture()
  const original = await audit(ref), paid = await Promise.all(siblings.map(read))
  assert.equal((await view(admin)).canReleaseUnopenedDispute, true)
  for (const who of [student.headers, donor])
    assert(!Object.hasOwn(await view(who), 'canReleaseUnopenedDispute'))
  for (const who of [student.headers, donor, signedIn]) assert.equal((await release(args, who)).status, 403)
  for (const flag of ['confirm', 'unopenedOnly']) assert.equal((await release({ ...args, [flag]: false })).status, 400)
  assert.equal((await release({ ...args, version: 2 })).status, 409)
  const blocked = async () => {
    assert.ok(!(await view(admin)).canReleaseUnopenedDispute)
    assert.equal((await release(args)).status, 409)
    assert.deepEqual(await audit(ref), original)
    assert.equal((await read(ref)).state, 'hold')
    assert(!(await news(ref)).some(e => e.kind === 'resolved'))
  }
  // Each conflicting piece of evidence arrives after the operator's first read.
  for (const opened of [null, now - 1]) {
    await q('UPDATE parts SET accountOpenedAt=? WHERE id=?', opened, ref).run()
    await blocked()
  }
  await q('UPDATE parts SET accountOpenedAt=0 WHERE id=?', ref).run()
  await q("UPDATE match_events SET at=at+1 WHERE ref=? AND kind='accepted'", ref).run()
  await blocked()
  await q("UPDATE match_events SET at=at-1 WHERE ref=? AND kind='accepted'", ref).run()
  for (const kind of ['opened', 'sent']) {
    await event(kind, now - 1).run()
    await blocked()
    await q('DELETE FROM match_events WHERE ref=? AND kind=?', ref, kind).run()
  }
  await q(`INSERT INTO transfer_timeouts(id,parent,student,donor,amount,openedAt,deadline,expiredAt)
    VALUES(?,?,?,?,1000,1,2,3)`, ref, parent, student.id, donor.id).run()
  await blocked()
  await q('DELETE FROM transfer_timeouts WHERE id=?', ref).run()
  const race = await Promise.all([release(args), release(args)])
  assert.deepEqual(race.map(r => r.status).sort(), [200, 409])
  assert.equal(await read(ref), null)
  const history = await audit(ref)
  assert.equal(history.state, 'released')
  assert.equal(history.closed, now)
  assert.ok(history.resolution)
  for (const field of ['studentAnswer', 'studentAt', 'donorAnswer', 'donorAt', 'detail', 'reviewed'])
    assert.equal(history[field], original[field])
  assert.deepEqual(await Promise.all(siblings.map(read)), paid)
  assert.equal((await read(parent)).state, 'ready')
  assert.equal((await read(parent)).received, 500)
  assert.equal((await read(parent)).payout, null)
  assert.equal((await news(ref)).filter(e => e.kind === 'resolved' && e.donor === donor.id).length, 1)
  await cron()
  await cron()
  assert.equal((await news(parent)).filter(e => e.kind === 'rematchPayoutInvite').length, 1)
  const { mine, inbox } = await dashboard(student.headers)
  assert.equal(mine[0].remaining, 1000)
  assert.equal(mine[0].needsRematchPayout, true)
  assert(inbox.some(n => n.ref === parent && n.rematch && n.amount === 1000))
  assert(!(await dashboard(donor)).inbox.some(n => n.rematch))

  const fresh = await fixture()
  assert.equal((await post(fresh.donor, 'answerDispute', { ...fresh.args, answer: 'paid' })).status, 200)
  assert.equal((await release(fresh.args)).status, 409)
  assert.equal((await release({ ...fresh.args, version: 4 })).status, 409)
  assert.equal((await read(fresh.ref)).state, 'hold')
  assert.equal((await audit(fresh.ref)).donorAnswer, 'paid')
  console.log('✓ Only the unopened disputed amount returns once, preserving siblings and prompting the student for fresh consent')
}
async function pendingLimitWaiver() {
  const donor = await member(), other = await member(), student = await member()
  // An earlier eligible balance belongs to a student who still owes this donor a response.
  const prior = await claim({ student: student.id, amount: 2000 })
  const first = await share(prior, { donor: donor.id })
  const second = await share(await claim(), { donor: donor.id })
  await claim({ direct: true, donor: donor.id })
  for (let i = 0; i < 3; i++) await share(await claim(), { donor: other.id })
  const available = await claim({ student: (await member()).id })
  const ticket = key('D')
  await q(`INSERT INTO disputes(id,ref,parent,amount,student,donor,role,category,detail,opened,state,closed)
    VALUES(?,?,?,1000,?,?,'donor','other','학생 확인 지연',?,'restored',?)`,
    ticket, first, prior, student.id, donor.id, now - 1000, now).run()
  const offer = { matchVersion: 0, max: 1000, consent: true, sender: '후원자' }
  const match = (who, args = offer) => post(who.headers, 'match', args)
  // Simulate an older Worker without the API's matching checks.
  const blockedInsert = async (who, parent) => {
    const result = await q(`INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev)
      VALUES(?,?,?,1000,'offered',?,?,1)`, key('P'), parent, who.id, now, now).run()
    assert.equal(result.meta.changes, 0)
  }
  assert.equal((await match(donor)).status, 409)
  await q('UPDATE disputes SET pendingLimitWaivedAt=closed-1 WHERE id=?', ticket).run()
  assert.equal((await match(donor)).status, 409)
  await blockedInsert(donor, available)
  await q('UPDATE disputes SET pendingLimitWaivedAt=closed WHERE id=?', ticket).run()
  assert.equal((await dashboard(donor.headers)).pendingReceiptExempt, true)
  for (const who of [student.headers, other.headers, { 'x-ride-summary': 'public' }])
    assert.equal((await dashboard(who)).pendingReceiptExempt, undefined)
  assert.equal((await match(other, { ...offer, pendingReceiptExempt: true })).status, 409)
  assert.equal((await match(donor, { ...offer, matchVersion: undefined })).status, 409)
  await blockedInsert(other, available)
  await blockedInsert(donor, prior)
  await q("UPDATE parts SET state='hold' WHERE id=?", second).run()
  assert.equal((await match(donor)).status, 409)
  await blockedInsert(donor, available)
  await q("UPDATE parts SET state='sent' WHERE id=?", second).run()
  const fourth = await match(donor)
  assert.equal(fourth.status, 200, fourth.error)
  assert.equal((await read(fourth.id)).parent, available)
  const current = await dashboard(donor.headers)
  assert.equal(current.giving.filter(p => p.state === 'sent').length, 3)
  assert.equal(current.giving.filter(p => p.state === 'offered').length, 1)
  await claim({ student: (await member()).id })
  assert.equal((await match(donor, { ...offer, matchVersion: current.matchVersion })).status, 409)
  assert.equal((await post(donor.headers, 'release', { id: fourth.id, rev: (await read(fourth.id)).rev })).status, 200)
  await q('UPDATE disputes SET pendingLimitWaivedAt=NULL WHERE id=?', ticket).run()
  const revoked = await dashboard(donor.headers)
  assert.equal(revoked.pendingReceiptExempt, undefined)
  assert.equal((await match(donor, { ...offer, matchVersion: revoked.matchVersion })).status, 409)
  await blockedInsert(donor, available)
  console.log('✓ Only the designated member may pass the pending limit, preserving active, hold and same-student guards')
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
  console.log('✓ Receipt confirmation and problem report races converge without lost or duplicate payments')
  await restoreSentCases()
  await pendingLimitWaiver()
  await unopenedDisputeCases()
  assert.equal(outbound, 0)
}
run().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => mf.dispose())

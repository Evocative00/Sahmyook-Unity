// Run after npm run build. Synthetic accounts and disposable D1/R2, no external calls.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomBytes } = require('node:crypto')
const { Miniflare, Response } = require('miniflare')
const payout = require('./payout-fixture.cjs')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const files = fs.readdirSync(dist, { recursive: true }).filter(f => f !== 'index.js' && f.endsWith('.js'))
const hex = (size = 32) => randomBytes(size).toString('hex')
const email = 'operator@example.test'
const actors = {
  owner: { 'x-ride-console': '1', 'oai-authenticated-user-id': 'operator', 'oai-authenticated-user-email': email },
  donor: { 'x-ride-receipt': hex(20) },
  next: { 'x-ride-receipt': hex(20) },
  visitor: {},
}
let external = 0
const mf = new Miniflare({
  cf: false, compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
  modulesRoot: dist, modules: ['index.js', ...files].map(f => ({ type: 'ESModule', path: path.join(dist, f) })),
  d1Databases: ['DB'], r2Buckets: ['BUCKET'], d1Persist: false, r2Persist: false,
  bindings: { TRUST_SITES_AUTH: '1', ADMIN_EMAIL: email, MAIL_KEY: hex(), PAYMENT_KEY: hex() },
  outboundService: () => { external++; return new Response('offline', { status: 503 }) },
})

async function api(actor, action, fields = {}, expected = 200) {
  assert(actors[actor])
  const response = await mf.dispatchFetch('http://safety.test/api', {
    headers: { ...actors[actor], 'content-type': 'application/json', 'x-ride': '1' },
    ...(action ? { method: 'POST', body: JSON.stringify({ ...fields, action }) } : {}),
  })
  const body = await response.json()
  assert([expected].flat().includes(response.status), [actor, action || 'GET', response.status, body.error].join(' '))
  return body
}
const ref = ({ id, rev }) => ({ id, rev })
const row = async id => (await api('owner')).queue.find(r => r.id === id)
const approve = (r, fraudReview, status) =>
  api('owner', 'approve', { ...ref(r), riskConfirmed: true, fraudReview }, status)
const reject = r => api('owner', 'reject', { ...ref(r), note: '중복 영수증 확인' })
const review = r => ({ token: r.reviewToken, reason: '서로 다른 승인 내역 대조 완료', independent: true })
const jpeg = n => 'data:image/jpeg;base64,' + Buffer.from([255, 216, n, 67, 255, 217]).toString('base64')
async function inspect(actor, id, status) {
  const response = await mf.dispatchFetch('http://safety.test/api?proof=' + encodeURIComponent(id) + '&n=0',
    { headers: actors[actor] })
  assert.equal(response.status, status)
  assert.match(response.headers.get('cache-control'), /no-store/)
  assert.equal(response.headers.get('content-type').includes('image/'), status === 200)
  await response.arrayBuffer()
}

async function run() {
  const db = await mf.getD1Database('DB'), bucket = await mf.getR2Bucket('BUCKET')
  const proofs = async () => (await bucket.list({ prefix: 'proof/' })).objects.length
  const storedScan = id => db.prepare('SELECT scan FROM requests WHERE id=?').bind(id).first('scan')
  const folder = path.join(root, 'drizzle')
  for (const file of fs.readdirSync(folder).filter(f => f.endsWith('.sql')).sort()) {
    const ddl = fs.readFileSync(path.join(folder, file), 'utf8').split('--> statement-breakpoint')
    for (const query of ddl) if (query.trim()) await db.prepare(query.trim()).run()
  }
  const date = '2090-03-13'
  await api('owner', 'save', { name: '모의 총회', date, place: '모의 강당', contact: '모의 문의처',
    cap: 50000, requireCode: 1, accepting: 1, funding: 1, stage: 'event', rev: (await api('owner')).config.rev })
  const configRev = (await api('owner')).config.rev
  await db.prepare('INSERT INTO mail_service(id,secret,enabled,rev) VALUES(1,?,1,1)')
    .bind(['firebase-v1:demo-school:AI', 'za', 'f'.repeat(35)].join('')).run()
  for (const actor of ['first', 'second', 'third', 'original', 'repeat', 'late', 'ordinary',
    'typed', 'manualFirst', 'manualSecond', 'manualLate']) {
    const student = 'student:' + actor, token = hex()
    actors[actor] = { 'x-ride-session': token }
    const digest = createHash('sha256').update('student-session:' + token).digest('base64')
    await db.batch([
      db.prepare('INSERT INTO student_mail(student,address,code,account) VALUES(?,?,?,?)')
        .bind(student, actor, 'mail:' + actor, actor),
      db.prepare('INSERT INTO student_sessions(digest,student,expires) VALUES(?,?,?)')
        .bind(digest, student, Date.now() + 3600000),
      db.prepare("INSERT INTO enrollments(id,student,numberKey,state,image,note,hint,updated) VALUES(?,?,?,'approved',NULL,'','suwings-auto',?)")
        .bind(hex(16), student, 'number:' + actor, Date.now()),
    ])
  }
  const offer = { consent: true, split: true, max: 5000, sender: '모의후원', configRev }
  const other = { kind: 'other' }
  const bill = (n, inbound = 8000, outbound = 0) => ({
    configRev, consent: true, payout, inbound, outbound, photos: [jpeg(n)], receipts: [other],
    receiptAmounts: [{ inbound, outbound }],
  })
  const race = n => ({ ...bill(n), receiptRefs: ['AB120987'] })
  const bad = { ...bill(1), photos: [jpeg(1), jpeg(2)], receipts: [other, other] }
  for (const receiptAmounts of [
    [{ inbound: 8000, outbound: 0 }],
    [{ inbound: 6000, outbound: 0 }, { inbound: 0, outbound: 2000 }],
    [{ inbound: 5000, outbound: 0 }, { inbound: 2000, outbound: 0 }],
    [{ inbound: -1, outbound: 0 }, { inbound: 8001, outbound: 0 }],
  ]) await api('first', 'apply', { ...bad, receiptAmounts }, 400)
  await api('first', 'apply', { ...bill(1), receiptRefs: ['!?'] }, 400)
  const split = { ...bad, receiptAmounts: [{ inbound: 5000, outbound: 0 }, { inbound: 3000, outbound: 0 }] }
  await api('first', 'apply', { ...split, receiptRefs: ['AB120987', 'AB120987'] }, 400)
  assert.equal(await proofs(), 0)

  // Different applicants, different photographs, one approval number. Only the winner owns an R2 object.
  const results = await Promise.all(['first', 'second'].map(actor =>
    api(actor, 'apply', race(actor === 'first' ? 1 : 2), [200, 409])))
  assert.equal(results.filter(r => r.id).length, 1)
  assert.equal((await api('owner')).queue.length, 1)
  assert.equal(await proofs(), 1)
  const winner = await row(results.find(r => r.id).id)
  assert.deepEqual(winner.hasReceiptRef, [true])
  assert(!JSON.stringify(winner).includes('AB120987'))
  assert(!(await storedScan(winner.id)).includes('AB120987'))
  await reject(winner)
  const retry = await api('third', 'apply', race(3))
  await api('third', 'cancel', ref(await row(retry.id)))
  const original = await api('original', 'apply', race(4))
  await approve(await row(original.id))
  await api('repeat', 'apply', race(5), 409)
  await api('repeat', 'apply', { ...split, receiptRefs: ['AB120988', 'AB120987'] }, 409)
  await api('repeat', 'apply', bill(4), 409)
  assert.equal((await row(original.id)).state, 'ready')
  assert.equal(await proofs(), 0)

  // A restriction must prevent further spending without losing an existing transfer or student login.
  const pending = await api('original', 'apply', bill(6, 0, 4500))
  const match = async actor => {
    const { id } = await api(actor, 'match', offer)
    return (await row(original.id)).parts.find(p => p.id === id)
  }
  const part = await match('donor')
  await api('original', 'accept', { ...ref(part), consent: true, ...payout })
  const restrict = { ...ref(await row(original.id)), note: '중복 결제 증빙 확인 완료' }
  await api('original', 'restrictStudent', restrict, 403)
  await api('owner', 'restrictStudent', restrict)
  await api('owner', 'restrictStudent', { ...restrict, ...ref(await row(pending.id)) }, 409)
  const limited = await api('original')
  assert.equal(limited.restriction.note, restrict.note)
  assert.equal(limited.enrollment.state, 'approved')
  assert.equal(limited.restrictions, undefined)
  assert.equal((await row(pending.id)).restricted, true)
  await approve(await row(pending.id), undefined, [403, 409])
  await api('next', 'match', offer, 409)
  await api('donor', 'send', { id: part.id, rev: part.rev + 1 })
  await api('original', 'receive', { id: part.id, rev: part.rev + 2 })
  assert.equal((await row(original.id)).received, 5000)
  await api('original', 'cancel', ref(await row(pending.id)))
  await api('original', 'apply', bill(7, 0, 4500), [403, 409])
  const appeal = { rev: limited.restriction.rev, note: '원본 결제 내역 재검토를 요청합니다' }
  const restriction = (await api('owner')).restrictions[0]
  const lift = { ...ref(restriction), note: '개별 결제 내역 대조 후 해제' }
  await api('repeat', 'liftRestriction', lift, 403)
  await api('original', 'appealRestriction', appeal)
  const appealed = (await api('owner')).restrictions[0]
  assert.equal(appealed.appeal, appeal.note)
  await api('original', 'appealRestriction', { ...appeal, rev: appealed.rev }, 409)
  assert.equal((await api('original')).restriction.appeal, appeal.note)
  for (const actor of ['repeat', 'visitor', 'donor']) {
    const view = await api(actor)
    assert(!view.restriction && !view.restrictions)
    assert(!JSON.stringify(view).includes(appeal.note))
  }
  await api('owner', 'liftRestriction', lift, 409)
  await api('owner', 'liftRestriction', { ...lift, ...ref(appealed) })
  assert(!(await api('original')).restriction)
  const resumed = await api('original', 'apply', bill(7, 0, 4500))
  await api('original', 'cancel', ref(await row(resumed.id)))
  const rest = await match('next')
  assert.equal(rest.amount, 3000)
  await api('original', 'accept', { ...ref(rest), consent: true, ...payout })
  await api('next', 'send', { id: rest.id, rev: rest.rev + 1 })
  await api('original', 'receive', { id: rest.id, rev: rest.rev + 2 })
  assert.equal((await row(original.id)).state, 'done')
  await api('repeat', 'apply', race(8), 409)

  // The same fare does not identify a transaction. Only compare evidence that carries a stronger signal.
  const independent = await api('ordinary', 'apply', split)
  const valid = await row(independent.id)
  assert(!valid.safetyHold)
  await approve(valid)
  await api('ordinary', 'cancel', ref(await row(valid.id)))
  const legacy = await api('ordinary', 'apply', { ...bad, receiptAmounts: undefined })
  const uncertain = await row(legacy.id)
  assert(uncertain.safetyHold && uncertain.receiptAmounts.some(item => item.unverified))
  await approve(uncertain, undefined, 409)
  await reject(uncertain)
  const mismatch = await api('ordinary', 'apply', { ...bill(9),
    receiptAmounts: [{ inbound: 8000, outbound: 0, detected: 6000 }] })
  const marked = await row(mismatch.id)
  assert(marked.safetyHold && marked.safetyReasons.length)
  await approve(marked, undefined, 409)
  await approve(marked, review(marked))
  assert.equal(JSON.parse(await storedScan(marked.id))[0].decision.note, review(marked).reason)
  assert(!JSON.stringify(await api('ordinary')).includes(review(marked).reason))
  await api('ordinary', 'cancel', ref(await row(marked.id)))

  const near = (n, hash) => ({ ...bill(n), scan: [{ hash, flags: [] }] })
  const nearA = await api('first', 'apply', near(10, '11f9fbcd20da9110'))
  const nearB = await api('second', 'apply', near(11, '11f9fbcd20da9111'))
  const pair = await row(nearA.id)
  assert(pair.safetyHold && pair.duplicates.some(d => d.id === nearB.id))
  await approve(pair, undefined, 409)
  await reject(await row(nearB.id))
  assert(!(await row(nearA.id)).safetyHold)
  await api('first', 'cancel', ref(await row(nearA.id)))

  // Same ride metadata survives unrelated image hashes. Only the operator sees the other candidate.
  const trip = { date, start: '18:05', end: '18:31', amount: 12300, confirmed: true,
    origin: { state: 'campus', label: '삼육대학교 에덴관' }, destination: { state: 'outside' } }
  const taxi = (n, hash) => ({ ...bill(n, 0, trip.amount), scan: [{ hash, flags: [] }],
    receipts: [{ kind: 'kakao', direction: 'outbound', trip }] })
  const one = await api('first', 'apply', taxi(20, '1e7f64bc28da9103'))
  assert(!(await row(one.id)).safetyHold)
  const two = await api('second', 'apply', taxi(21, '9306fc754b21d8ea'))
  const hold = await row(one.id)
  assert(hold.safetyHold && hold.reviewToken && hold.duplicates.some(d => d.id === two.id && d.reason))
  assert((await row(two.id)).duplicates.some(d => d.id === one.id))
  await inspect('owner', one.id, 200)
  await inspect('owner', two.id, 200)
  for (const actor of ['visitor', 'donor', 'first']) await inspect(actor, two.id, 403)
  const mine = (await api('first')).mine.find(r => r.id === one.id)
  assert(mine.safetyHold)
  for (const field of ['duplicates', 'reviewToken', 'receipts', 'safetyReasons']) assert.equal(mine[field], undefined)
  assert(!JSON.stringify(mine).includes(two.id))
  assert(!/에덴관|18:05|18:31|"trip"|"origin"|"destination"/.test(await storedScan(one.id)))
  await approve(hold, undefined, 409)
  await approve(hold, { ...review(hold), independent: false }, 409)
  await api('donor', 'match', offer, 409)
  const three = await api('third', 'apply', taxi(22, 'cc5533aaf1c6957e'))
  const changed = await row(one.id)
  assert(changed.reviewToken !== hold.reviewToken)
  await approve(changed, review(hold), 409)
  await reject(await row(three.id))
  const candidates = await Promise.all([row(one.id), row(two.id)])
  await Promise.all(candidates.map(r => approve(r, review(r), [200, 409])))
  const after = await Promise.all([row(one.id), row(two.id)])
  assert.deepEqual(after.map(r => r.state).sort(), ['pending', 'ready'])
  const approved = after.find(r => r.state === 'ready')
  await inspect('owner', approved.id, 404)
  const remaining = after.find(r => r.state === 'pending')
  assert(remaining.safetyHold)
  assert.equal(remaining.reviewToken, undefined)
  await approve(remaining, review(remaining), 409)
  await reject(remaining)
  const late = await api('late', 'apply', taxi(23, '7b13c41fb9da913a'))
  const lateHold = await row(late.id)
  assert(lateHold.safetyHold)
  assert.equal(lateHold.reviewToken, undefined)
  await approve(lateHold, review(lateHold), 409)
  assert.equal((await row(approved.id)).state, 'ready')
  await reject(lateHold)

  // Two genuine rides can share a fare and minute. Independent references allow explicit operator review.
  const sameTime = (n, hash, reference) => ({ ...taxi(n, hash), receiptRefs: [reference],
    receipts: [{ kind: 'kakao', direction: 'outbound', trip: { ...trip, start: '19:05', end: '19:31' } }] })
  const separate = await api('third', 'apply', sameTime(24, 'ab9788bd7685a940', 'RT589703'))
  await approve(await row(separate.id))
  const similar = await api('late', 'apply', sameTime(25, '032a125a196088f2', 'RT589704'))
  const distinct = await row(similar.id)
  assert(distinct.safetyHold && distinct.reviewToken)
  await approve(distinct, undefined, 409)
  await approve(distinct, review(distinct))
  assert.equal((await row(similar.id)).state, 'ready')

  // A reference transcribed from the photo during review is subject to the same atomic lock.
  const manualClaim = async (actor, n, hash, receiptRefs) => {
    const { id } = await api(actor, 'apply', { ...near(n, hash), receiptRefs })
    const claim = await row(id)
    assert(!claim.safetyHold)
    return claim
  }
  const checked = (claim, number, status) => api('owner', 'approve',
    { ...ref(claim), riskConfirmed: true, reviewedRefs: [number] }, status)
  const typed = await manualClaim('typed', 30, '320db9866c3fa215', ['OL268135'])
  await checked(typed, 'OL268136', 409)
  assert.equal((await row(typed.id)).state, 'pending')
  await checked(typed, 'OL268135', 200)
  assert.equal((await row(typed.id)).state, 'ready')
  const first = await manualClaim('manualFirst', 31, 'c4b824cf1e548d19')
  const second = await manualClaim('manualSecond', 32, 'd4872c379a7faa00')
  const decisions = await Promise.all([first, second].map(claim => checked(claim, 'RA739401', [200, 409])))
  assert.equal(decisions.filter(result => result.ok).length, 1)
  const manual = await Promise.all([row(first.id), row(second.id)])
  assert.deepEqual(manual.map(r => r.state).sort(), ['pending', 'ready'])
  assert.equal(await proofs(), 1)
  const accepted = manual.find(r => r.state === 'ready')
  assert(!(await storedScan(accepted.id)).includes('RA739401'))
  await reject(manual.find(r => r.state === 'pending'))
  await api('manualLate', 'apply', { ...bill(33), receiptRefs: ['RA739401'] }, 409)
  assert.equal(await proofs(), 0)
  assert.equal(external, 0)
  console.log('Receipt safety passed: concurrent claims and approvals, amount checks, holds, restrictions, appeals, existing transfers and privacy.')
}
run().catch(error => {
  console.error(error.stack)
  process.exitCode = 1
}).finally(() => mf.dispose())

// Run after npm run build. This exercises only a disposable local Worker, D1 and R2.
// The small synthetic receipt payloads do not model camera, OCR, internet or hosting latency.
const { Miniflare, Response } = require('miniflare')
const assert = require('node:assert/strict')
const payout = require('./payout-fixture.cjs')
const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomBytes } = require('node:crypto')
const { performance } = require('node:perf_hooks')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist/server')
const { compatibility_date, compatibility_flags } = require(path.join(dist, 'wrangler.json'))
const entry = fs.readdirSync(dist, { recursive: true }).filter(f => f.endsWith('.js') && f !== 'index.js')
const owner = 'operator'
let external = 0
const mf = new Miniflare({
  compatibilityDate: compatibility_date, compatibilityFlags: compatibility_flags,
  modulesRoot: dist,
  modules: ['index.js', ...entry].map(file => ({ type: 'ESModule', path: path.join(dist, file) })),
  d1Databases: ['DB'], r2Buckets: ['BUCKET'], d1Persist: false, r2Persist: false,
  bindings: {
    TRUST_SITES_AUTH: '1', ADMIN_EMAIL: 'operator@example.test',
    MAIL_KEY: randomBytes(32).toString('hex'), PAYMENT_KEY: randomBytes(32).toString('hex'),
  },
  outboundService: () => {
    external++
    return new Response('External traffic disabled in rehearsal', { status: 503 })
  },
})

const keys = new Map()
const sessions = new Map()
function headersFor(actor) {
  if (actor === owner) return {
    'x-ride-console': '1',
    'oai-authenticated-user-id': actor,
    'oai-authenticated-user-email': 'operator@example.test',
  }
  if (!actor) return {}
  if (sessions.has(actor)) return { 'x-ride-session': sessions.get(actor) }
  if (!keys.has(actor)) keys.set(actor, randomBytes(20).toString('hex'))
  return { 'x-ride-receipt': keys.get(actor) }
}

let requests = 0
async function request(actor, action, fields, expected = [200]) {
  requests++
  const res = await mf.dispatchFetch('http://rehearsal.test/api', {
    headers: { ...headersFor(actor), 'content-type': 'application/json', 'x-ride': '1' },
    ...(action ? { method: 'POST', body: JSON.stringify({ ...fields, action }) } : {}),
  })
  const body = await res.json()
  assert(expected.includes(res.status), [actor, action || 'GET', res.status, body.error].join(' '))
  return { status: res.status, body }
}
const get = async actor => (await request(actor)).body
const post = async (actor, action, fields, status = 200) =>
  (await request(actor, action, fields, [status])).body
const sum = rows => rows.reduce((total, row) => total + row.amount, 0)
const indices = n => Array.from({ length: n }, (_, i) => i)
const ref = row => ({ id: row.id, rev: row.rev })

// Measure each dispatched operation, excluding time waiting for a pool slot.
// All operations settle before reporting errors, so no requests escape into the next phase.
async function phase(label, items, limit, run) {
  const results = [], times = [], errors = []
  let index = 0
  async function worker() {
    while (index < items.length) {
      const i = index++
      const start = performance.now()
      try { results[i] = await run(items[i]) }
      catch (error) { errors.push(error) }
      finally { times.push(performance.now() - start) }
    }
  }
  const start = performance.now()
  await Promise.all(indices(Math.min(limit, items.length)).map(worker))
  times.sort((a, b) => a - b)
  const percentile = p => Math.round(times[Math.ceil(times.length * p) - 1])
  const conflicts = results.filter(r => r?.status === 409).length
  console.log(`${label}: n=${times.length} 동시성≤${limit} 정상=${times.length - errors.length - conflicts} 예상409=${conflicts} 실패=${errors.length} p50=${percentile(.5)}ms p95=${percentile(.95)}ms 경과=${Math.round(performance.now() - start)}ms`)
  if (errors.length) throw errors[0]
  return results
}

async function drill() {
  const db = await mf.getD1Database('DB'), bucket = await mf.getR2Bucket('BUCKET')
  const migrations = path.join(root, 'drizzle')
  for (const name of fs.readdirSync(migrations).filter(f => f.endsWith('.sql')).sort()) {
    const ddl = fs.readFileSync(path.join(migrations, name), 'utf8')
    for (const query of ddl.split('--> statement-breakpoint')) {
      if (query.trim()) await db.prepare(query.trim()).run()
    }
  }
  const initial = await get(owner)
  assert.equal(initial.admin, true)
  assert.equal(initial.queue.length, 0)
  const config = {
    name: '연습 행사', date: '2090-03-13', place: '모의 강당', contact: '모의 문의처',
    cap: 8000, requireCode: 1, accepting: 1, funding: 1, stage: 'event', rev: initial.config.rev,
  }
  await post(owner, 'save', config)
  const { rev } = (await get()).config
  const scale = process.argv.includes('--large') ? 10 : 1
  const students = indices(50 * scale).map(i => ({ actor: 'student' + i, amount: i < 10 * scale ? 8000 : 4000, i }))
  // Rehearse the day of the event with pre-verified students. test-accounts covers sign-in and OCR.
  await db.prepare('INSERT INTO mail_service(id,secret,enabled,rev) VALUES(1,?,1,1)')
    .bind(['firebase-v1:demo-school:AI', 'za', 'f'.repeat(35)].join('')).run()
  const applicants = [...students, { actor: 'late' }]
  for (let offset = 0; offset < applicants.length; offset += 20) {
    await db.batch(applicants.slice(offset, offset + 20).flatMap(({ actor }) => {
      const student = 'student:' + actor, token = randomBytes(32).toString('hex')
      sessions.set(actor, token)
      const digest = createHash('sha256').update('student-session:' + token).digest('base64')
      return [
        db.prepare('INSERT INTO student_mail(student,address,code,account) VALUES(?,?,?,?)')
          .bind(student, actor, 'mail:' + actor, actor),
        db.prepare('INSERT INTO student_sessions(digest,student,expires) VALUES(?,?,?)')
          .bind(digest, student, Date.now() + 3600000),
        db.prepare("INSERT INTO enrollments(id,student,numberKey,state,image,note,hint,updated) VALUES(?,?,?,'approved',NULL,'','suwings-auto',?)")
          .bind(randomBytes(16).toString('hex'), student, 'number:' + actor, Date.now()),
      ]
    }))
  }
  const donors = indices(72 * scale).map(i => 'donor' + i)
  const total = sum(students)
  const receipt = i => {
    const bytes = Buffer.alloc(64 * 1024, i)
    bytes.writeUInt16BE(0xffd8)
    bytes.writeUInt32BE(i, 2) // Keep every payload unique when the fill byte wraps at 256.
    bytes.writeUInt16BE(0xffd9, bytes.length - 2)
    return 'data:image/jpeg;base64,' + bytes.toString('base64')
  }
  const bill = i => ({
    configRev: rev, consent: true, payout, inbound: 2000, outbound: i < 10 * scale ? 8500 : 2000,
    photos: [receipt(i)], receipts: [{ kind: 'other' }],
  })
  console.log(`격리된 로컬 모의 행사 · ${students.length}명 신청, ${donors.length}명 후원 시도 · 증빙 64 KiB/건`)
  const attempts = students.flatMap(s => s.i % 10 === 0 ? [s, s] : [s])
  const intake = await phase('학생 접수', attempts, 10, s => request(s.actor, 'apply', bill(s.i), [200, 409]))
  assert.equal(intake.filter(r => r.status === 409).length, 5 * scale)
  const byClaim = new Map()
  intake.forEach((r, i) => { if (r.status === 200) byClaim.set(r.body.id, attempts[i]) })
  assert.equal(byClaim.size, students.length)
  assert.equal(new Set(byClaim.values()).size, students.length)
  const countProofs = async () => (await bucket.list({ prefix: 'proof/' })).objects.length
  assert.equal(await countProofs(), students.length)
  await post('late', 'apply', bill(0), 409)
  await post(owner, 'issue', { count: 1 }, 403)
  const code = randomBytes(6).toString('hex').toUpperCase()
  await db.prepare('INSERT INTO tickets(code,issued) VALUES(?,?)').bind(code, Date.now()).run()
  const guestBill = { ...bill(0), photos: [receipt(students.length)] }
  await post('guest', 'apply', guestBill, 403)
  await post('guest', 'apply', { ...guestBill, code }, 403)
  assert.equal(await countProofs(), students.length)

  const pending = (await get(owner)).queue
  assert.equal(pending.length, students.length)
  for (const row of pending) {
    assert.equal(row.state, 'pending')
    assert.deepEqual(row.receipts, [{ kind: 'other' }])
    assert.equal(row.amount, byClaim.get(row.id).amount)
    assert(row.amount <= config.cap)
  }
  await phase('운영자 승인', pending, 5, row =>
    post(owner, 'approve', { ...ref(row), riskConfirmed: true }))
  assert.equal(await countProofs(), 0)
  const ready = await get()
  assert.equal(ready.stats.waiting, students.length)
  assert.equal(sum(ready.fundingBoard.waiting), total)
  assert.deepEqual(ready.fundingImpact, {
    approved: total, confirmed: 0, reserved: 0, needed: total, instantAmount: total, confirmAmount: 0, applicants: students.length, supported: 0, waiting: students.length,
  })

  // Per 50 students, 40 x 4,000 + 10 x (5,000 + 3,000) leaves exactly 60 shares.
  const offer = { consent: true, split: true, max: 5000, sender: '모의후원', configRev: rev }
  const matches = await phase('후원 경쟁', donors, 12,
    actor => request(actor, 'match', offer, [200, 409]))
  const winners = new Map()
  matches.forEach((r, i) => {
    if (r.status === 409) return
    assert(r.body.amount > 0 && r.body.amount <= offer.max)
    winners.set(r.body.id, donors[i])
  })
  assert.equal(matches.filter(r => r.status === 409).length, 12 * scale)
  assert.equal(winners.size, 60 * scale)
  const progress = { waiting: 0, progress: students.length, done: 0, total: 0 }
  const active = await get(owner)
  assert.deepEqual(active.stats, progress)
  assert.equal(sum(active.fundingBoard.progress), total)
  assert.deepEqual(active.fundingImpact, { ...ready.fundingImpact, needed: 0, instantAmount: 0, reserved: total, waiting: 0 })
  const parts = active.queue.flatMap(row => {
    assert.equal(row.remaining, 0)
    assert.equal(sum(row.parts), row.amount)
    assert.deepEqual(row.parts.map(p => p.amount).sort((a, b) => a - b),
      row.amount === 8000 ? [3000, 5000] : [4000])
    return row.parts.map(p => ({
      id: p.id, rev: p.rev, amount: p.amount, student: byClaim.get(row.id).actor, donor: winners.get(p.id),
    }))
  })
  assert.equal(parts.length, winners.size)
  assert.equal(new Set(parts.map(p => p.donor)).size, winners.size)
  assert(parts.every(p => p.donor && p.student))

  const dashboard = [...students.map(s => s.actor), ...donors, ...Array(50 * scale).fill(''), ...Array(4).fill(owner)]
  await phase('대시보드 새로고침', dashboard, scale === 1 ? 16 : 32, async actor => {
    const view = await get(actor)
    assert.deepEqual(view.stats, progress)
    assert.deepEqual(view.fundingImpact, active.fundingImpact)
    assert.equal(view.admin, actor === owner)
    assert.equal(view.queue.length, actor === owner ? students.length : 0)
    if (actor !== owner) assert.equal(view.reconciliationLog, undefined)
    const claim = students.find(s => s.actor === actor)
    const gift = parts.find(p => p.donor === actor)
    assert.equal(view.mine.length, claim ? 1 : 0)
    assert.equal(view.giving.length, gift ? 1 : 0)
    if (claim) assert.equal(byClaim.get(view.mine[0].id), claim)
    if (gift) assert.equal(view.giving[0].id, gift.id)
    if (!actor) assert.deepEqual(view.inbox, [])
  })

  // Closing stops new participation. Outstanding matched donations must still settle.
  await post(owner, 'save', { ...config, rev, accepting: 0, funding: 0, stage: 'closed' })
  const closed = (await get()).config
  assert.equal(closed.accepting + closed.funding, 0)
  const denial = await post('late', 'apply', {
    ...bill(0), photos: [receipt(students.length + 1)], configRev: closed.rev,
  }, 409)
  assert.match(denial.error, /신청이 닫혔/)
  const deniedOffer = await post('later', 'match', { ...offer, configRev: closed.rev }, 400)
  assert.match(deniedOffer.error, /후원 연결이 닫혀/)
  assert.equal((await get(owner)).queue.length, students.length)
  assert.equal(await countProofs(), 0)

  await phase('학생 동의', parts, 10, p => post(p.student, 'accept', {
    ...ref(p), consent: true, bank: '모의', holder: '모의', account: '0'.repeat(10),
  }))
  await phase('모의 송금 표시', parts, 10, p => post(p.donor, 'send', { id: p.id, rev: p.rev + 1 }))
  const closedProgress = await get()
  assert.equal(closedProgress.fundingImpact, undefined)
  assert.deepEqual(closedProgress.fundingTotals, { confirmed: 0, reported: total, autoClosed: 0 })
  await phase('학생 수령 확인', parts, 10, p => post(p.student, 'receive', { id: p.id, rev: p.rev + 2 }))
  const settled = await get(owner)
  const done = { waiting: 0, progress: 0, done: students.length, total }
  assert.deepEqual(settled.stats, done)
  assert.deepEqual(settled.fundingImpact, { ...active.fundingImpact, confirmed: total, reserved: 0, supported: students.length })
  assert.equal(settled.queue.length, students.length)
  for (const row of settled.queue) {
    assert.equal(row.state, 'done')
    assert.equal(row.received, byClaim.get(row.id).amount)
    assert.equal(sum(row.parts), row.received)
    assert(row.parts.every(p => p.state === 'done'))
  }
  await phase('운영자 정산 대조', settled.queue, 5, row => post(owner, 'reconcile', {
    ...ref(row), amount: row.received, version: 0, checked: true,
  }))
  const final = await get(owner)
  assert.equal(final.reconciliationLog.length, students.length)
  const audit = new Map(final.reconciliationLog.map(r => [r.id, r]))
  assert.equal(audit.size, students.length)
  for (const row of final.queue) {
    const entry = audit.get(row.id)
    assert.equal(entry.checked, true)
    assert.equal(entry.amount, row.received)
    assert.deepEqual(row.reconciliation, { version: 1, checked: true, at: entry.at })
  }
  assert.equal(sum(final.reconciliationLog), total)
  const summary = await get()
  assert.deepEqual(summary.stats, done)
  assert.equal(summary.fundingImpact, undefined)
  assert.equal(sum(summary.fundingBoard.done), total)
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM parts WHERE payment IS NOT NULL').first('n'), 0)
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM requests WHERE payout IS NOT NULL OR payoutUntil IS NOT NULL').first('n'), 0)
  assert.equal(external, 0)
  console.log(`통과 · API ${requests}회 · 중복 재접수 ${5 * scale}건, 증빙 중복 1건, 미인증 신청 2건, 잔액 초과 경쟁 ${12 * scale}건, 마감 후 2건 차단`)
  console.log(`한도 적용 ${10 * scale}건 · ${parts.length}건 연결 · ${students.length}건 수령·대조 · 공개·정산 합계 ${total}원 일치 · 외부 요청 0건`)
}

drill().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => mf.dispose())

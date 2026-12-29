// Run after build. Only this disposable Worker sees the event clock and test accounts.
const assert = require('node:assert/strict')
const payout = require('./payout-fixture.cjs')
const { createHash, randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Miniflare, Response } = require('miniflare')
// Use Miniflare's image dependency for synthetic, metadata-free test captures.
const sharp = require('node:module').createRequire(require.resolve('miniflare'))('sharp')
const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const files = fs.readdirSync(dist, { recursive: true }).filter(f => f.endsWith('.js'))
const hex = (n = 32) => randomBytes(n).toString('hex')
const digest = s => createHash('sha256').update(s).digest('base64')
const day = '2026-12-28'
const afternoon = Date.parse(day + 'T15:12:00+09:00')
// D1 uses SQLite's wall clock at insertion. Keep the fixture ahead of both clocks.
const lateStart = Math.max(Date.now(), afternoon + 86400000)
const lateUntil = lateStart + 86400000
let now = afternoon, external = 0
const clock = {
  type: 'ESModule', path: path.join(dist, 'local-ktx-clock.js'),
  contents: `import worker from './index.js'
    import { withEnv } from 'cloudflare:workers'
    let clock
    Date.now = () => clock
    export default { fetch(req, env, ctx) {
      clock = Number(req.headers.get('x-local-clock'))
      if (req.headers.has('x-local-d1')) {
        const local = { ...env, FREE_PROOFS: '1' }
        delete local.BUCKET
        return withEnv(local, () => worker.fetch(req, local, ctx))
      }
      return worker.fetch(req, env, ctx)
    } }`,
}
const mf = new Miniflare({
  cf: false, compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
  modulesRoot: dist, modules: [clock, ...files.map(file => ({ type: 'ESModule', path: path.join(dist, file) }))],
  d1Databases: ['DB'], r2Buckets: ['BUCKET'], d1Persist: false, r2Persist: false,
  bindings: { TRUST_SITES_AUTH: '1', ADMIN_EMAIL: 'operator@example.test', MAIL_KEY: hex(), PAYMENT_KEY: hex(),
    LATE_PARKING_GRANT: JSON.stringify({ student: 'student:lateDriver', event: day, startsAt: lateStart }) },
  outboundService: () => { external++; return new Response('External traffic disabled', { status: 503 }) },
})
const key = hex(20)
const actors = {
  owner: { 'x-ride-console': '1', 'oai-authenticated-user-id': 'operator', 'oai-authenticated-user-email': 'operator@example.test' },
  donor: { 'x-ride-receipt': key },
}
const dataUrl = bytes => 'data:image/jpeg;base64,' + bytes.toString('base64')
const makePhoto = () => sharp(randomBytes(640 * 480 * 3), { raw: { width: 640, height: 480, channels: 3 } })
  .jpeg({ quality: 85, progressive: false }).toBuffer()
const tag = Buffer.from('Exif\0\0private-test-marker')
const tagged = bytes => Buffer.concat([
  bytes.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, tag.length + 2]), tag, bytes.subarray(2),
])

async function checkPhoto(row, original) {
  const stored = await inspect('owner', row)
  assert(!stored.includes(tag))
  // Storage can strip other optional JPEG segments such as JFIF too.
  const pixels = jpeg => sharp(jpeg).raw().toBuffer()
  assert((await pixels(stored)).equals(await pixels(original)))
}

async function api(actor, action, fields = {}, status = 200, headers = {}) {
  const res = await mf.dispatchFetch('http://ktx.test/api', {
    headers: { ...actors[actor], ...headers, 'content-type': 'application/json', 'x-ride': '1', 'x-local-clock': String(now) },
    ...(action ? { method: 'POST', body: JSON.stringify({ ...fields, action }) } : {}),
  })
  const body = await res.json()
  assert.equal(res.status, status, [actor, action || 'GET', res.status, body.error].join(' '))
  return body
}

async function inspect(actor, { id, rev }, status = 200) {
  const res = await mf.dispatchFetch('http://ktx.test/api?mission=' + encodeURIComponent(id) + '&rev=' + rev, {
    headers: { ...actors[actor], 'x-local-clock': String(now) },
  })
  assert.equal(res.status, status, 'mission photo access for ' + actor)
  assert.match(res.headers.get('cache-control'), /no-store/)
  const data = Buffer.from(await res.arrayBuffer())
  if (status === 200) assert.equal(res.headers.get('content-type'), 'image/jpeg')
  else assert(!res.headers.get('content-type').includes('image/'))
  return data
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
  for (const name of ['before', 'after', 'retry', 'general', 'unverified', 'transit', 'coach', 'roundtrip',
    'taxi', 'leader', 'member', 'mixed', 'oldOther', 'differentDay', 'railPair', 'coachPair', 'closingInvite',
    'driver','driverRace','carLeader','carMember','lateDriver','otherDriver']) {
    const student = 'student:' + name, token = hex()
    actors[name] = { 'x-ride-session': token }
    await db.prepare('INSERT INTO student_mail(student,address,code,account) VALUES(?,?,?,?)')
      .bind(student, name, 'mail:' + name, name).run()
    await db.prepare('INSERT INTO student_sessions(digest,student,expires) VALUES(?,?,?)')
      .bind(digest('student-session:' + token), student, ['lateDriver','otherDriver'].includes(name) ? lateUntil + 60000 : afternoon + 86400000).run()
    if (name !== 'unverified') await db.prepare("INSERT INTO enrollments(id,student,numberKey,state,image,note,hint,updated) VALUES(?,?,?,'approved',NULL,'','suwings-auto',?)")
      .bind(hex(12), student, 'number:' + name, now).run()
  }
  let config = (await api('owner')).config
  const policy = 'photo-v1'
  async function save(accepting, ktxMode = policy, date = day) {
    await api('owner', 'save', { name: '모의 총회', date, place: '대강당', contact: '모의 문의처',
      cap: 100000, accepting, funding: 0, stage: 'event', rev: config.rev, ktxMode, ktxReviewed: true })
    config = (await api()).config
    assert.deepEqual([config.accepting, config.funding], [accepting, 0])
  }
  const count = () => db.prepare('SELECT COUNT(*) n FROM ktx_missions').first('n')
  const stored = id => db.prepare('SELECT image FROM ktx_missions WHERE id=?').bind(id).first('image')
  const missionFiles = async () => (await bucket.list({ prefix: 'mission/' })).objects.length
  const issue = async (actor, status = 200, patch = {}) => (await api(actor, 'ktxIssue', {
    configRev: config.rev, consent: true, ...patch,
  }, status)).mission
  const submit = (actor, { id, rev }, photo, hash, status = 200, patch = {}) => api(actor, 'ktxSubmit', {
    id, rev, configRev: config.rev, consent: true, photo: dataUrl(photo), hash, ...patch,
  }, status)
  const queued = async id => (await api('owner')).ktxQueue?.find(m => m.id === id)
  const review = ({ id, rev, similar }, status = 200, patch = {}) =>
    api('owner', 'ktxReview', { id, rev, approved: true, confirmed: true, similar, ...patch }, status)
  const inbound = { kind: 'ktx', direction: 'inbound', station: '서울', date: '2026-12-27', time: '22:15', amount: 35000 }
  const outbound = { ...inbound, direction: 'outbound', station: '용산', date: '2026-12-29', time: '08:20' }
  const apply = (actor, receipt, status = 200) => api(actor, 'apply', {
    configRev: config.rev, consent: true, payout, inbound: receipt.direction === 'outbound' ? 0 : receipt.amount || 1500,
    outbound: receipt.direction === 'outbound' ? receipt.amount : 0, receipts: [receipt],
    photos: ['data:image/jpeg;base64,' + Buffer.from('ffd8' + hex(24) + 'ffd9', 'hex').toString('base64')],
  }, status)
  const row = async id => (await api('owner')).queue.find(r => r.id === id)
  const invite = id => db.prepare(`INSERT INTO match_events(id,ref,kind,amount,at,student)
    SELECT lower(hex(randomblob(16))),id,'photoInvite',amount,?,student FROM requests WHERE id=?`).bind(now, id).run()
  const photoNotices = async actor => (await api(actor, undefined, {}, 200, { 'x-ride-photo-invite': '1' }))
    .inbox.filter(n => n.kind === 'photoInvite').map(n => n.ref)
  const approve = async (id, patch, status = 200) => {
    const fields = { id, rev: 1, riskConfirmed: true, ...patch }
    const claim = await row(id)
    if (claim.safetyHold) {
      // Separate passengers may have paid the same fare on the same departure.
      // Satisfy the review gate even on negative tests so they still check the mission and ticket rules.
      assert(claim.reviewToken)
      if (status === 200) await api('owner', 'approve', fields, 409)
      fields.fraudReview = { token: claim.reviewToken, independent: true, reason: '별도 모의 승차권 결제 내역 대조 완료' }
    }
    return api('owner', 'approve', fields, status)
  }
  const busApply = (actor, receipts, inbound, outbound, status = 200, patch = {}) => api(actor, 'apply', {
    configRev: config.rev, consent: true, payout, expectedUsed: 0, inbound, outbound, receipts,
    photos: receipts.map(() => dataUrl(Buffer.from('ffd8' + hex(24) + 'ffd9', 'hex'))),
    scan: receipts.map(() => ({ hash: hex(8), flags: [] })), ...patch,
  }, status)
  const transit = {
    kind: 'transit', direction: 'inbound', inbound: 1750, outbound: 0, date: '', time: '',
    reading: { date: day, time: '13:05', amount: 1750, vehicle: 'subway', nearby: true, flags: [] },
  }
  const coach = {
    kind: 'coach', direction: 'inbound', inbound: 12300, outbound: 0, date: day, time: '10:20',
    reading: { date: day, time: '10:20', amount: 12300, vehicle: 'coach', nearby: false, flags: [] },
  }
  const checkedBus = { busConfirmed: true, generalConfirmed: true, riskConfirmed: true }
  const other = { kind: 'other' }
  const taxi = { kind: 'kakao', direction: 'inbound', manual: true }
  const homeTaxi = { ...taxi, direction: 'outbound' }
  const scanOf = async id => JSON.parse(await db.prepare('SELECT scan FROM requests WHERE id=?').bind(id).first('scan'))
  const replaceScan = (id, scan) => db.prepare('UPDATE requests SET scan=? WHERE id=?').bind(JSON.stringify(scan), id).run()
  // Reproduce persisted pre-rollout records without changing the validated
  // receipts, hashes, warnings, or any other application fields.
  async function legacy(id) {
    const marks = await scanOf(id)
    assert(marks.every(m => m.checkinEvent === day))
    for (const mark of marks) delete mark.checkinEvent
    await replaceScan(id, marks)
  }
  async function held(actor, id, amount) {
    const admin = await row(id)
    const student = (await api(actor)).mine.find(r => r.id === id)
    for (const claim of [admin, student]) {
      assert.equal(claim.state, 'pending')
      assert.equal(claim.amount, amount)
      assert.equal(claim.remaining, 0)
      assert.equal(claim.ktx.at, null)
      assert.match(claim.ktx.hold, /현장|미션|검토/)
      assert.deepEqual(claim.parts, [])
      assert.doesNotMatch(JSON.stringify(claim), /checkinEvent/)
    }
  }

  // The same ordinary proof is accepted without a photo on another event date.
  await save(1, '', '2026-12-27')
  const offDay = (await apply('differentDay', other)).id
  assert.equal((await row(offDay)).ktx, undefined)
  assert.equal((await scanOf(offDay))[0].checkinEvent, undefined)
  await approve(offDay, {})

  // On the target date a paused photo feature leaves only pure taxi claims open.
  await save(1, '')
  assert.equal(config.ktxMode, '')
  await issue('before', 409)
  await apply('before', inbound, 409)
  await busApply('coach', [coach], 12300, 0, 409)
  await apply('general', other, 409)
  await busApply('transit', [transit], 1750, 0, 409)
  await busApply('mixed', [taxi, transit], 13750, 0, 409)
  await busApply('mixed', [other, homeTaxi], 1750, 12000, 409)
  assert.deepEqual((await api('mixed')).mine, [])
  const forged = { hash: hex(8), flags: [], checkinEvent: day }
  const personal = (await busApply('taxi', [taxi, homeTaxi], 9000, 12000, 200, { scan: [forged, forged] })).id
  const settlement = '000000ABC123'
  await db.batch([
    db.prepare("INSERT INTO trips(id,destination,meeting,departure,state,sign) VALUES('test-trip','도착지','모의 집결지',?,'ended','표식')").bind(now - 3600000),
    db.prepare("INSERT INTO taxi_settlements(id,trip,team,leader,confirmed) VALUES(?,'test-trip',1,'student:leader',1)").bind(settlement),
    db.prepare("INSERT INTO taxi_passengers(student,settlement) VALUES('student:leader',?),('student:member',?)").bind(settlement, settlement),
  ])
  await busApply('member', [homeTaxi], 0, 12000, 403, { settlement })
  await busApply('leader', [other], 0, 12000, 400, { settlement })
  const group = (await busApply('leader', [homeTaxi], 0, 12000, 200, { settlement })).id
  for (const id of [personal, group]) {
    assert.equal((await row(id)).ktx, undefined)
    assert((await scanOf(id)).every(m => m.receipt.kind === 'kakao' && m.checkinEvent === undefined))
    await approve(id, { riskConfirmed: false }, 409)
    await approve(id, {})
    assert.equal((await row(id)).state, 'ready')
  }
  await api('owner', 'save', { ...config, ktxMode: policy, ktxReviewed: false }, 400)
  await api('owner', 'save', { ...config, ktxMode: 'legacy', ktxReviewed: true }, 400)
  await save(1)

  // Pending local transit and ordinary claims from before rollout still
  // require their original checks, with no retrospective photo requirement.
  await busApply('transit', [transit], 1750, 0, 409, { configRev: config.rev - 1 })
  await busApply('transit', [transit], 1750, 0, 409, { expectedUsed: 100 })
  await busApply('transit', [transit], 1700, 0, 400)
  await busApply('transit', [transit], 1850, 0, 400)
  const privateReading = { ...transit.reading, rawText: 'do-not-store-ocr', station: 'do-not-store-stop', account: 'do-not-store-card' }
  const metroId = (await busApply('transit', [{ ...transit, reading: privateReading }], 1750, 0)).id
  await legacy(metroId)
  const metro = await row(metroId)
  assert.equal(metro.state, 'pending')
  assert.equal(metro.ktx, undefined)
  assert.deepEqual(metro.receipts, [{ ...transit, level: 'ok', reasons: [] }])
  assert.equal((await api('transit')).mine[0].receipts, undefined)
  const storedScan = await db.prepare('SELECT scan FROM requests WHERE id=?').bind(metroId).first('scan')
  assert.doesNotMatch(storedScan, /do-not-store|rawText|station|account/)
  assert.deepEqual(JSON.parse(storedScan)[0].receipt.reading, transit.reading)
  for (const key of Object.keys(checkedBus)) {
    await approve(metroId, { ...checkedBus, [key]: false }, 409)
  }
  await approve(metroId, { ...checkedBus, rev: 2 }, 409)
  assert.equal((await row(metroId)).state, 'pending')
  await approve(metroId, checkedBus)
  assert.equal((await row(metroId)).state, 'ready')
  assert.equal((await row(metroId)).riskCheckedAt, now)
  const older = (await apply('oldOther', other)).id
  await legacy(older)
  assert.equal((await row(older)).ktx, undefined)
  assert.match((await approve(older, {}, 409)).error, /기타 증빙/)
  await approve(older, { generalConfirmed: true })
  // One image with two paid legs needs manual handling. An untrusted client
  // cannot make a malformed reading into a clean result or store free text.
  const both = { ...transit, direction: 'both', outbound: 1650, reading: { ...privateReading, flags: ['unknown-raw-text'] } }
  await busApply('roundtrip', [both], 1750, 1600, 400)
  const bothId = (await busApply('roundtrip', [both], 1750, 1650)).id
  const combined = await row(bothId)
  assert.equal(combined.amount, 3400)
  assert.equal(combined.receipts[0].level, 'manual')
  assert.deepEqual(combined.receipts[0].reading.flags, ['unreadable'])
  assert.doesNotMatch(JSON.stringify(combined), /do-not-store|unknown-raw-text/)
  await approve(bothId, {}, 409)
  await held('roundtrip', bothId, 3400)
  await approve(bothId, checkedBus, 409)
  await approve(bothId, { ...checkedBus, ktxAt: now }, 409)
  assert.equal(await count(), 0)
  // Check-in can precede an application. Neither intake nor funding is required.
  await save(0)
  await api('before', 'ktxCheckin', { consent: true, configRev: config.rev, position: {} }, 400)
  await issue('before', 409, { configRev: config.rev - 1 })
  assert.equal((await api()).serverNow, afternoon)
  await apply('before', inbound, 409)
  await issue('donor', 403)
  await issue('unverified', 403)
  await issue('before', 400, { consent: false })
  // Both issue and submission open at 13:00, an hour before the assembly.
  const at = Date.parse(day + 'T13:00:00+09:00')
  now = at - 1000
  for (const action of ['ktxIssue', 'ktxSubmit']) {
    const denied = await api('before', action, { configRev: config.rev, consent: true }, 400)
    assert.match(denied.error, /13:00부터/)
  }
  assert.equal(await count(), 0)
  now = at
  const [mission, concurrent] = await Promise.all([issue('before'), issue('before')])
  assert.deepEqual(mission, concurrent)
  assert.equal(await count(), 1)
  assert.equal(mission.state, 'issued')
  assert.equal(mission.attempts, 1)
  assert.equal(mission.issued, now)
  assert.equal(mission.expires, now + 300000)
  assert(Number.isInteger(mission.gesture) && mission.gesture >= 0 && mission.gesture < 5)
  assert.equal(await queued(mission.id), undefined)
  const [photo, different] = await Promise.all([makePhoto(), makePhoto()])
  const hash = '123456789abcdef0', similarHash = '123456789abcdeef' // five differing bits
  await submit('before', mission, photo, hash, 400, { consent: false })
  await submit('before', mission, photo, hash, 409, { configRev: config.rev - 1 })
  await submit('before', mission, photo, 'invalid', 400)
  await submit('before', mission, Buffer.from('not a jpeg'), hash, 400)
  await submit('before', mission, photo, hash, 409, { rev: mission.rev + 1 })
  await submit('after', mission, photo, hash, 409)
  assert.equal(await missionFiles(), 0)
  await submit('before', mission, tagged(photo), hash)
  await submit('before', mission, different, similarHash, 409)
  await issue('before', 409)
  assert.equal(await missionFiles(), 1)
  const pending = await queued(mission.id)
  assert.equal(pending.gesture, mission.gesture)
  assert.equal(pending.submitted, at)
  assert.equal(pending.similar, 0)
  const self = await api('before')
  assert.equal(self.ktxMission.state, 'pending')
  assert.equal(self.ktxCheckinAt, undefined)
  assert.equal(self.ktxQueue, undefined)
  assert.doesNotMatch(JSON.stringify([pending, self.ktxMission]), /"image"|"digest"|"hash"|"student"|"photo"/)
  assert.equal((await api('after')).ktxMission, undefined)
  assert.equal((await api('after')).ktxQueue, undefined)
  for (const actor of ['before', 'after', 'donor', undefined]) await inspect(actor, pending, 403)
  await inspect('owner', mission, 404)
  await checkPhoto(pending, photo)
  await api('before', 'ktxReview', { id: pending.id, rev: pending.rev, approved: true, confirmed: true, similar: 0 }, 403)
  await review(pending, 409, { confirmed: false })
  assert.equal((await api('before')).ktxCheckinAt, undefined)

  // Preserve the actual submission instant for review, even if approval is delayed.
  now = afternoon + 60000
  await review(pending)
  await review(pending, 409)
  await issue('before', 409)
  assert.equal(await queued(mission.id), undefined)
  assert.equal(await stored(mission.id), null)
  assert.equal(await missionFiles(), 0)
  await inspect('owner', pending, 404)
  assert.equal((await api('before')).ktxCheckinAt, at)
  assert.equal((await api('after')).ktxCheckinAt, undefined)
  assert.deepEqual((await api()).config, config)

  await save(1)
  await apply('before', { ...inbound, station: '광명' }, 400)
  await apply('before', { ...outbound, date: '2026-12-27' }, 400)
  const refunded = (await apply('before', inbound)).id
  await api('owner', 'reject', { id: refunded, rev: 1, note: '환불한 승차권' })
  // A legacy ticket's declared arrival is later than both check-in and review.
  // Only the approved photo and the operator's manual receipt check unlock it.
  const first = (await apply('before', { ...inbound, date: day, time: '17:00' })).id
  await legacy(first)
  assert.deepEqual((await row(first)).ktx, { at, hold: '' })
  await approve(first, {}, 409)
  await approve(first, { ktxAt: now }, 409)
  await approve(first, { ktxAt: at, riskConfirmed: false }, 409)
  await approve(first, { ktxAt: at })
  assert.equal((await row(first)).state, 'ready')
  const back = (await apply('before', outbound)).id
  assert.deepEqual((await row(back)).ktx, { at, hold: '' })
  await approve(back, { ktxAt: at })
  assert.equal((await row(back)).state, 'ready')

  const second = (await apply('after', { ...inbound, station: '청량리', date: day, time: '13:20' })).id
  assert.equal((await row(second)).receipts[0].station, '청량리')
  await legacy(second)
  assert.equal((await row(second)).ktx.at, null)
  assert.match((await approve(second, { ktxAt: now }, 409)).error, /현장|미션/)
  assert.equal((await api('after')).mine[0].ktx.at, null)
  const after = await issue('after')
  // Changing metadata and the submitted perceptual hash cannot bypass duplicate detection.
  await submit('after', after, photo, similarHash, 409)
  assert.equal(await missionFiles(), 0)
  assert.equal((await api('after')).ktxMission.state, 'issued')
  await submit('after', after, different, similarHash)
  const afterAt = now
  const flagged = await queued(after.id)
  assert.equal(flagged.similar, 1)
  await review(flagged, 409, { similar: 0 })
  await approve(second, { ktxAt: now }, 409)
  assert.equal((await api('after')).mine[0].ktx.at, null)
  now += 60000
  await review(flagged)
  assert.equal(await missionFiles(), 0)
  assert.deepEqual((await api('after')).mine[0].ktx, { at: afterAt, hold: '' })
  await approve(second, { ktxAt: afterAt })
  const early = (await apply('after', { ...outbound, station: '청량리', date: day, time: '14:03' })).id
  assert.equal((await row(early)).receipts[0].station, '청량리')
  assert.deepEqual((await row(early)).ktx, { at: afterAt, hold: '' })
  await approve(early, { ktxAt: afterAt })
  assert.equal((await row(early)).state, 'ready')
  const general = (await apply('general', other)).id
  await held('general', general, 1500)
  await approve(general, { generalConfirmed: true }, 409)
  await approve(general, { generalConfirmed: true, ktxAt: afterAt }, 409)
  // A current event claim stays on hold if a later setting pauses new photos.
  await save(1, '')
  await approve(general, { generalConfirmed: true, ktxAt: now }, 409)
  await held('general', general, 1500)
  assert.match((await api('general')).mine.find(r => r.id === general).ktx.hold, /현장 인증이 중지/)
  await save(1)
  assert.equal(await count(), 2)

  // Expiry and rejection permit a new challenge, but a page refresh does not reset the cap.
  const expired = await issue('retry')
  const retake = await makePhoto()
  now = expired.expires
  await submit('retry', expired, retake, hash, 409)
  const fresh = await issue('retry')
  assert.equal(fresh.attempts, 2)
  await submit('retry', expired, retake, hash, 409)
  await save(0, '')
  await submit('retry', fresh, retake, hash, 409)
  await save(0)
  assert.equal(await missionFiles(), 0)
  const d1Chunks = () => db.prepare("SELECT COUNT(*) n FROM proof_chunks WHERE path LIKE 'd1/mission/%'").first('n')
  actors.retry['x-local-d1'] = '1'
  await submit('retry', fresh, retake, 'f0f0f0f0f0f0f0f0')
  const reshoot = await queued(fresh.id)
  assert.equal(reshoot.similar, 0)
  assert.match(await stored(fresh.id), /^d1\/mission\//)
  assert(await d1Chunks() > 0)
  await checkPhoto(reshoot, retake)
  const reject = { id: reshoot.id, rev: reshoot.rev, approved: false }
  await api('owner', 'ktxReview', { ...reject, note: '' }, 400)
  await api('owner', 'ktxReview', { ...reject, note: '가'.repeat(101) }, 400)
  const note = '손동작과 총회 배경을 함께 보여 주세요.'
  await api('owner', 'ktxReview', { ...reject, note })
  assert.equal(await d1Chunks(), 0)
  assert.equal(await stored(fresh.id), null)
  await inspect('owner', reshoot, 404)
  const rejected = await api('retry')
  assert.equal(rejected.ktxMission.state, 'rejected')
  assert.equal(rejected.ktxMission.note, note)
  assert.equal(rejected.ktxCheckinAt, undefined)
  const last = await issue('retry')
  assert.equal(last.attempts, 3)
  assert.deepEqual(await issue('retry'), last)
  now = last.expires
  await issue('retry', 409)
  assert.equal(await count(), 3)

  // A mixed coach + local transfer stays entirely on hold until the single
  // on-site check has been approved. KTX on the return leg reuses that check.
  await save(1)
  await busApply('coach', [coach, transit], 14051, 0, 400)
  await busApply('coach', [{ ...coach, direction: 'both', outbound: 1750 }], 12300, 1750, 400)
  const coachId = (await busApply('coach', [coach, transit], 14050, 0)).id
  const coachRow = await row(coachId)
  assert.equal(coachRow.state, 'pending')
  assert.equal(coachRow.amount, 14050)
  assert.deepEqual(coachRow.receipts.map(r => [r.kind, r.inbound, r.level]), [['coach', 12300, 'ok'], ['transit', 1750, 'ok']])
  assert.equal(coachRow.ktx.coach, true)
  assert.equal(coachRow.ktx.at, null)
  assert.match((await approve(coachId, { ...checkedBus, ktxAt: now }, 409)).error, /현장|미션/)
  const shared = await issue('coach')
  // A private reminder is separate from the organizer's event notice.
  assert.deepEqual(await photoNotices('coach'), [])
  await invite(coachId)
  assert.deepEqual(await photoNotices('coach'), [coachId])
  const legacyView = await api('coach')
  assert.match(legacyView.config.urgent, /현장 인증/)
  assert.match(legacyView.config.urgent, /현장 인증 사진을 제출해 주세요/)
  assert.doesNotMatch(legacyView.config.urgent, /03:00/)
  assert(!legacyView.inbox.some(n => n.kind === 'photoInvite'))
  for (const actor of ['roundtrip', 'owner', 'donor', undefined]) {
    assert.deepEqual(await photoNotices(actor), [])
    assert.equal((await api(actor)).config.urgent, config.urgent)
  }
  await db.prepare("UPDATE settings SET urgent='모의 행사 공지',urgentId='staff' WHERE id=1").run()
  assert.equal((await api('coach')).config.urgent, '모의 행사 공지')
  await db.prepare('UPDATE settings SET urgent=?,urgentId=? WHERE id=1').bind(config.urgent, config.urgentId).run()
  await submit('coach', shared, await makePhoto(), '5555555555555555')
  assert.deepEqual(await photoNotices('coach'), [])
  assert.equal((await api('coach')).config.urgent, config.urgent)
  const sharedAt = now
  assert.match((await api('coach')).mine[0].ktx.hold, /검토/)
  await approve(coachId, { ...checkedBus, ktxAt: sharedAt }, 409)
  now += 60000
  await review(await queued(shared.id))
  assert.deepEqual((await row(coachId)).ktx, { at: sharedAt, coach: true, hold: '' })
  const coachMarks = await scanOf(coachId)
  assert.deepEqual(coachMarks.map(m => m.checkinEvent), [day, day])
  const completeReview = { ...checkedBus, ktxAt: sharedAt }
  const incomplete = structuredClone(coachMarks)
  delete incomplete[1].checkinEvent
  await replaceScan(coachId, incomplete)
  assert((await row(coachId)).ktx.hold)
  await approve(coachId, completeReview, 409)
  await replaceScan(coachId, coachMarks)
  await approve(coachId, { ...checkedBus, ktxAt: now }, 409)
  await approve(coachId, { ktxAt: sharedAt, generalConfirmed: true }, 409)
  await approve(coachId, { ...checkedBus, ktxAt: sharedAt })
  assert.equal((await row(coachId)).state, 'ready')
  now = Date.parse(day + 'T17:00:00+09:00')
  const returnId = (await apply('coach', { ...outbound, date: day, time: '16:30' })).id
  assert.deepEqual((await row(returnId)).ktx, { at: sharedAt, hold: '' })
  await approve(returnId, { ktxAt: sharedAt })
  assert.equal((await row(returnId)).state, 'ready')
  assert.equal(await count(), 4)

  // Pre-rollout coach receipts need a photo and manual review even for an earlier departure.
  const earlyCoach = { ...coach, direction: 'outbound', inbound: 0, outbound: 12300, time: '13:00',
    reading: { ...coach.reading, time: '13:00' } }
  const oldCoach = (await busApply('transit', [earlyCoach], 0, 12300, 200, { expectedUsed: 1750 })).id
  await legacy(oldCoach)
  await held('transit', oldCoach, 12300)
  await approve(oldCoach, { ...checkedBus, ktxAt: now }, 409)
  const oldCoachPhoto = await issue('transit')
  await submit('transit', oldCoachPhoto, await makePhoto(), hex(8))
  await review(await queued(oldCoachPhoto.id))
  assert.deepEqual((await row(oldCoach)).ktx, { at: now, coach: true, hold: '' })
  await approve(oldCoach, { ...checkedBus, ktxAt: now })
  assert.equal((await row(oldCoach)).state, 'ready')

  // One approved photo covers both legs of a single transit request.
  const roundPhoto = await issue('roundtrip')
  const roundAt = now
  await submit('roundtrip', roundPhoto, await makePhoto(), hex(8))
  await held('roundtrip', bothId, 3400)
  await approve(bothId, { ...checkedBus, ktxAt: roundAt }, 409)
  now += 60000
  await review(await queued(roundPhoto.id))
  assert.deepEqual((await row(bothId)).ktx, { at: roundAt, hold: '' })
  await approve(bothId, checkedBus, 409)
  await approve(bothId, { ...checkedBus, ktxAt: now }, 409)
  await approve(bothId, { ...checkedBus, ktxAt: roundAt })
  assert.equal((await row(bothId)).state, 'ready')

  // A taxi first in the list cannot exempt a local transfer. The second
  // direction can reuse the photo, but must retain its own proof checks.
  const local = { ...transit, reading: { ...transit.reading, time: '19:30' } }
  const mixedId = (await busApply('mixed', [taxi, local], 13750, 0, 200, {
    ktxAt: now, scan: [forged, { ...forged, hash: hex(8), checkinEvent: '2099-01-01' }],
  })).id
  const homeId = (await busApply('mixed', [other], 0, 2500, 200, { expectedUsed: 13750 })).id
  assert.deepEqual((await scanOf(mixedId)).map(m => m.checkinEvent), [undefined, day])
  await held('mixed', mixedId, 13750)
  await held('mixed', homeId, 2500)
  await approve(mixedId, { ...checkedBus, ktxAt: now }, 409)
  const mixedPhoto = await issue('mixed')
  const mixedAt = now
  await submit('mixed', mixedPhoto, await makePhoto(), hex(8))
  await approve(homeId, { generalConfirmed: true, ktxAt: mixedAt }, 409)
  now += 60000
  await review(await queued(mixedPhoto.id))
  await issue('mixed', 409)
  // A local card timestamp is neither a KTX arrival nor a coach departure.
  for (const id of [mixedId, homeId])assert.deepEqual((await row(id)).ktx, { at: mixedAt, hold: '' })
  const original = await scanOf(homeId)
  await replaceScan(homeId, [{ ...original[0], checkinEvent: '2099-01-01' }])
  assert((await row(homeId)).ktx.hold)
  await approve(homeId, { generalConfirmed: true, ktxAt: mixedAt }, 409)
  await replaceScan(homeId, original)
  for (const field of Object.keys(checkedBus)) {
    await approve(mixedId, { ...checkedBus, ktxAt: mixedAt, [field]: false }, 409)
  }
  await approve(mixedId, { ...checkedBus, ktxAt: mixedAt })
  await approve(homeId, { ktxAt: mixedAt }, 409)
  await approve(homeId, { ktxAt: mixedAt, generalConfirmed: true })
  assert.equal((await row(mixedId)).state, 'ready')
  assert.equal((await row(homeId)).state, 'ready')
  assert.equal(await count(), 7)

  // Both tickets were filed as one claim before check-in. Keep that original
  // record and approve its full amount without advancing to the return trip.
  const coachHome = { ...coach, direction: 'outbound', inbound: 0, outbound: 12300,
    time: '22:10', reading: { ...coach.reading, time: '22:10' } }
  for (const [actor, tickets, fare, checks] of [
    ['railPair', [inbound, outbound], inbound.amount, { riskConfirmed: true }],
    ['coachPair', [coach, coachHome], coach.inbound, checkedBus],
  ]) {
    const claim = { configRev: config.rev, consent: true, payout, inbound: fare, outbound: fare, receipts: tickets }
    const photos = tickets.map(() => dataUrl(Buffer.from('ffd8' + hex(24) + 'ffd9', 'hex')))
    await api(actor, 'apply', { ...claim, photos: photos.slice(0, 1) }, 400)
    const { id } = await api(actor, 'apply', { ...claim, photos })
    const marks = await scanOf(id)
    assert.deepEqual(marks.map(m => m.checkinEvent), [day, day])
    await held(actor, id, 2 * fare)
    const challenge = await issue(actor)
    await submit(actor, challenge, await makePhoto(), hex(8))
    const fields = { ...checks, ktxAt: now }
    await approve(id, fields, 409)
    await review(await queued(challenge.id))
    assert(now < Date.parse(tickets[1].date + 'T' + tickets[1].time + ':00+09:00'))
    const waiting = await row(id)
    assert.equal(waiting.state, 'pending')
    assert.equal(waiting.ktx.hold, '')
    assert.equal((await api(actor)).mine[0].ktx.hold, '')
    assert.deepEqual(await scanOf(id), marks)
    for (const key of Object.keys(checks)) await approve(id, { ...fields, [key]: false }, 409)
    await approve(id, fields)
    const approved = await row(id)
    assert.equal(approved.state, 'ready')
    assert.equal(approved.remaining, 2 * fare)
  }
  // A parking receipt can arrive while the operator is reviewing the photo,
  // but no payment can go live until both checks have succeeded.
  const parking = {kind:'parking', amount:7000}
  const park = (actor, status=200, patch={}) => busApply(actor,[parking],0,7000,status,patch)
  await park('driver',409,{ktxAt:now,parkingConfirmed:true})
  const driving = await issue('driver')
  await park('driver',409)
  await submit('driver',driving,await makePhoto(),hex(8))
  const parked = (await park('driver')).id
  await held('driver',parked,7000)
  assert.deepEqual((await row(parked)).receipts,[parking])
  const myParking = (await api('driver')).mine[0]
  assert.equal(myParking.parking,true)
  assert.equal(myParking.receipts,undefined)
  assert.equal((await scanOf(parked))[0].checkinEvent,day)
  const checkedParking = {parkingConfirmed:true,ktxAt:now}
  await approve(parked,checkedParking,409)
  await review(await queued(driving.id))
  await approve(parked,{ktxAt:now,generalConfirmed:true},409)
  await approve(parked,{...checkedParking,riskConfirmed:false},409)
  await approve(parked,{...checkedParking,ktxAt:now-1},409)
  await approve(parked,checkedParking)
  assert.equal((await row(parked)).state,'ready')
  assert.equal((await api('driver')).mine[0].parking,true)
  await park('driver',409,{expectedUsed:7000})
  for(const proof of [taxi,homeTaxi,inbound,outbound,other]){
    const back=proof.direction==='outbound',fare=proof.amount||1500
    assert.match((await busApply('driver',[proof],back?0:fare,back?fare:0,409,{expectedUsed:7000})).error,/주차비/)
  }
  for(const actor of ['leader','mixed','railPair','coachPair'])assert.match((await park(actor,409)).error,/주차비/)
  const secondBill='000000ABC124'
  await db.batch([
    db.prepare("INSERT INTO taxi_settlements(id,trip,team,leader,confirmed) VALUES(?,'test-trip',2,'student:carLeader',1)").bind(secondBill),
    db.prepare("INSERT INTO taxi_passengers(student,settlement) VALUES('student:carLeader',?),('student:carMember',?)").bind(secondBill,secondBill),
  ])
  const leaderPhoto=await issue('carLeader')
  await submit('carLeader',leaderPhoto,await makePhoto(),hex(8))
  await review(await queued(leaderPhoto.id))
  const voided=(await park('carLeader')).id
  await api('owner','reject',{id:voided,rev:1,note:'교내 주차 결제처 확인 필요'})
  const retried=(await park('carLeader')).id
  const groupBill=status=>busApply('carLeader',[homeTaxi],0,12000,status,{settlement:secondBill,expectedUsed:undefined})
  assert.match((await groupBill(409)).error,/주차비/)
  await api('carLeader','cancel',{id:retried,rev:1})
  await groupBill(200)
  assert.match((await park('carLeader',409)).error,/주차비/)
  // Different directions and no expectedUsed: exclusion must be enforced
  // by the insert itself even with two submissions in flight.
  const racer=await issue('driverRace')
  await submit('driverRace',racer,await makePhoto(),hex(8))
  const race=await Promise.all([[parking,0,7000],[taxi,9000,0]].map(([proof,inbound,outbound])=>
    mf.dispatchFetch('http://ktx.test/api',{method:'POST',headers:{...actors.driverRace,'x-ride':'1','content-type':'application/json','x-local-clock':String(now)},
      body:JSON.stringify({action:'apply',consent:true,configRev:config.rev,payout,inbound,outbound,receipts:[proof],
       photos:[dataUrl(Buffer.from('ffd8'+hex(24)+'ffd9','hex'))]})})))
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
  assert.equal((await api('driverRace')).mine.length,1)
  await review(await queued(racer.id))
  console.log('교내 주차비 통과 · 현장 사진 선제출, 증빙 확인, 개인·대표 정산 상호 배제, 반려·취소 후 재신청, 동시 접수')
  const waitingPhoto = (await apply('closingInvite', other)).id
  await issue('closingInvite')
  await invite(waitingPhoto)
  await save(0)
  console.log('현장 인증 통과 · 순수 개인·공동 택시 면제, 혼합 전액 보류, 구버전 보존, 현장·증빙 검토 후 KTX·시외버스 왕복 즉시 승인')

  // Simulate an existing donor's view without opening matching, even in this test.
  await api('donor', 'match', { consent: true, max: 50000, sender: '테스트' }, 400)
  await db.prepare("INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev,expiresAt) VALUES('P11223344556',?,?,35000,'offered',?,?,1,?)")
    .bind(first, 'guest:' + digest('ride:v1:' + key), now, now, now + 1800000).run()
  const donor = await api('donor')
  assert.equal(donor.giving[0].parent, first)
  for (const view of [donor, await api()]) {
    const { ktxMode, ...publicConfig } = view.config
    assert.equal(ktxMode, policy)
    assert.doesNotMatch(JSON.stringify({ ...view, config: publicConfig }), /"ktx|"receipts"|"station"|"gesture"|"parking"|mission\//)
  }
  // The previous 20:00 cutoff no longer clips or invalidates an active mission.
  now = Date.parse(day + 'T19:59:45+09:00')
  const extended = await issue('member')
  assert.equal(extended.expires, now + 300000)
  now = Date.parse(day + 'T20:00:00+09:00')
  assert.deepEqual(await issue('member'), extended)
  await submit('member', extended, await makePhoto(), hex(8))
  await review(await queued(extended.id))
  assert.equal((await api('member')).ktxCheckinAt, now)

  // Crossing 03:00 no longer clips the five-minute mission or closes photo intake.
  const formerCutoff = Date.parse('2026-12-29T03:00:00+09:00')
  now = Date.parse('2026-12-29T02:59:45+09:00')
  const closing = await issue('general')
  assert.equal(closing.expires, now + 300000)
  now = formerCutoff
  assert.deepEqual(await issue('general'), closing)
  assert.deepEqual(await photoNotices('closingInvite'), [waitingPhoto])
  await submit('general', closing, await makePhoto(), '3333333333333333')
  assert.equal((await queued(closing.id)).submitted, formerCutoff)
  now = Date.parse('2026-12-29T04:15:00+09:00')
  const reopened = await issue('oldOther')
  assert.equal(reopened.expires, now + 300000)
  const reissued = await issue('closingInvite')
  assert.equal(reissued.attempts, 2)
  await save(0, '')
  assert.deepEqual(await photoNotices('closingInvite'), [])
  assert.equal((await api('closingInvite')).config.urgent, config.urgent)
  await issue('taxi', 409)
  await submit('oldOther', reopened, await makePhoto(), hex(8), 409)
  assert.equal(await stored(reopened.id), null)
  await save(0)
  await submit('oldOther', reopened, await makePhoto(), hex(8))
  await review(await queued(reopened.id))
  assert.equal((await api('oldOther')).ktxCheckinAt, now)
  assert.equal((await api('member')).ktxCheckinAt, Date.parse(day + 'T20:00:00+09:00'))
  now = reissued.expires
  await submit('closingInvite', reissued, await makePhoto(), hex(8), 409)
  const finalReview = await queued(closing.id)
  console.log('현장 인증 시간 통과 · 새벽 3시 이후 발급·제출·승인, 운영진 중지와 재개, 5분 만료 및 기존 승인 보존')
  now = Date.parse('2026-12-29T08:21:00+09:00')
  await issue('retry', 409)
  assert.equal((await row(back)).state, 'ready')

  // Closed intake stays closed for everyone except the server-selected driver.
  assert.equal((await api('lateDriver')).lateParkingUntil, undefined)
  await park('lateDriver', 409)
  await api('owner', 'save', { ...config, accepting: 0, funding: 1, stage: 'settle', ktxMode: '' })
  config = (await api()).config
  assert.deepEqual([config.accepting, config.funding, config.ktxMode], [0, 1, ''])
  const beforeLate = now
  now = lateStart - 1
  assert.equal((await api('lateDriver')).lateParkingUntil, undefined)
  await park('lateDriver', 409)
  now = lateStart
  for (const actor of [undefined, 'owner', 'otherDriver', 'donor']) {
    const view = await api(actor)
    assert.equal(view.lateParkingUntil, undefined)
    assert.doesNotMatch(JSON.stringify(view), /student:lateDriver/)
  }
  await park('otherDriver', 409, { lateParkingUntil: lateUntil, lateParking: true })
  now = lateUntil - 1
  assert.equal((await api('lateDriver')).lateParkingUntil, lateUntil)
  now = lateUntil
  assert.equal((await api('lateDriver')).lateParkingUntil, undefined)
  await park('lateDriver', 409)
  now = lateStart
  assert.equal((await api('lateDriver')).lateParkingUntil, lateUntil)
  await busApply('lateDriver', [homeTaxi], 0, 12000, 409)
  await park('lateDriver', 400, { consent: false })
  await park('lateDriver', 400, { payout: undefined })
  const lateId = (await park('lateDriver')).id
  const late = await api('lateDriver')
  assert.equal(late.lateParkingUntil, undefined)
  for (const pending of [late.mine[0], await row(lateId)]) {
    assert.equal(pending.state, 'pending')
    assert.equal(pending.lateParking, true)
    assert(!pending.ktx?.hold)
    assert.equal(pending.remaining, 0)
  }
  assert.equal(late.ktxCheckinAt, undefined)
  await park('lateDriver', 409)
  await approve(lateId, { parkingConfirmed: true }, 400)
  await approve(lateId, { lateParkingConfirmed: true }, 409)
  await approve(lateId, { parkingConfirmed: true, lateParkingConfirmed: true, riskConfirmed: false }, 400)
  await approve(lateId, { parkingConfirmed: true, lateParkingConfirmed: true })
  assert.equal((await row(lateId)).state, 'ready')
  await api('lateDriver', 'cancel', { id: lateId, rev: (await row(lateId)).rev })
  assert.equal((await api('lateDriver')).lateParkingUntil, undefined)
  await park('lateDriver', 409)
  now = beforeLate
  await save(0)
  console.log('주차비 추가 접수 통과 · 지정 계정 1회, 만료·다른 교통비·재신청 차단, 운영자 별도 확인')

  for (const { id, rev, state } of (await api('owner')).queue) {
    if (state !== 'rejected'&&state!=='cancelled') await api('owner', 'cancel', { id, rev })
  }
  assert.equal((await bucket.list({ prefix: 'proof/' })).objects.length, 0)
  await api('owner', 'mailToggle', { open: false, rev: 1 })
  await api('owner', 'archive', { confirm: '마감 후 삭제' }, 400)
  assert.equal(await missionFiles(), 1)
  await review(finalReview)
  assert.equal((await api('general')).ktxCheckinAt, finalReview.submitted)
  assert.equal(await missionFiles(), 0)
  await api('owner', 'archive', { confirm: '마감 후 삭제' })
  assert.equal(await count(), 0)
  assert.equal(await db.prepare('SELECT COUNT(*) n FROM requests WHERE scan IS NOT NULL').first('n'), 0)
  assert.deepEqual((await api()).config, config)
  assert.equal(external, 0)
  console.log('KTX 통과 · 신청 전후 사진 미션, 중복·유사 사진, 재발급 제한, 검토, 왕복 승인, 접근 제한, R2·D1 정리')
}

test().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => mf.dispose())

// Exercise the compiled Worker with isolated D1/R2 and no real outbound access.
const assert = require('node:assert/strict')
const { createHmac, hkdfSync, randomBytes, randomUUID } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { Miniflare, Response: MockResponse } = require('miniflare')
const { fixture } = require('./suwings-fixture.cjs')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const project = 'demo-school', resend = 're_mock_match_test'
const mailKey = randomBytes(32), webhook = randomBytes(32)
const digestKey = hkdfSync('sha256', mailKey, 'samyook-mail-v1', 'digest', 32)
const bucket = name => createHmac('sha256', digestKey).update('address:' + name).digest('base64')
const address = uid => uid + '@syuin.ac.kr'
const origin = 'https://sudonghaeng.kr'
const sent = [], unexpected = [], privateValues = new Set([address('alice'), address('bob'), resend])
const provider = Promise.withResolvers()
let throttleNext = false
const cronHarness = {
  type: 'ESModule', path: path.join(dist, 'match-test-clock.js'),
  contents: `import worker from './index.js'
    export default { async fetch(req, env, ctx) {
      if(new URL(req.url).pathname!=='/tick') return worker.fetch(req,env,ctx)
      await worker.scheduled({ cron: '* * * * *', scheduledTime: Date.now() }, env, ctx)
      return new Response('ok')
    } }`,
}
const mf = new Miniflare({
  compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
  cf: false, d1Databases: ['DB'], d1Persist: false, r2Buckets: ['BUCKET'], r2Persist: false,
  modulesRoot: dist,
  modules: [cronHarness, ...fs.readdirSync(dist, { recursive: true }).filter(f => f.endsWith('.js'))
    .map(file => ({ type: 'ESModule', path: path.join(dist, file) }))],
  bindings: {
    TRUST_SITES_AUTH: '1', ADMIN_EMAIL: 'organizer@example.test',
    FIREBASE_PROJECT_ID: project, FIREBASE_WEB_KEY: 'AIza' + 'f'.repeat(35),
    MAIL_KEY: mailKey.toString('hex'), PAYMENT_KEY: 'c'.repeat(64),
    SCHOOL_MAIL_MODE: 'school', RESEND_API_KEY: resend,
    RESEND_WEBHOOK_SECRET: 'whsec_' + webhook.toString('base64'),
    // Only enable the school mail routes. No Google service token is needed to request a code.
    FIREBASE_MAIL_SERVICE: JSON.stringify({
      project_id: project, client_email: 'sudonghaeng-auth-mail@' + project + '.iam.gserviceaccount.com',
      private_key_id: 'a'.repeat(40), private_key: '-----BEGIN PRIVATE KEY-----mock',
    }),
  },
  async outboundService(request) {
    const url = new URL(request.url)
    if (url.origin === 'https://identitytoolkit.googleapis.com') {
      if (url.pathname === '/v1/projects') return MockResponse.json({ projectId: project })
      if (url.pathname === '/v1/accounts:lookup') {
        const { idToken } = await request.json()
        const uid = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url')).sub
        return MockResponse.json({ users: [{ localId: uid, email: address(uid), emailVerified: true }] })
      }
    }
    if (request.url === 'https://api.resend.com/emails' && request.method === 'POST') {
      const id = randomUUID()
      sent.push({ id, body: await request.json(), auth: request.headers.get('authorization'),
        key: request.headers.get('idempotency-key') })
      // A slow provider must not hold up the match or a second dashboard read.
      await provider.promise
      if (throttleNext) {
        throttleNext = false
        return MockResponse.json({ error: 'test' }, { status: 429, headers: { 'retry-after': '120' } })
      }
      return MockResponse.json({ id })
    }
    unexpected.push(url.origin + url.pathname)
    return new MockResponse(null, { status: 502 })
  },
})

const headers = {
  admin: { 'oai-authenticated-user-id': 'organizer', 'oai-authenticated-user-email': 'organizer@example.test', 'x-ride-console': '1' },
  donor: { 'x-ride-receipt': randomBytes(20).toString('hex') },
}
async function api(actor, action, params = {}, deny = false) {
  const response = await mf.dispatchFetch(origin + '/api', {
    headers: { ...headers[actor], 'x-ride': '1', 'content-type': 'application/json', origin },
    ...(action && { method: 'POST', body: JSON.stringify({ action, ...params }) }),
  })
  const raw = await response.text()
  for (const value of privateValues) assert(!raw.includes(value), 'Private address or credential in API response')
  const data = JSON.parse(raw)
  assert(deny ? response.status >= 400 && response.status < 500 : response.status === 200,
    [actor, action || 'dashboard', response.status, data.error].join(' '))
  return data
}
async function student(uid, number) {
  const now = Math.floor(Date.now() / 1000)
  const idToken = 'test.' + Buffer.from(JSON.stringify({
    aud: project, iss: 'https://securetoken.google.com/' + project, sub: uid, email: address(uid),
    exp: now + 3600, auth_time: now, firebase: { sign_in_provider: 'password' },
  })).toString('base64url') + '.signature'
  const { session, noticeToken } = await api(uid, 'mailConfirm', { idToken, consent: true })
  assert(session && typeof noticeToken === 'string' && noticeToken.length > 0)
  headers[uid] = { 'x-ride-session': session }
  privateValues.add(session)
  privateValues.add(noticeToken)
  const proof = { number, suwings: fixture(number).toString('base64'), consent: true }
  assert.equal((await api(uid, 'enroll', proof)).state, 'approved')
  return { token: noticeToken }
}
const ref = ({ id, rev }) => ({ id, rev })
const mine = async (uid, id) => (await api(uid)).mine.find(row => row.id === id)
const payment = { bank: '가상은행', account: '000123456789', holder: '가상예금주', consent: true }
const payout = { bank: payment.bank, holder: payment.holder, account: payment.account,
  collect: true, share: true, version: 'split-v1' }
const bill = n => ({
  configRev: 1, inbound: 2500, outbound: 0, consent: true, payout, receipts: [{ kind: 'other' }],
  photos: ['data:image/jpeg;base64,' + Buffer.from([255, 216, n, 67, 255, 217]).toString('base64')],
})
const offer = { max: 2500, sender: '비공개후원자', cheer: '개인 응원 문구', consent: true }

async function bounce({ id, body: { to } }) {
  const body = JSON.stringify({ type: 'email.bounced', data: { email_id: id, to, bounce: { subType: 'NoEmail' } } })
  const event = randomUUID(), time = String(Math.floor(Date.now() / 1000))
  const signature = createHmac('sha256', webhook).update([event, time, body].join('.')).digest('base64')
  const res = await mf.dispatchFetch(origin + '/api/auth-mail/webhook', {
    method: 'POST', body, headers: { 'content-type': 'application/json', 'svix-id': event,
      'svix-timestamp': time, 'svix-signature': 'v1,' + signature },
  })
  assert.equal(res.status, 200)
}

async function checkLimits(db, id) {
  const email = address('bob')
  const daily = bucket('match:daily:' + email), cooldown = bucket('match:cooldown:' + email)
  const capacity = async () => (await api('admin')).mail.manager.capacity
  const seed = (name, hits) => db.prepare('INSERT OR REPLACE INTO auth_mail_quota(bucket,hits,expires) VALUES(?,?,?)')
    .bind(name, hits, Date.now() + 3600000).run()
  const clear = name => db.prepare('DELETE FROM auth_mail_quota WHERE bucket=?').bind(name).run()
  const count = name => db.prepare('SELECT hits FROM auth_mail_quota WHERE bucket=?').bind(name).first('hits')
  async function waitFor(stat, expected) {
    // Workers finish waitUntil callbacks after the API response. The burst gate can wait 4 x 1.1s.
    const end = Date.now() + 10000
    while (Date.now() < end) {
      if ((await count('match:stats:' + stat) || 0) >= expected) return
      await delay(50)
    }
    assert.fail('Missing background mail result: ' + stat + ' ' + expected)
  }
  await waitFor('accepted', 1)
  const first = await capacity()
  assert.deepEqual(first.matchMail, { used: 1, limit: 5, accepted: 1, failed: 0, skipped: 0, paused: false })
  assert.equal(first.used, 0)
  assert.equal(first.delivery.pending, 0)
  assert.equal((await api('bob')).mail.manager, undefined)

  // Release each new offer only after observing the authoritative event and recipient state.
  async function attempt(outcome = 'skipped') {
    const before = await capacity(), calls = sent.length
    const matched = await api('donor', 'match', offer)
    await waitFor(outcome, before.matchMail[outcome] + 1)
    const student = await api('bob')
    const part = student.mine.find(row => row.id === id).parts.find(p => p.id === matched.id)
    assert.equal(part.state, 'offered')
    assert.equal(student.inbox.filter(n => n.kind === 'matched' && n.ref === matched.id).length, 1)
    const after = await capacity(), attempted = Number(outcome !== 'skipped')
    assert.equal(sent.length, calls + attempted)
    if (attempted) assert.equal(sent.at(-1).key, 'match/' + matched.id)
    assert.equal(after.matchMail.used, before.matchMail.used + attempted)
    for (const key of ['accepted', 'failed', 'skipped']) {
      assert.equal(after.matchMail[key], before.matchMail[key] + Number(outcome === key))
    }
    for (const key of ['used', 'signupUsed', 'pausedUntil', 'delivery']) assert.deepEqual(after[key], before[key])
    await api('donor', 'release', ref(part))
    return after.matchMail
  }
  await api('admin', 'mailPause', { paused: true, previousRevision: first.pauseRevision })
  assert((await attempt()).paused)
  await api('admin', 'mailPause', { paused: false, previousRevision: (await capacity()).pauseRevision })
  await seed('match:stats:used', 5)
  assert.equal((await attempt()).limit, 5)
  await api('admin', 'mailCapacity', { previousLimit: first.limit, previousUntil: first.until, limit: 500, days: 1 })
  await seed('match:stats:used', 300)
  assert.equal((await attempt()).limit, 300)
  await seed('match:stats:used', 1)
  await seed(daily, 8)
  await attempt()
  await clear(daily)
  await seed('match:burst', 2)
  await attempt()
  await clear('match:burst')

  throttleNext = true
  const failed = await attempt('failed')
  assert(failed.paused && !throttleNext)
  assert.equal(await count('match:pause'), 1)
  await clear(cooldown)
  const paused = await attempt()
  assert(paused.paused)

  // A match-specific 429 must not block or consume the password reset reserve, even for this same student.
  const calls = sent.length
  const reset = await mf.dispatchFetch(origin + '/api/auth-mail', {
    method: 'POST', headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.23' },
    body: JSON.stringify({ requestType: 'PASSWORD_RESET', email }),
  })
  assert.equal(reset.status, 200)
  assert((await reset.json()).challengeId)
  assert.equal(sent.length, calls + 1)
  assert.deepEqual(sent.at(-1).body.to, [email])
  assert.match(sent.at(-1).body.text, /\b\d{6}\b/)
  const recovery = await capacity()
  assert.deepEqual(recovery.matchMail, paused)
  assert.equal(recovery.used, 1)
  assert.equal(recovery.signupUsed, 0)
  assert.equal(recovery.delivery.pending, 1)

  await clear('match:pause')
  assert.equal((await attempt('accepted')).paused, false)
  const delivered = sent.at(-1)
  assert.equal(await count(cooldown), 1)
  await attempt()
  await clear(cooldown)
  await bounce(delivered)
  assert.equal(await count(bucket('mail-delivery/hold/' + email)), 1)
  await attempt()
  assert.deepEqual((await capacity()).delivery, recovery.delivery, 'Match bounce polluted OTP delivery stats')
  console.log('Match limits, pauses, burst, address hold, provider 429, inbox and independent OTP budget passed')
}

async function checkReminders(db, id, part, login) {
  const email = address('carol'), start = sent.length, hour = 3600000
  const tick = async () => assert.equal((await mf.dispatchFetch(origin + '/tick')).status, 200)
  const run = (sql, ...args) => db.prepare(sql).bind(...args).run()
  const dropCooldown = () => run('DELETE FROM auth_mail_quota WHERE bucket IN (?,?)',
    bucket('match:cooldown:' + email), 'match:burst')
  const update = matchMail => api('carol', 'setMatchMail', { id, enabled: !!matchMail, matchMail })
  const optIn = { ...login, receipts: true }
  const old = await db.prepare('SELECT email FROM requests WHERE id=?').bind(id).first('email')
  assert.match(old, /^match-v1:/)
  const age = hours => run('UPDATE parts SET reportedAt=? WHERE parent=?', Date.now() - hours * hour, id)
  const initial = Date.now() - 3 * hour
  await run(`UPDATE parts SET amount=1500,state='sent',payment=NULL,reportedAt=?,changed=? WHERE id=?`, initial, initial, part)
  await run(`INSERT INTO parts(id,parent,donor,amount,state,created,changed,reportedAt,rev)
    VALUES('P00000000AAA',?,'another-donor',1000,'sent',?,?,?,1)`, id, initial, initial, initial)
  await dropCooldown()
  await tick()
  assert.equal(sent.length, start, 'Existing connection-only opt-in got a reminder')
  await api('carol','setMatchMail',{id,enabled:true,matchMail:{...login,receipts:'true'}},true)
  await api('carol','setMatchMail',{id,enabled:true,matchMail:{address:address('bob'),receipts:true}},true)
  await update(optIn)
  const active = await mine('carol', id)
  assert.equal(active.receiptMail, true)
  assert.equal((await api('admin')).queue.find(r=>r.id===id).receiptMail, undefined)
  await age(1)
  await tick()
  await age(3)
  await run("UPDATE parts SET state='hold' WHERE id=?", part)
  await tick()
  await run("UPDATE parts SET state='sent' WHERE id=?", part)
  await run("UPDATE parts SET transferExpiresAt=reportedAt WHERE parent=?", id)
  await tick()
  await run('UPDATE parts SET transferExpiresAt=NULL WHERE parent=?', id)
  await run("INSERT OR REPLACE INTO auth_mail_quota(bucket,hits,expires) VALUES('match:stats:receipt',100,?)",Date.now()+hour)
  await tick()
  assert.equal(sent.length,start,'Premature, disputed, late or over-budget reminder sent')
  await run("DELETE FROM auth_mail_quota WHERE bucket='match:stats:receipt'")
  const before = (await api('admin')).mail.manager.capacity
  await Promise.all([tick(),tick()])
  assert.equal(sent.length, start + 1, 'Expected one reminder per student across splits and concurrent cron')
  const first = sent.at(-1)
  assert.match(first.key,/^receipt\/2\//)
  assert(!first.key.includes(part)&&!first.key.includes(id))
  assert.match(first.body.text,/은행 앱/)
  assert.deepEqual(first.body.to,[email])
  const { to, ...content } = first.body
  for (const value of [...privateValues, offer.sender, offer.cheer, payment.bank, payment.holder, payment.account,id,part]) {
    assert(!JSON.stringify(content).includes(value), 'Private information in receipt reminder')
  }
  const after = (await api('admin')).mail.manager.capacity
  assert.equal(after.matchMail.receiptUsed,1)
  assert.equal(after.matchMail.used,before.matchMail.used+1)
  assert.equal(after.used,before.used)
  await dropCooldown()
  await tick()
  assert.equal(sent.length,start+1,'Duplicate 2-hour reminder')
  await age(25)
  await update(undefined)
  await tick()
  await update(login)
  await tick()
  assert.equal(sent.length,start+1,'Opt-out or downgrade ignored')
  await update(optIn)
  await tick()
  assert.equal(sent.length,start+2)
  assert.match(sent.at(-1).key,/^receipt\/24\//)
  assert.match(sent.at(-1).body.subject,/마지막 안내/)
  await dropCooldown()
  await tick()
  await age(49)
  await tick()
  assert.equal(sent.length,start+2,'Duplicate final reminder after expiry')
  assert.equal(await db.prepare('SELECT email FROM requests WHERE id=?').bind(id).first('email'),null)
  console.log('Receipt reminders: explicit opt-in, stage gates, shared quota, split grouping, cron races and final erasure passed')
}

async function checkRegistrationMail(db, alice, carol) {
  // Reuse only the two verified test identities. Each gets a fresh return
  // claim, unrelated to the completed inbound applications above.
  const run = (sql, ...args) => db.prepare(sql).bind(...args).run()
  const tick = async () => assert.equal((await mf.dispatchFetch(origin + '/tick')).status, 200)
  const freshId = () => randomBytes(16).toString('hex')
  const cooldown = uid => run('DELETE FROM auth_mail_quota WHERE bucket IN (?,?)',
    bucket('match:cooldown:' + address(uid)), 'match:burst')
  const enable = (uid, id, matchMail) => api(uid, 'setMatchMail', { id, enabled: !!matchMail, matchMail })
  const claim = async (uid, login) => {
    const id = randomBytes(6).toString('hex').toUpperCase()
    const at = Date.now() - 60000
    await run(`INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev)
      SELECT ?,student,?,0,2500,2500,'ready',?,?,1 FROM student_mail WHERE address=?`,
      id, 'mail:' + freshId(), at - 60000, at, bucket(address(uid)))
    await enable(uid, id, login)
    await cooldown(uid)
    return id
  }
  const event = async (id, kind = 'payoutRegistrationInquiry') => {
    const key = freshId()
    await run(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor)
      SELECT ?,id,?,amount,?,student,NULL FROM requests WHERE id=?`, key, kind, Date.now(), id)
    return key
  }
  const approveMail = (key, expires = Date.now() + 900000) =>
    run('INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES(?,0,?)', 'match:registration:' + key, expires)
  const revoke = key => run('DELETE FROM auth_mail_quota WHERE bucket=?', 'match:registration:' + key)
  const before = sent.length
  const none = async reason => {
    await tick()
    assert.equal(sent.length, before, reason)
  }
  const id = await claim('alice', alice)
  const part = 'P' + freshId().slice(0, 11).toUpperCase()
  const released = Date.now() - 60000
  const unlinked = await event(id)
  await approveMail(unlinked)
  await none('A never-connected claim must not trigger a registration email')
  await revoke(unlinked)
  await run(`INSERT INTO disputes(id,ref,parent,amount,student,donor,role,category,detail,opened,state,closed)
    SELECT ?,?,id,amount,student,'prior-donor','student','missing','test',?,'released',? FROM requests WHERE id=?`,
    freshId().slice(0, 12).toUpperCase(), part, released - 10000, released, id)
  await none('A popup alone cannot dispatch email')
  await approveMail(await event(id), Date.now() - 1)
  await none('Expired registration approval')
  const inactive = await event(id)
  await approveMail(inactive)
  await enable('alice', id, undefined)
  await none('Mail opt-out after operator selection')
  await revoke(inactive)
  await enable('alice', id, alice)
  const registered = await event(id)
  await approveMail(registered)
  await api('alice', 'registerPayout', { ...ref(await mine('alice', id)), payout: { ...payout, version: 'balance-v1' } })
  await none('Registration completed before dispatch')
  await revoke(registered)
  await api('alice', 'removePayout', ref(await mine('alice', id)))
  const key = await event(id)
  await approveMail(key)
  const confirm = await event(id, 'confirmationEnabled')
  await none('Claim already eligible without account registration')
  await run('DELETE FROM match_events WHERE id=?', confirm)
  await run('UPDATE settings SET funding=0 WHERE id=1')
  await none('Funding closed')
  await run('UPDATE settings SET funding=1 WHERE id=1')
  await run("UPDATE enrollments SET state='pending' WHERE student=(SELECT student FROM requests WHERE id=?)", id)
  await none('Enrollment no longer approved')
  await run("UPDATE enrollments SET state='approved' WHERE student=(SELECT student FROM requests WHERE id=?)", id)
  const held = 'P' + freshId().slice(0, 11).toUpperCase()
  await run(`INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev)
    VALUES(?,?,'temporary-donor',1000,'hold',?,?,1)`, held, id, released, released)
  await run('UPDATE match_events SET amount=1500 WHERE id=?', key)
  await none('Pending dispute with a matching remaining balance')
  await run('DELETE FROM parts WHERE id=?', held)
  await none('Remaining balance changed')
  await revoke(key)

  const approved = await event(id)
  await approveMail(approved)
  const capacity = async () => (await api('admin')).mail.manager.capacity
  const initial = await capacity()
  await Promise.all([tick(), tick()])
  assert.equal(sent.length, before + 1, 'Concurrent ticks must reserve a single registration email')
  const mail = sent.at(-1)
  assert.match(mail.key, /^registration\//)
  assert.equal(mail.auth, 'Bearer ' + resend)
  assert.deepEqual(mail.body.to, [address('alice')])
  assert(!mail.body.cc && !mail.body.bcc)
  assert.match(mail.body.subject, /계좌 재등록/)
  assert(mail.body.text.includes(origin + '/#me'))
  const { to, ...content } = mail.body
  for (const value of [...privateValues, payment.bank, payment.holder, payment.account, id, part]) {
    assert(!JSON.stringify(content).includes(value), 'Private data in registration mail')
  }
  const after = await capacity()
  assert.equal(after.matchMail.used, initial.matchMail.used + 1)
  assert.equal(after.used, initial.used, 'Registration email consumed verification quota')
  await cooldown('alice')
  await approveMail(await event(id))
  await tick()
  assert.equal(sent.length, before + 1, 'Additional dispatch approval bypassed the daily student limit')

  // A released timeout also qualifies unless a late receipt resolved it.
  const other = await claim('carol', { ...carol, receipts: true })
  const expired = 'P' + freshId().slice(0, 11).toUpperCase()
  const at = Date.now()
  await run(`INSERT INTO transfer_timeouts(id,parent,student,donor,amount,openedAt,deadline,expiredAt,releasedAt,releasedBy,lateResult)
    SELECT ?,id,student,'other-donor',amount,?,?,?,?,'operator','received' FROM requests WHERE id=?`,
    expired, at - 800000, at - 200000, at - 190000, at - 1000, other)
  const late = await event(other)
  await approveMail(late)
  await tick()
  assert.equal(sent.length, before + 1, 'A late receipt must suppress registration email')
  await revoke(late)
  await run("UPDATE transfer_timeouts SET lateResult='' WHERE id=?", expired)
  await approveMail(await event(other))
  await tick()
  assert.equal(sent.length, before + 2)
  assert.deepEqual(sent.at(-1).body.to, [address('carol')])
  assert.match(sent.at(-1).key, /^registration\//)
  assert.notEqual(sent.at(-1).key, mail.key)
  await cooldown('carol')
  await tick()
  assert.equal(sent.length, before + 2)
  console.log('Registration mail: release history, eligibility, opt-out, timeouts, quota, targeting and cron races passed')
}

async function main() {
  const db = await mf.getD1Database('DB')
  const drizzle = path.join(root, 'drizzle')
  for (const file of fs.readdirSync(drizzle).filter(f => f.endsWith('.sql')).sort()) {
    for (const sql of fs.readFileSync(path.join(drizzle, file), 'utf8').split('--> statement-breakpoint')) {
      if (sql.trim()) await db.prepare(sql.trim()).run()
    }
  }
  await api('admin', 'save', { name: '가상 총회', date: '2090-03-13', cap: 30000, contact: 'help@example.test',
    place: '가상 장소', accepting: 1, funding: 1, rev: 0, stage: 'event' })
  const alice = await student('alice', '2025000001')
  const bob = await student('bob', '2025000002')
  const stored = id => db.prepare('SELECT email FROM requests WHERE id=?').bind(id).first('email')
  const approve = async id => {
    const row = (await api('admin')).queue.find(r => r.id === id)
    assert(!Object.hasOwn(row, 'matchMail'))
    await api('admin', 'approve', { ...ref(row), riskConfirmed: true })
  }

  // Both identity paths must be bound to the verified student, not merely the school domain.
  for (const matchMail of [bob, { address: address('bob') }, { address: 'alice@example.test' }]) {
    await api('alice', 'apply', { ...bill(1), matchMail }, true)
  }
  assert.deepEqual((await api('alice')).mine, [])
  const { id: off } = await api('bob', 'apply', bill(2))
  assert.equal((await mine('bob', off)).matchMail, false)
  await api('bob', 'setMatchMail', { id: off, enabled: true, matchMail: alice }, true)
  await api('bob', 'setMatchMail', { id: off, enabled: true, matchMail: { address: address('alice') } }, true)
  assert.equal(await stored(off), null)
  await api('bob', 'setMatchMail', { id: off, enabled: true, matchMail: { address: address('bob') } })
  const cipher = await stored(off)
  assert(cipher && !cipher.includes(address('bob')))
  privateValues.add(cipher)
  await api('alice', 'setMatchMail', { id: off, enabled: false }, true)
  assert.equal((await mine('bob', off)).matchMail, true)
  await approve(off)
  await api('bob', 'setMatchMail', { id: off, enabled: false })
  assert.equal(await stored(off), null)
  assert.equal((await mine('bob', off)).matchMail, false)
  const quiet = await api('donor', 'match', offer)
  const gift = (await api('donor')).giving.find(p => p.id === quiet.id)
  assert(!Object.hasOwn(gift, 'matchMail'))
  await api('donor', 'release', ref(gift))
  await api('bob', 'setMatchMail', { id: off, enabled: true, matchMail: bob })
  await api('bob', 'cancel', ref(await mine('bob', off)))
  assert.equal(await stored(off), null)
  const { id: rejected } = await api('bob', 'apply', { ...bill(3), matchMail: { address: address('bob') } })
  assert(await stored(rejected))
  await api('admin', 'reject', { ...ref(await mine('bob', rejected)), note: '증빙 재확인' })
  assert.equal(await stored(rejected), null)

  const { id } = await api('alice', 'apply', { ...bill(4), matchMail: alice })
  const encrypted = await stored(id)
  assert(encrypted && !encrypted.includes(address('alice')))
  privateValues.add(encrypted)
  assert.equal((await mine('alice', id)).matchMail, true)
  await approve(id)
  assert.equal((await mine('alice', id)).state, 'ready')
  assert.equal(sent.length, 0, 'Approval or opted-out match triggered an email')
  let matched
  let deadline
  try {
    matched = await Promise.race([
      api('donor', 'match', offer),
      new Promise((_, reject) => {
        deadline = setTimeout(() => reject(Error('Match blocked on email delivery')), 5000)
      }),
    ])
    for (let i = 0; i < 200 && !sent.length; ++i) await delay(15)
    assert.equal(sent.length, 1, 'Missing or duplicate background notification')
    assert((await api('alice')).inbox.some(n => n.kind === 'matched' && n.ref === matched.id))
    await api('donor', 'match', offer, true)
  } finally {
    clearTimeout(deadline)
    provider.resolve()
  }
  const [{ body, auth, key }] = sent
  assert.equal(auth, 'Bearer ' + resend)
  assert(key && key.trim(), 'Missing Resend idempotency key')
  assert.deepEqual([body.to].flat(), [address('alice')])
  assert(!body.cc && !body.bcc && body.subject && (body.text || body.html))
  const { to, ...content } = body
  assert.match(body.text, /계좌 제공 여부를 선택해 주세요/)
  const message = JSON.stringify(content)
  for (const value of [...privateValues, offer.sender, offer.cheer, payment.bank, payment.holder, payment.account]) {
    assert(!message.includes(value), 'Private information in email body')
  }
  const part = async () => (await mine('alice', id)).parts.find(p => p.id === matched.id)
  await api('alice', 'accept', { ...ref(await part()), ...payment })
  await api('donor', 'send', ref(await part()))
  await api('alice', 'receive', ref(await part()))
  assert.equal((await mine('alice', id)).state, 'done')
  assert.equal(await stored(id), null)
  await api('alice', 'setMatchMail', { id, enabled: true, matchMail: alice }, true)
  assert.equal(sent.length, 1)
  console.log('Match mail: verified opt-in, isolation, opt-out, background delivery and erasure passed')
  const { id: next } = await api('bob', 'apply', { ...bill(5), matchMail: bob })
  await approve(next)
  await checkLimits(db, next)

  // A direct match still notifies the opted-in applicant, without a second
  // consent request, an offer deadline or any financial data in the email.
  await api('bob', 'cancel', ref(await mine('bob', next)))
  const carol = await student('carol', '2025000003')
  privateValues.add(address('carol'))
  const { id: direct } = await api('carol', 'apply', { ...bill(6), matchMail: { ...carol, receipts: true } })
  assert.equal((await mine('carol', direct)).receiptMail, true)
  assert.match(await stored(direct), /^match-v2:/)
  await approve(direct)
  const count = sent.length
  const dashboard = await api('donor')
  const immediate = await api('donor', 'match', {
    ...offer, configRev: dashboard.config.rev, matchVersion: dashboard.matchVersion, directConsent: true,
  })
  assert.equal(immediate.immediate, true)
  for (let i = 0; i < 600 && sent.length === count; ++i) await delay(15)
  assert.equal(sent.length, count + 1)
  const delivery = sent.at(-1)
  assert.equal(delivery.key, 'match/' + immediate.id)
  const { to: recipient, ...directMessage } = delivery.body
  assert.deepEqual(recipient, [address('carol')])
  assert.match(directMessage.text, /실제 입금/)
  assert.doesNotMatch(directMessage.text, /계좌 제공 여부|기한|한국 시간/)
  for (const value of [...privateValues, offer.sender, offer.cheer, payment.bank, payment.holder, payment.account]) {
    assert(!JSON.stringify(directMessage).includes(value), 'Private information in direct match email')
  }
  console.log('Immediate match mail uses no account details or further consent request')
  await api('carol','setMatchMail',{id:direct,enabled:true,matchMail:carol})
  await checkReminders(db, direct, immediate.id, carol)
  await checkRegistrationMail(db, alice, carol)
  assert.deepEqual(unexpected, [])
}

main().catch(error => { console.error(error); process.exitCode = 1 })
  .finally(() => { provider.resolve(); return mf.dispose() })

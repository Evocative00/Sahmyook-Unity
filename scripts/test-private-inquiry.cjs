// Exercise the built Worker with synthetic accounts and two disposable D1 databases.
const assert = require('node:assert/strict')
const { createHash, randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Miniflare } = require('miniflare')
const root = path.resolve(__dirname, '..'), dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const files = fs.readdirSync(dist, { recursive: true }).filter(f => f !== 'index.js' && f.endsWith('.js'))
const hex = (size = 32) => randomBytes(size).toString('hex')
const hash = (text, encoding = 'base64') => createHash('sha256').update(text).digest(encoding)
const origin = 'https://fixture.test', key = hex(), id = hex(16), amount = 8500
const parent = hex(6).toUpperCase(), ref = 'P' + hex(6).slice(1).toUpperCase(), at = Date.now() - 60000
const delayId = hex(16), disputeId = hex(6).toUpperCase()
const transferId = hex(16), sentId = hex(16), missingId = hex(6).toUpperCase()
const depositId = hex(16)
const registrationId = hex(16)
const claim = hex(6).toUpperCase(), share = 'P' + hex(6).slice(1).toUpperCase(), transferAmount = 27400
const reportedAt = Date.parse('2024-01-31T23:07:22Z'), opened = reportedAt + 3600000
const mf = new Miniflare({
  cf: false, compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
  modulesRoot: dist, modules: ['index.js', ...files].map(file => ({ type: 'ESModule', path: path.join(dist, file) })),
  d1Databases: ['DB', 'PRACTICE_DB'], d1Persist: false,
  bindings: { FREE_PROOFS: '1', OWNER_KEY_HASH: hash(key, 'hex'), MAIL_KEY: hex(), PAYMENT_KEY: hex() },
  outboundService: () => { throw Error('Unexpected outbound request') },
})
async function request(headers, body, url = '/api') {
  const res = await mf.dispatchFetch(origin + url, {
    headers: { origin, 'x-ride': '1', 'content-type': 'application/json', ...headers },
    ...(body && { method: 'POST', body: JSON.stringify(body) }),
  })
  assert.match(res.headers.get('cache-control') || '', /private, no-store/)
  assert.equal(res.status, 200, url + ' ' + (body?.action || 'GET'))
  return res
}
async function migrate(db) {
  const dir = path.join(root, 'drizzle')
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    const sql = fs.readFileSync(path.join(dir, file), 'utf8').split('--> statement-breakpoint').map(q => q.trim()).filter(Boolean)
    if (sql.length) await db.batch(sql.map(q => db.prepare(q)))
  }
}
async function seed(db, recipient) {
  await db.batch([
    db.prepare("INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev,received) VALUES(?,?,'mail:fixture',?,0,?,'done',?,?,5,?)")
      .bind(parent, recipient, amount, amount, at, at, amount),
    db.prepare("INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev) VALUES(?,?,'student:donor',?,'done',?,?,3)")
      .bind(ref, parent, amount, at, at),
    db.prepare("INSERT INTO match_events(id,ref,kind,amount,at,student,donor) VALUES(?,?,'received',?,?,?,'student:donor')")
      .bind(hex(16), ref, amount, at, recipient),
    db.prepare("INSERT INTO match_events(id,ref,kind,amount,at,student,donor) VALUES(?,?,'receiptInquiry',?,?,?,NULL)")
      .bind(id, ref, amount, at + 1, recipient),
  ])
}
async function seedDonorNotice(db, donor) {
  await db.batch([
    db.prepare(`INSERT INTO disputes(id,ref,parent,amount,student,donor,role,category,detail,opened,state,closed)
      VALUES(?,?,?,?,'student:recipient',?,'donor','other','수령 확인 지연',?,'restored',?)`)
      .bind(disputeId, ref, parent, amount, donor, at - 2000, at - 1000),
    db.prepare("INSERT INTO match_events(id,ref,kind,amount,at,student,donor) VALUES(?,?,'donorReceiptNotice',0,?,?,NULL)")
      .bind(delayId, disputeId, at, donor),
  ])
}
async function seedTransferInquiry(db, donor) {
  await db.batch([
    db.prepare(`INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev)
      VALUES(?,'student:recipient','mail:outbound',0,?,?,'ready',?,?,4)`)
      .bind(claim, transferAmount, transferAmount, reportedAt - 60000, opened),
    db.prepare(`INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev,reportedAt)
      VALUES(?,?,?,?,'hold',?,?,3,?)`)
      .bind(share, claim, donor, transferAmount, reportedAt - 30000, opened, reportedAt),
    db.prepare(`INSERT INTO disputes(id,ref,parent,amount,student,donor,role,category,detail,opened,studentAnswer,studentAt)
      VALUES(?,?,?,?,'student:recipient',?,'student','missing','모의 미입금 신고',?,'none',?)`)
      .bind(missingId, share, claim, transferAmount, donor, opened, opened),
    db.prepare("INSERT INTO match_events(id,ref,kind,amount,at,student,donor) VALUES(?,?,'sent',?,?,'student:recipient',?)")
      .bind(sentId, share, transferAmount, reportedAt, donor),
    db.prepare("INSERT INTO match_events(id,ref,kind,amount,at,student,donor) VALUES(?,?,'donorTransferInquiry',0,?,?,NULL)")
      .bind(transferId, missingId, opened, donor),
  ])
}
async function run() {
  const db = await mf.getD1Database('DB'), practice = await mf.getD1Database('PRACTICE_DB')
  await Promise.all([migrate(db), migrate(practice)])
  const login = await request({}, { action: 'login', key }, '/owner')
  const owner = { cookie: login.headers.get('set-cookie').split(';')[0], 'x-ride-console': '1' }
  await login.json()
  const actors = { owner, anonymous: {}, guest: { 'x-ride-receipt': hex(20) } }
  for (const name of ['recipient', 'donor', 'other']) {
    const account = 'student:' + name, token = hex()
    actors[name] = { 'x-ride-session': token }
    await db.batch([
      db.prepare('INSERT INTO student_mail(student,address,code,account,school) VALUES(?,?,?,?,1)').bind(account, name, 'mail:' + name, name),
      db.prepare('INSERT INTO student_sessions(digest,student,expires) VALUES(?,?,?)').bind(hash('student-session:' + token), account, at + 3600000),
      db.prepare("INSERT INTO enrollments(id,student,numberKey,state,note,hint,updated) VALUES(?,?,?,'approved','','suwings-auto',?)").bind(hex(), account, hex(), at),
    ])
  }
  await (await request(owner, { action: 'save', name: '모의 총회', date: '2090-03-13', place: '모의 장소',
    contact: '모의 문의처', cap: 100000, accepting: 1, funding: 1, stage: 'settle', rev: 0 })).json()
  await practice.prepare('CREATE TABLE practice_instance(id INTEGER PRIMARY KEY CHECK(id=1))').run()
  await practice.prepare('INSERT INTO practice_instance(id) VALUES(1)').run()
  await (await request(owner, { action: 'start' }, '/api/practice?role=admin')).json()
  await seed(practice, 'practice-student')
  await seed(db, 'student:recipient')

  const modern = { 'x-ride-inquiry': '1' }, summary = { ...modern, 'x-ride-summary': 'public' }
  const donorHeader = { 'x-ride-donor-notice': '1' }, modernDonor = { ...summary, ...donorHeader }
  const v2 = { 'x-ride-donor-notice': '2' }, current = { ...summary, ...v2 }
  const read = async (name, headers = modern, url) => {
    const data = await (await request({ ...actors[name], ...headers }, null, url)).json()
    assert(!data.inbox?.some(n => [id, delayId, transferId, depositId, registrationId].includes(n.id) ||
      ['receiptInquiry', 'donorReceiptNotice', 'donorTransferInquiry', 'studentDepositInquiry', 'payoutRegistrationInquiry'].includes(n.kind)), name + ' inbox')
    return data
  }
  const hidden = data => {
    assert(!('receiptInquiry' in data))
    const body = JSON.stringify(data)
    assert(!body.includes(id) && !body.includes(JSON.stringify(message).slice(1, -1)))
    assert.doesNotMatch(data.config.urgent, /후원금/)
  }
  const first = await read('recipient', summary)
  assert(first.receiptInquiry)
  const { message } = first.receiptInquiry
  assert.deepEqual(first.receiptInquiry, { id, message })
  assert.deepEqual((await read('recipient', modernDonor)).receiptInquiry, first.receiptInquiry)
  assert.match(message, /후원/)
  assert.doesNotMatch(message, /8,?500/)
  assert.equal(first.config.urgent, '')
  const old = await read('recipient', {})
  assert(!('receiptInquiry' in old))
  assert(old.config.urgentId)
  assert.match(old.config.urgent, /후원금/)
  assert.doesNotMatch(old.config.urgent, /8,?500/)
  for (const headers of [summary, modern, {}]) {
    const views = await Promise.all(['other', 'donor', 'guest', 'owner', 'anonymous'].map(name => read(name, headers)))
    views.forEach(hidden)
  }
  hidden(await read('anonymous', { ...modern, 'x-ride-summary': 'access' }))
  hidden(await read('owner', { ...modern, ...actors.recipient }, '/api/practice?role=student'))
  await db.prepare("UPDATE settings SET urgent='행사 공지', urgentId='public' WHERE id=1").run()
  assert.equal((await read('recipient')).config.urgent, '행사 공지')
  assert.deepEqual((await read('recipient')).receiptInquiry, first.receiptInquiry)
  const combined = (await read('recipient', {})).config.urgent
  assert.match(combined, /행사 공지/)
  assert.match(combined, /후원금/)
  hidden(await read('other', summary))
  await db.prepare("UPDATE settings SET urgent='', urgentId='' WHERE id=1").run()

  // A misaddressed event must not authorize either party or survive a state change.
  for (const [table, column, invalid, valid, row] of [
    ['match_events', 'student', 'student:other', 'student:recipient', id],
    ['match_events', 'donor', 'student:donor', null, id],
    ['match_events', 'amount', amount + 1, amount, id],
    ['match_events', 'ref', parent, ref, id],
    ['match_events', 'at', at - 1, at + 1, id],
    ['parts', 'state', 'hold', 'done', ref],
    ['requests', 'state', 'ready', 'done', parent],
  ]) {
    const change = value => db.prepare('UPDATE ' + table + ' SET ' + column + '=? WHERE id=?').bind(value, row).run()
    await change(invalid)
    hidden(await read('recipient'))
    hidden(await read('other'))
    await change(valid)
  }
  const snapshot = () => Promise.all(['requests', 'parts', "match_events WHERE kind='received'"]
    .map(table => db.prepare('SELECT * FROM ' + table).first()))
  const before = await snapshot()
  const acknowledge = async (name, notice = id) => (await request(actors[name], { action: 'readNotices', ids: [notice] })).json()
  await acknowledge('other')
  assert.deepEqual((await read('recipient')).receiptInquiry, first.receiptInquiry)
  await acknowledge('recipient')
  hidden(await read('recipient', summary))
  hidden(await read('recipient', {}))
  assert.equal(await db.prepare('SELECT studentRead FROM match_events WHERE id=?').bind(id).first('studentRead'), 1)
  assert.deepEqual(await snapshot(), before)
  console.log('Private receipt inquiry passed for signed-in recipient, legacy tabs, isolated summaries and read-only acknowledgement')

  await seedDonorNotice(db, 'student:donor')
  await seedDonorNotice(practice, 'practice-student')
  const schoolNotice = (await read('donor', modernDonor)).receiptInquiry
  // A verified alumni account can receive its own delay notice without a school mailbox.
  await db.batch([
    db.prepare("UPDATE student_mail SET school=0 WHERE student='student:donor'"),
    db.prepare("UPDATE enrollments SET kind='alumni',state='alumni',hint='alumni' WHERE student='student:donor'"),
    db.prepare("UPDATE settings SET urgent='행사 공지', urgentId='public' WHERE id=1"),
  ])
  const donorView = await read('donor', modernDonor)
  assert.equal(donorView.mail.school, false)
  assert.equal(donorView.mail.verified, true)
  const notice = donorView.receiptInquiry
  assert.deepEqual(notice, { id: delayId, kind: 'donorDelay', message: notice?.message })
  assert.deepEqual(schoolNotice, notice)
  for (const phrase of ['수령 확인', '추가 송금', '부정 수급']) assert(notice.message.includes(phrase))
  assert.doesNotMatch(notice.message, /8,?500/)
  assert.deepEqual((await read('donor', donorHeader)).receiptInquiry, notice)
  assert.deepEqual((await read('donor', current)).receiptInquiry, notice)
  assert.equal(donorView.config.urgent, '행사 공지')
  for (const headers of [modern, {}]) {
    const legacy = await read('donor', headers)
    assert(!legacy.receiptInquiry)
    assert.notEqual(legacy.config.urgentId, 'public')
    assert.match(legacy.config.urgent, /수령 확인/)
    assert.match(legacy.config.urgent, /행사 공지/)
  }
  const noDelay = data => {
    hidden(data)
    const body = JSON.stringify(data)
    assert(!body.includes(delayId) && !body.includes(JSON.stringify(notice.message).slice(1, -1)))
    assert.doesNotMatch(data.config.urgent, /수령 확인|추가 송금/)
  }
  for (const headers of [modernDonor, modern, {}]) {
    const views = await Promise.all(['other', 'recipient', 'guest', 'owner', 'anonymous'].map(name => read(name, headers)))
    views.forEach(noDelay)
    noDelay(await read('owner', { ...headers, ...actors.donor }))
  }
  noDelay(await read('anonymous', { ...modernDonor, 'x-ride-summary': 'access' }))
  noDelay(await read('owner', { ...modernDonor, ...actors.donor }, '/api/practice?role=student'))

  // Neither an event with the wrong recipient nor an unrelated report grants access.
  for (const [table, column, invalid, valid, row] of [
    ['match_events', 'student', 'student:other', 'student:donor', delayId],
    ['match_events', 'donor', 'student:other', null, delayId],
    ['match_events', 'ref', ref, disputeId, delayId],
    ['match_events', 'amount', amount, 0, delayId],
    ['match_events', 'at', at - 2000, at, delayId],
    ['disputes', 'role', 'student', 'donor', disputeId],
    ['disputes', 'state', 'unconfirmed', 'restored', disputeId],
    ['disputes', 'closed', 0, at - 1000, disputeId],
  ]) {
    const change = value => db.prepare('UPDATE ' + table + ' SET ' + column + '=? WHERE id=?').bind(value, row).run()
    await change(invalid)
    noDelay(await read('donor', modernDonor))
    noDelay(await read('other', modernDonor))
    await change(valid)
  }
  const originalCase = await db.prepare('SELECT * FROM disputes WHERE id=?').bind(disputeId).first()
  await acknowledge('recipient', delayId)
  assert.deepEqual((await read('donor', modernDonor)).receiptInquiry, notice)
  await acknowledge('donor', delayId)
  noDelay(await read('donor', modernDonor))
  noDelay(await read('donor', {}))
  assert.equal(await db.prepare('SELECT studentRead FROM match_events WHERE id=?').bind(delayId).first('studentRead'), 1)
  assert.deepEqual(await db.prepare('SELECT * FROM disputes WHERE id=?').bind(disputeId).first(), originalCase)
  assert.deepEqual(await snapshot(), before)
  console.log('Private donor delay notice passed for alumni, recipient isolation, old tabs, dispute validation and dismissal')

  await seedTransferInquiry(db, 'student:donor')
  await seedTransferInquiry(practice, 'practice-student')
  const transferView = await read('donor', current)
  assert.equal(transferView.mail.school, false)
  assert.equal(transferView.mail.verified, true)
  const transfer = transferView.receiptInquiry
  assert.deepEqual(transfer, { id: transferId, kind: 'donorTransfer', message: transfer?.message })
  for (const phrase of ['27,400원', '2월 1일 오전 8시 07분경', '추가 송금']) assert(transfer.message.includes(phrase), phrase)
  assert.doesNotMatch(transfer.message, /모의 미입금 신고|student:/)
  assert.deepEqual((await read('donor', v2)).receiptInquiry, transfer)
  assert.equal(transferView.config.urgent, '행사 공지')
  assert.equal(transferView.config.urgentId, 'public')
  const previous = await read('donor', modernDonor)
  assert.deepEqual(previous.receiptInquiry, { id: transferId, kind: 'donorDelay', message: previous.receiptInquiry?.message })
  assert.match(previous.receiptInquiry.message, /^후원금 송금 확인 요청/)
  assert(previous.receiptInquiry.message.includes(transfer.message))
  assert.equal(previous.config.urgent, '행사 공지')
  for (const headers of [modern, {}]) {
    const legacy = await read('donor', headers)
    assert(!legacy.receiptInquiry)
    assert.notEqual(legacy.config.urgentId, 'public')
    assert(legacy.config.urgent.includes(transfer.message))
    assert.match(legacy.config.urgent, /행사 공지/)
  }
  const noTransfer = data => {
    noDelay(data)
    const body = JSON.stringify(data)
    assert(!body.includes(transferId) && !body.includes(JSON.stringify(transfer.message).slice(1, -1)))
    assert.doesNotMatch(body, /donorTransferInquiry|후원금 송금 확인 요청|2월 1일 오전 8시 07분경/)
  }
  for (const headers of [current, modernDonor, modern, {}]) {
    const views = await Promise.all(['recipient', 'other', 'guest', 'owner', 'anonymous'].map(name => read(name, headers)))
    views.forEach(noTransfer)
    noTransfer(await read('owner', { ...headers, ...actors.donor }))
  }
  noTransfer(await read('anonymous', { ...current, 'x-ride-summary': 'access' }))
  noTransfer(await read('owner', { ...current, ...actors.donor }, '/api/practice?role=student'))

  // A private event alone cannot establish a missing deposit or a transfer.
  await db.prepare("UPDATE match_events SET id='invalid' WHERE id=?").bind(transferId).run()
  noTransfer(await read('donor', current))
  await db.prepare("UPDATE match_events SET id=? WHERE id='invalid'").bind(transferId).run()
  const setReporter = student => db.batch([
    db.prepare('UPDATE requests SET student=? WHERE id=?').bind(student, claim),
    db.prepare('UPDATE disputes SET student=? WHERE id=?').bind(student, missingId),
    db.prepare('UPDATE match_events SET student=? WHERE id=?').bind(student, sentId),
  ])
  await setReporter('student:donor')
  noTransfer(await read('donor', current))
  await setReporter('student:recipient')
  for (const [table, column, invalid, valid, row] of [
    ['match_events', 'student', 'student:other', 'student:donor', transferId],
    ['match_events', 'donor', 'student:recipient', null, transferId],
    ['match_events', 'amount', transferAmount, 0, transferId],
    ['match_events', 'ref', share, missingId, transferId],
    ['match_events', 'at', opened - 1, opened, transferId],
    ['disputes', 'role', 'donor', 'student', missingId],
    ['disputes', 'category', 'amount', 'missing', missingId],
    ['disputes', 'state', 'released', 'open', missingId],
    ['disputes', 'closed', opened + 1, 0, missingId],
    ['disputes', 'studentAnswer', 'paid', 'none', missingId],
    ['disputes', 'donorAnswer', 'issue', '', missingId],
    ['disputes', 'parent', parent, claim, missingId],
    ['disputes', 'ref', ref, share, missingId],
    ['disputes', 'amount', transferAmount + 1, transferAmount, missingId],
    ['disputes', 'donor', 'student:other', 'student:donor', missingId],
    ['parts', 'state', 'unconfirmed', 'hold', share],
    ['parts', 'donor', 'student:other', 'student:donor', share],
    ['parts', 'reportedAt', null, reportedAt, share],
    ['requests', 'student', 'student:other', 'student:recipient', claim],
    ['match_events', 'kind', 'matched', 'sent', sentId],
    ['match_events', 'ref', ref, share, sentId],
    ['match_events', 'amount', transferAmount - 1, transferAmount, sentId],
    ['match_events', 'student', 'student:other', 'student:recipient', sentId],
    ['match_events', 'donor', 'student:other', 'student:donor', sentId],
    ['match_events', 'at', reportedAt + 1, reportedAt, sentId],
  ]) {
    const change = value => db.prepare('UPDATE ' + table + ' SET ' + column + '=? WHERE id=?').bind(value, row).run()
    await change(invalid)
    noTransfer(await read('donor', current))
    if (invalid === 'student:other') noTransfer(await read('other', current))
    await change(valid)
  }
  const setReportedAt = time => db.batch([
    db.prepare('UPDATE parts SET reportedAt=? WHERE id=?').bind(time, share),
    db.prepare('UPDATE match_events SET at=? WHERE id=?').bind(time, sentId),
  ])
  for (const time of [0, opened + 1]) {
    await setReportedAt(time)
    noTransfer(await read('donor', current))
  }
  await setReportedAt(Date.parse('2024-01-31T03:29:00Z'))
  assert.match((await read('donor', current)).receiptInquiry.message, /1월 31일 오후 12시 29분경/)
  await setReportedAt(reportedAt)
  await db.prepare("UPDATE disputes SET state='review', reviewed=? WHERE id=?").bind(opened + 1, missingId).run()
  assert.deepEqual((await read('donor', current)).receiptInquiry, transfer)
  const tables = ['requests', 'parts', 'disputes', 'match_events', 'transfer_timeouts', 'reconciliation_log']
  const transferSnapshot = async () => {
    const rows = await db.batch(tables.map(table => db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid')))
    return Object.fromEntries(tables.map((table, i) => [table, rows[i].results]))
  }
  const expected = await transferSnapshot()
  await acknowledge('recipient', transferId)
  assert.deepEqual(await transferSnapshot(), expected)
  assert.deepEqual((await read('donor', current)).receiptInquiry, transfer)
  await acknowledge('donor', transferId)
  for (const headers of [current, modernDonor, {}]) {
    const dismissed = await read('donor', headers)
    noTransfer(dismissed)
    assert.equal(dismissed.config.urgent, '행사 공지')
    assert.equal(dismissed.config.urgentId, 'public')
  }
  expected.match_events.find(event => event.id === transferId).studentRead = 1
  assert.deepEqual(await transferSnapshot(), expected)
  console.log('Private donor transfer inquiry passed for verified alumni, KST, older tabs, evidence checks and read-only dismissal')

  // Reuse the held transfer. Only its student can see the new request to verify a deposit.
  for (const [store, recipient] of [[db, 'student:recipient'], [practice, 'practice-student']]) {
    await store.batch([
      store.prepare('UPDATE requests SET student=? WHERE id=?').bind(recipient, claim),
      store.prepare("UPDATE parts SET donor='student:donor' WHERE id=?").bind(share),
      store.prepare("UPDATE match_events SET student=?,donor='student:donor' WHERE id=?").bind(recipient, sentId),
      store.prepare(`UPDATE disputes SET student=?,donor='student:donor',role='donor',category='duplicate',
        detail='고생했습니다 비공개신고원문',state='review',reviewed=?,studentAnswer='',studentAt=0,donorAnswer='paid',donorAt=?
        WHERE id=?`).bind(recipient, opened + 1, opened + 2, missingId),
      store.prepare("INSERT INTO match_events(id,ref,kind,amount,at,student,donor) VALUES(?,?,'studentDepositInquiry',0,?,?,NULL)")
        .bind(depositId, missingId, opened + 3, recipient),
    ])
  }
  const deposit = (await read('recipient', modern)).receiptInquiry
  assert.deepEqual(deposit, { id: depositId, kind: 'studentDeposit', ref: share, message: deposit?.message })
  for (const phrase of ['고생했습니다', '27,400원', '신고 확인 및 답변']) assert(deposit.message.includes(phrase), phrase)
  const depositView = await read('recipient', current), legacyDeposit = await read('recipient', {})
  assert.deepEqual(depositView.receiptInquiry, deposit)
  assert.equal(depositView.config.urgent, '행사 공지')
  assert(!legacyDeposit.receiptInquiry)
  assert.match(legacyDeposit.config.urgent, /고생했습니다/)
  assert.match(legacyDeposit.config.urgent, /행사 공지/)
  assert.doesNotMatch(JSON.stringify([depositView, legacyDeposit]), /비공개신고원문/)
  const noDeposit = data => {
    assert(!data.receiptInquiry && !JSON.stringify(data).includes(depositId))
    assert.doesNotMatch(data.config.urgent, /고생했습니다|신고 확인 및 답변/)
  }
  for (const headers of [current, {}]) {
    for (const name of ['donor', 'other', 'guest', 'owner', 'anonymous']) noDeposit(await read(name, headers))
    noDeposit(await read('owner', { ...headers, ...actors.recipient }))
    noDeposit(await read('owner', { ...headers, ...actors.recipient }, '/api/practice?role=student'))
  }
  const untouched = await transferSnapshot()
  await db.prepare("UPDATE student_mail SET school=0 WHERE student='student:recipient'").run()
  noDeposit(await read('recipient', current))
  await db.prepare("UPDATE student_mail SET school=1 WHERE student='student:recipient'").run()
  for (const [table, column, invalid, valid, row] of [
    ['match_events', 'student', 'student:other', 'student:recipient', depositId],
    ['match_events', 'at', opened, opened + 3, depositId],
    ['match_events', 'kind', 'matched', 'sent', sentId],
    ['disputes', 'role', 'student', 'donor', missingId],
    ['disputes', 'category', 'other', 'duplicate', missingId],
    ['disputes', 'detail', '다른 신고', '고생했습니다 비공개신고원문', missingId],
    ['disputes', 'donorAnswer', 'issue', 'paid', missingId],
    ['disputes', 'studentAnswer', 'none', '', missingId],
    ['disputes', 'studentAt', opened + 4, 0, missingId],
    ['parts', 'state', 'sent', 'hold', share],
  ]) {
    const change = value => db.prepare('UPDATE ' + table + ' SET ' + column + '=? WHERE id=?').bind(value, row).run()
    await change(invalid)
    noDeposit(await read('recipient', current))
    if (invalid === 'student:other') noDeposit(await read('other', current))
    await change(valid)
  }
  await acknowledge('donor', depositId)
  assert.deepEqual(await transferSnapshot(), untouched)
  assert.deepEqual((await read('recipient')).receiptInquiry, deposit)
  await acknowledge('recipient', depositId)
  noDeposit(await read('recipient', current))
  noDeposit(await read('recipient', {}))
  untouched.match_events.find(event => event.id === depositId).studentRead = 1
  assert.deepEqual(await transferSnapshot(), untouched)
  console.log('Student deposit inquiry passed for private delivery, evidence, answer and receipt-safe dismissal')

  // A partial balance alone does not authorize a popup, even on an already signed-in tab.
  const application = hex(6).toUpperCase(), paidShare = 'P' + hex(6).slice(1).toUpperCase()
  const total = 18500, paid = 5200, remaining = total - paid
  await db.batch([
    db.prepare(`INSERT INTO requests(id,student,code,inbound,outbound,amount,received,state,created,changed,rev)
      VALUES(?,'student:other','mail:other',?,0,?,?,'ready',?,?,3)`).bind(application, total, total, paid, at, at),
    db.prepare(`INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev)
      VALUES(?,?,'guest:fixture',?,'done',?,?,2)`).bind(paidShare, application, paid, at, at),
  ])
  const noRegistration = data => {
    assert(!data.receiptInquiry)
    assert(!JSON.stringify(data).includes(registrationId))
    assert.doesNotMatch(data.config.urgent, /계좌/)
  }
  noRegistration(await read('other', summary))
  const invite = (store, student, target, balance) => store.prepare(`INSERT INTO match_events(id,ref,kind,amount,at,student,donor)
    VALUES(?,?,'payoutRegistrationInquiry',?,?,?,NULL)`).bind(registrationId, target, balance, at + 1, student).run()
  await invite(db, 'student:other', application, remaining)
  await invite(practice, 'practice-student', parent, amount)
  const popup = (await read('other', summary)).receiptInquiry
  assert.deepEqual(popup, { id: registrationId, kind: 'payoutRegistration', ref: application, amount: remaining, message: popup?.message })
  assert.match(popup.message, /계좌/)
  assert.match(popup.message, /등록/)
  assert.doesNotMatch(popup.message, /student:|guest:|@/)
  for (const headers of [modern, current, { ...modern, 'x-ride-summary': 'access' }]) {
    const view = await read('other', headers)
    assert.deepEqual(view.receiptInquiry, popup)
    assert.equal(view.config.urgent, '행사 공지')
  }
  const oldTab = await read('other', {})
  assert(!oldTab.receiptInquiry)
  assert.match(oldTab.config.urgent, /계좌/)
  assert.match(oldTab.config.urgent, /행사 공지/)
  assert.notEqual(oldTab.config.urgentId, 'public')
  for (const headers of [current, {}]) {
    for (const name of ['recipient', 'donor', 'guest', 'owner', 'anonymous']) noRegistration(await read(name, headers))
    noRegistration(await read('owner', { ...headers, ...actors.other }))
    noRegistration(await read('owner', { ...headers, ...actors.other }, '/api/practice?role=student'))
  }
  noRegistration(await read('anonymous', { ...modern, 'x-ride-summary': 'access' }))

  // The event must still match the exact actionable request when polled.
  for (const [table, column, invalid, valid, row] of [
    ['match_events', 'student', 'student:recipient', 'student:other', registrationId],
    ['match_events', 'donor', 'student:recipient', null, registrationId],
    ['match_events', 'ref', parent, application, registrationId],
    ['match_events', 'at', at - 1, at + 1, registrationId],
    ['match_events', 'amount', total, remaining, registrationId],
    ['parts', 'amount', paid + 1, paid, paidShare],
    ['parts', 'state', 'hold', 'done', paidShare],
    ['requests', 'state', 'cancelled', 'ready', application],
    ['settings', 'funding', 0, 1, 1],
  ]) {
    const change = value => db.prepare('UPDATE ' + table + ' SET ' + column + '=? WHERE id=?').bind(value, row).run()
    await change(invalid)
    noRegistration(await read('other', current))
    noRegistration(await read('other', {}))
    if (invalid === 'student:recipient') noRegistration(await read('recipient'))
    await change(valid)
  }
  await db.prepare("UPDATE student_mail SET school=0 WHERE student='student:other'").run()
  noRegistration(await read('other'))
  await db.prepare("UPDATE student_mail SET school=1 WHERE student='student:other'").run()
  await db.prepare("UPDATE enrollments SET hint='legacy' WHERE student='student:other'").run()
  noRegistration(await read('other'))
  await db.prepare("UPDATE enrollments SET hint='suwings-auto' WHERE student='student:other'").run()
  const flag = hex(16)
  await db.prepare(`INSERT INTO match_events(id,ref,kind,amount,at,student)
    VALUES(?,?,'confirmationEnabled',0,?,'student:other')`).bind(flag, application, at).run()
  noRegistration(await read('other'))
  await db.prepare('DELETE FROM match_events WHERE id=?').bind(flag).run()
  const payoutSnapshot = await transferSnapshot()
  await acknowledge('recipient', registrationId)
  assert.deepEqual((await read('other', current)).receiptInquiry, popup)
  await acknowledge('other', registrationId)
  noRegistration(await read('other', current))
  noRegistration(await read('other', {}))
  payoutSnapshot.match_events.find(event => event.id === registrationId).studentRead = 1
  assert.deepEqual(await transferSnapshot(), payoutSnapshot)

  // A student who registers without dismissing the popup should never see it after revocation.
  await db.prepare('UPDATE match_events SET studentRead=0 WHERE id=?').bind(registrationId).run()
  assert.deepEqual((await read('other')).receiptInquiry, popup)
  const payout = { ...require('./payout-fixture.cjs'), version: 'balance-v1' }
  await (await request(actors.other, { action: 'registerPayout', id: application, rev: 3, payout })).json()
  const registered = await read('other')
  noRegistration(registered)
  const ownClaim = registered.mine.find(item => item.id === application)
  assert(ownClaim.payoutRegistered)
  await (await request(actors.other, { action: 'removePayout', id: application, rev: ownClaim.rev })).json()
  noRegistration(await read('other'))
  assert.equal(await db.prepare('SELECT studentRead FROM match_events WHERE id=?').bind(registrationId).first('studentRead'), 1)
  console.log('Payout registration inquiry passed for live tabs, private scope, changing eligibility, dismissal and registration')
}
run().finally(() => mf.dispose()).catch(error => { console.error(error); process.exitCode = 1 })

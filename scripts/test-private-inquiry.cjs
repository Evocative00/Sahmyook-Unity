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
  const read = async (name, headers = modern, url) => {
    const data = await (await request({ ...actors[name], ...headers }, null, url)).json()
    assert(!data.inbox?.some(n => n.id === id || n.kind === 'receiptInquiry'), name + ' inbox')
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
  const acknowledge = async name => (await request(actors[name], { action: 'readNotices', ids: [id] })).json()
  await acknowledge('other')
  assert.deepEqual((await read('recipient')).receiptInquiry, first.receiptInquiry)
  await acknowledge('recipient')
  hidden(await read('recipient', summary))
  hidden(await read('recipient', {}))
  assert.equal(await db.prepare('SELECT studentRead FROM match_events WHERE id=?').bind(id).first('studentRead'), 1)
  assert.deepEqual(await snapshot(), before)
  console.log('Private receipt inquiry passed for signed-in recipient, legacy tabs, isolated summaries and read-only acknowledgement')
}
run().finally(() => mf.dispose()).catch(error => { console.error(error); process.exitCode = 1 })

// Standalone Worker only. Random fixtures, in-memory D1, no Sites proxy, R2 or network.
const assert = require('node:assert/strict')
const { createHash, randomBytes, hkdfSync, createHmac } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Miniflare, Response: MockResponse } = require('miniflare')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const files = fs.readdirSync(dist, { recursive: true }).filter(f => f !== 'index.js' && f.endsWith('.js'))
const hex = (n = 32) => randomBytes(n).toString('hex')
const digest = (value, format = 'hex') => createHash('sha256').update(value).digest(format)
const origin = 'https://owner.test'
const consoleView = { 'x-ride-console': '1' }

async function exercise(configured) {
  const key = hex()
  const mailKey = hex()
  let outbound = 0
  const notices=[]
  // Run scheduled events in memory. This module is never deployed.
  const tick={type:'ESModule',path:path.join(dist,'test-owner-clock.js'),contents:`
    import worker from './index.js'
    export default {async fetch(req,env,ctx){
      if(new URL(req.url).pathname!=='/local-tick')return worker.fetch(req,env,ctx)
      await worker.scheduled({cron:'*/5 * * * *',scheduledTime:Date.now()},env,ctx)
      return new Response(null,{status:204})
    }}`}
  const mf = new Miniflare({
    cf:false,
    compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
    modulesRoot: dist,
    modules: [tick,...['index.js', ...files].map(file => ({ type: 'ESModule', path: path.join(dist, file) }))],
    d1Databases: ['DB'], d1Persist: false,
    bindings: {
      FREE_PROOFS: '1', MAIL_KEY: mailKey, PAYMENT_KEY: hex(),
      SCHOOL_MAIL_MODE:'school', FIREBASE_PROJECT_ID:'demo-school', RESEND_API_KEY:'fixture',
      FIREBASE_MAIL_SERVICE: JSON.stringify({
        project_id:'demo-school',client_email:'sudonghaeng-auth-mail@demo-school.iam.gserviceaccount.com',
        private_key_id:hex(20),private_key:'-----BEGIN PRIVATE KEY-----fixture',
      }),
      ...(configured ? { OWNER_KEY_HASH: digest(key) } : {}),
    },
    outboundService: async req => {
      if(req.url==='https://api.resend.com/emails'&&req.method==='POST'){
        notices.push(await req.json())
        return new MockResponse('{}',{status:200})
      }
      outbound++; throw Error('Unexpected outbound request')
    },
  })
  async function request(url, headers = {}, body, status = 200) {
    const res = await mf.dispatchFetch(origin + url, {
      headers: { ...(body ? { origin, 'content-type': 'application/json', 'x-ride': '1' } : {}), ...headers },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    })
    assert.equal(res.status, status, url + ' ' + (body?.action || 'GET') + ' ' + res.status)
    assert.match(res.headers.get('cache-control') || '', /no-store/)
    return res
  }
  const api = async (...args) => (await request('/api', ...args)).json()
  async function adminPage(headers, signedIn, path = '/admin') {
    const res = await request(path, headers)
    assert.equal(res.headers.get('x-admin-shell'), '1')
    assert.match(res.headers.get('content-type') || '', /^text\/html\b/i)
    assert.match(res.headers.get('cache-control') || '', /private/)
    assert.equal(res.headers.get('x-frame-options'), 'DENY')
    assert.match(res.headers.get('content-security-policy') || '', /frame-ancestors 'none'/)
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer')
    assert.equal(res.headers.get('set-cookie'), null)
    const html = await res.text()
    assert.equal(html.includes('data-owner-login="true"'), !signedIn)
    assert.equal(html.includes('data-owner-console="true"'), signedIn)
    assert.equal(html.includes('id="owner-key"'), !signedIn)
    assert(!html.includes('data-owner-practice="true"'))
    assert.match(html, /<script[^>]+src="\/_next\/static\//)
    assert.doesNotMatch(html, /href="tel:112"/, '운영자 화면에는 긴급 전화 링크를 표시하지 않음')
    assert(!html.includes(key) && !html.includes(digest(key)))
    if (headers.cookie) assert(!html.includes(headers.cookie.split('=')[1]))
    const head = await mf.dispatchFetch(origin + path, { method: 'HEAD', headers })
    assert.equal(head.status, 200)
    for (const name of ['x-admin-shell', 'content-type', 'cache-control', 'x-frame-options']) {
      assert.equal(head.headers.get(name), res.headers.get(name), name)
    }
    assert.equal(await head.text(), '')
  }
  async function deniedLogin(headers, value, status) {
    const res = await request('/owner', headers, { action: 'login', key: value }, status)
    assert.equal(res.headers.get('set-cookie'), null)
    assert((await res.json()).error)
  }
  try {
    const db = await mf.getD1Database('DB')
    const migrations = path.join(root, 'drizzle')
    for (const file of fs.readdirSync(migrations).filter(f => f.endsWith('.sql')).sort()) {
      for (const sql of fs.readFileSync(path.join(migrations, file), 'utf8').split('--> statement-breakpoint')) {
        if (sql.trim()) await db.prepare(sql.trim()).run()
      }
    }
    const home = await mf.dispatchFetch(origin + '/')
    assert.equal(home.status, 200)
    assert.equal(home.headers.get('x-admin-shell'), null)
    assert.equal(home.headers.get('x-public-shell'), '1')
    assert.match(home.headers.get('cache-control'), /no-store/)
    const publicHtml = await home.text()
    assert.doesNotMatch(publicHtml, /href="tel:112"/, '홈 상단에는 긴급 전화 링크를 표시하지 않음')
    assert.match(publicHtml, /public-header/)
    assert.doesNotMatch(publicHtml, /data-owner-/)
    const head = await mf.dispatchFetch(origin + '/', { method: 'HEAD' })
    assert.equal(head.headers.get('x-public-shell'), '1')
    assert.equal(await head.text(), '')
    const access = { 'x-ride-summary': 'access' }
    const brief = await api(access)
    assert.deepEqual(Object.keys(brief).sort(), ['accessOnly', 'config', 'mail', 'serverNow'])
    assert.equal(brief.accessOnly, true)
    assert.equal(brief.mail.verified, false)
    assert.deepEqual(brief.mail, (await api({})).mail)
    assert.equal((await api({...access, 'x-ride-receipt': hex(20)})).accessOnly, undefined)
    await request('/api', {...access, 'x-ride-session': hex()}, undefined, 401)
    await adminPage({}, false)
    await adminPage({ ...consoleView, 'oai-authenticated-user-id': 'test', 'oai-authenticated-user-email': 'admin@example.test',
      cookie: '__Host-syu-owner=' + hex() }, false, '/admin?expired=1')
    assert.equal((await api(consoleView)).admin, false)
    const revoke = { action: 'revoke', code: hex(6).toUpperCase() }
    await db.prepare('INSERT INTO tickets(code,issued) VALUES(?,?)').bind(revoke.code, Date.now()).run()
    await api(consoleView, revoke, 403)
    if (!configured) {
      await deniedLogin({}, key, 503)
      assert.equal(outbound, 0)
      console.log('독립 서버 · 운영자 키 미설정 시 로그인과 운영 작업 차단')
      return
    }
    await deniedLogin({ origin: 'https://other.test' }, key, 403)
    await deniedLogin({}, hex(), 401)

    const login = await request('/owner', {}, { action: 'login', key })
    assert.equal((await login.json()).ok, true)
    const cookie = login.headers.get('set-cookie') || ''
    for (const pattern of [/^__Host-syu-owner=[^;]+;/, /;\s*Secure\b/i, /;\s*HttpOnly\b/i,
      /;\s*SameSite=Strict\b/i, /;\s*Path=\/(?:;|$)/i, /;\s*Max-Age=[1-9]\d*/i]) {
      assert(pattern.test(cookie), 'Missing cookie attribute ' + pattern)
    }
    assert(!/;\s*Domain=/i.test(cookie) && !cookie.includes(key))
    const session = { cookie: cookie.split(';')[0] }
    const owner = { ...session, ...consoleView }
    assert.equal((await api({...owner, ...access})).accessOnly, undefined)
    const publicForOwner = await request('/?source=test', session)
    assert.equal(await publicForOwner.text(), publicHtml)
    await adminPage(session, true)
    // A session must not leak the console shell to the next anonymous request.
    await adminPage({}, false)
    for (const name of ['rsc', 'next-action', 'next-router-prefetch']) {
      const route = await mf.dispatchFetch(origin + '/admin', { headers: { [name]: '1' } })
      assert.equal(route.headers.get('x-admin-shell'), null, name)
      await route.arrayBuffer()
    }
    const initial = await api(owner)
    assert.equal(initial.admin, true)
    assert.equal(initial.config.accepting + initial.config.funding, 0)
    assert.equal(initial.mail.open, false)
    assert.deepEqual(initial.reconciliationLog, [])
    assert.equal((await api(session)).admin, false)
    await api(session, revoke, 403)
    await api(owner, revoke)
    assert.equal((await api(session)).reconciliationLog, undefined)
    await checkProofs(db, request, api, owner, session, initial.config.rev)
    await checkMailCapacity(db, api, owner, session, mailKey)
    await checkHealth(db,api,owner,session,notices,async()=>{
      const res=await mf.dispatchFetch(origin+'/local-tick')
      assert.equal(res.status,204)
    })

    const logout = await request('/owner', session, { action: 'logout' })
    assert.equal((await logout.json()).ok, true)
    assert.match(logout.headers.get('set-cookie') || '', /;\s*Max-Age=0\b/i)
    // Replay the prior cookie to verify server-side invalidation, even if a browser retains it.
    await adminPage(session, false)
    assert.equal((await api(owner)).admin, false)
    await api(owner, revoke, 403)
    const again=await request('/owner', {}, {action:'login',key})
    const renewed={...consoleView,cookie:again.headers.get('set-cookie').split(';')[0]}
    assert.notEqual(renewed.cookie,session.cookie)
    assert.equal((await api(renewed)).admin,true)
    await db.prepare('UPDATE owner_sessions SET expires=0').run()
    await adminPage(renewed,false)
    await api(renewed,revoke,403)
    assert.equal(outbound, 0)
    console.log('독립 서버 · 인증, 출처, 세션 쿠키, 운영자 전용 조회와 로그아웃 후 접근 차단 통과')
  } finally { await mf.dispose() }
}

async function checkHealth(db,api,owner,session,notices,tick){
  assert.equal((await api()).health,undefined)
  assert.equal((await api(session)).health,undefined)
  assert.equal((await api(consoleView)).health,undefined)
  const change={action:'healthMail',consent:true,address:'operator@example.test'}
  await api(consoleView,change,401)
  await api(owner,{...change,consent:false},403)
  await api(owner,{...change,address:'no-address'},400)
  const t=Date.now(),start=t-t%300000
  await db.prepare('INSERT INTO auth_mail_quota VALUES(?,1,?)').bind('ops:v1:'+start+':limits',t+3600000).run()
  await tick()
  assert.equal(notices.length,0)
  await api(owner,change)
  await api(owner,{action:'alertSave',consent:true,url:''})
  const data=await api(owner)
  assert.equal(data.health.mailEnabled,true)
  assert.equal(data.health.chart.reduce((n,c)=>n+c.limits,0),1)
  assert(!JSON.stringify(data).includes(change.address))
  assert(!(await db.prepare('SELECT hook FROM alerts WHERE id=2').first('hook')).includes(change.address))
  await Promise.all([tick(),tick()])
  assert.equal(notices.length,1)
  assert.deepEqual(notices[0].to,[change.address])
  assert.match(notices[0].text,/1102/)
  assert((await api(owner)).health.lastMail>=t)
  await api(owner,{...change,address:''})
  await tick()
  assert.equal(notices.length,1)
  assert.equal((await api(owner)).health.mailEnabled,false)
  console.log('운영자 전용 서버 상태, 예약 점검·수신 동의·주소 암호화·중복 경보 방지·해제 확인')
}

async function checkMailCapacity(db, api, owner, session, mailKey) {
  const usage = async () => (await api(owner)).mail.manager.capacity
  const before = await usage()
  assert.deepEqual([before.limit,before.used,before.until,before.pausedUntil],[90,0,0,0])
  assert.deepEqual(before.matchMail,{used:0,limit:5,accepted:0,failed:0,skipped:0,paused:false})
  assert.equal(before.resetAt % 86400000,0)
  assert.equal((await api(session)).mail.manager, undefined)
  const set = {action:'mailCapacity',previousLimit:90,previousUntil:0,limit:1500,days:30}
  await api(consoleView,set,401)
  await api(session,set,401)
  for (const invalid of [{limit:1501},{days:0},{days:31},{days:'30'},{limit:90}]) {
    await api(owner,{...set,...invalid},400)
  }
  const digestKey=hkdfSync('sha256',Buffer.from(mailKey,'hex'),'samyook-mail-v1','digest',32)
  const hash=v=>createHmac('sha256',digestKey).update('address:'+v).digest('base64')
  const insert=db.prepare('INSERT INTO auth_mail_quota(bucket,hits,expires) VALUES(?,?,?)')
  const pause=Date.now()+180000
  await db.batch([insert.bind(hash('pilot:school-total'),91,before.resetAt),
                  insert.bind(hash('resend-backoff'),1,pause)])
  await api(owner,set)
  await api(owner,set,409)
  const raised=await usage()
  const paused={...before,used:91,signupUsed:91,pausedUntil:pause,matchMail:{...before.matchMail,paused:true}}
  assert.deepEqual(raised,{...paused,signupLimit:1350,limit:1500,until:before.resetAt+29*86400000,matchMail:{...paused.matchMail,limit:300}})
  await api(owner,{...set,previousLimit:raised.limit,previousUntil:raised.until,limit:90,days:0})
  assert.deepEqual(await usage(),paused)
  await api(owner,{...set,days:1})
  assert.equal((await usage()).until,before.resetAt)
  await db.prepare("UPDATE auth_mail_quota SET expires=1 WHERE bucket='school-limit-v1'").run()
  assert.deepEqual(await usage(),paused)
  const stop={action:'mailPause',paused:true,previousRevision:0}
  await api(session,stop,401)
  await api(consoleView,stop,401)
  await api(owner,{...stop,paused:'true'},400)
  await api(owner,{...stop,previousRevision:-1},400)
  await api(owner,stop)
  await api(owner,stop,409)
  const stopped=await usage()
  assert.equal(stopped.manualPaused,true)
  assert.equal(stopped.pauseRevision,1)
  await api(owner,{...stop,paused:false,previousRevision:1})
  await api(owner,stop,409)
  assert.deepEqual(await usage(),{...stopped,manualPaused:false,pauseRevision:2})
  console.log('인증번호 중지·재개 권한, 중복 변경 방지와 제공자 대기 유지 확인')
  console.log('운영자만 임시 한도 조절, 오래된 변경 거부, 사용량·공통 대기 보존, 무료 한도 복귀 확인')
}

async function checkProofs(db, request, api, owner, session, rev) {
  // Seed just one verified, short-lived school session. Firebase itself is covered in test-accounts.
  const token = hex()
  const student = { 'x-ride-session': token }
  await db.batch([
    db.prepare('INSERT INTO mail_service(id,secret,enabled,rev) VALUES(1,?,1,1)')
      .bind(['firebase-v1:demo-school:AI', 'za', 'f'.repeat(35)].join('')),
    db.prepare("INSERT INTO student_mail(student,address,code,account) VALUES('student:demo','demo','mail:demo','demo')"),
    db.prepare("INSERT INTO student_sessions(digest,student,expires) VALUES(?,'student:demo',?)")
      .bind(digest('student-session:' + token, 'base64'), Date.now() + 600000),
  ])
  await api(owner, {
    action: 'save', name: '독립 서버 연습', date: '2090-03-13', place: '강당', contact: '모의 문의처',
    cap: 8000, requireCode: 1, accepting: 1, funding: 0, stage: 'event', rev,
  })
  const current = await api(student)
  assert.equal(current.mail.verified, true)
  assert.equal(current.admin, false)
  const statuses = { automatic: 0, manual: 0, unsubmitted: 0, studentPending: 0, alumniPending: 0, rejected: 0, legacy: 0 }
  assert.deepEqual((await api(owner)).enrollment.breakdown, { ...statuses, unsubmitted: 1 })
  const chunks = () => db.prepare('SELECT COUNT(*) n FROM proof_chunks').first('n')
  const jpeg = size => {
    const buf = randomBytes(size)
    buf.writeUInt16BE(0xffd8)
    buf.writeUInt16BE(0xffd9, size - 2)
    return buf
  }
  const photo = data => 'data:image/jpeg;base64,' + data.toString('base64')
  async function checkImage(query, data) {
    const url = '/api?' + query
    for (const headers of [consoleView, student]) await (await request(url, headers, null, 403)).json()
    // The browser's img element sends the cookie without the console header.
    const response = await request(url, session)
    const bytes = Buffer.from(await response.arrayBuffer())
    if(query.startsWith('evidence=')){
      assert.equal(response.headers.get('content-type'), 'image/png')
      assert.equal(bytes.readUInt32BE(16),320)
      assert.equal(bytes.readUInt32BE(20),224)
      const rows = require('node:zlib').inflateSync(bytes.subarray(41,41+bytes.readUInt32BE(33)))
      for(let i=0;i<224;i++)assert(rows.subarray(i*321+1,i*321+321).equals(data.subarray(i*320,i*320+320)))
    }else{
      assert.equal(response.headers.get('content-type'), 'image/jpeg')
      assert(bytes.equals(data))
    }
  }
  const number = '2023987654', image = require('./suwings-fixture.cjs').fixture(number,'unclear')
  assert.match(current.config.urgent,/학적 증빙 제출/)
  await api(student, { action: 'enroll', number, consent: true, hint: 'manual', image: 'data:image/jpeg;base64,/9j/2Q==' }, 400)
  assert.equal(await chunks(),0)
  assert.equal(await db.prepare('SELECT COUNT(*) n FROM enrollments').first('n'),0)
  const updated = await api({ ...student, 'x-ride-enrollment': 'suwings-v1' })
  assert.equal(updated.mail.verified,true)
  assert.equal(updated.config.urgent,'')
  const submission = { action: 'enroll', format: updated.enrollment.format, consent: true, suwings: image.toString('base64'), number, reason: 'labels' }
  // Quota failure must roll back the review count as well as the enrollment and image.
  await db.prepare("INSERT INTO proof_chunks(path,seq,bytes,content) VALUES('full',0,?,X'00')").bind(256 * 1024 * 1024).run()
  await api(student, submission, 503)
  assert.equal(await db.prepare('SELECT COUNT(*) n FROM enrollments').first('n'), 0)
  assert.deepEqual((await api(owner)).enrollment.reviewReasons, {})
  await db.prepare("DELETE FROM proof_chunks WHERE path='full'").run()
  await api(student, submission)
  await api(student, submission, 409)
  const pending = (await api(owner)).enrollment
  assert.deepEqual(pending.breakdown, { ...statuses, studentPending: 1 })
  assert.deepEqual(pending.reviewReasons, { status: 1 })
  assert.equal(pending.queue.length, 1)
  const [{ id: evidence, reason }] = pending.queue
  assert.equal(reason, 'status')
  for (const headers of [session, consoleView, student, { ...student, ...consoleView }]) {
    const { enrollment } = await api(headers)
    for (const field of ['queue', 'approvedStudents', 'approvedAlumni', 'breakdown', 'reviewReasons', 'reason']) {
      assert.equal(Object.hasOwn(enrollment, field), false, 'Operator-only enrollment field: ' + field)
    }
    assert(!enrollment.note)
  }
  assert.equal(await chunks(),1)
  await checkImage('evidence=' + evidence, image)
  await api(owner, { action: 'enrollApprove', id: evidence, number, academicStatus: '휴학' }, 400)
  await api(owner, { action: 'enrollApprove', id: evidence, number, academicStatus: '재학' })
  assert.equal(await chunks(), 0)
  const approved = (await api(student)).enrollment
  assert.equal(approved.state, 'approved')
  assert.equal(approved.note, '')
  assert.equal(await db.prepare('SELECT note FROM enrollments WHERE id=?').bind(evidence).first('note'), '')
  const reviewed = (await api(owner)).enrollment
  assert.deepEqual(reviewed.queue, [])
  assert.deepEqual(reviewed.breakdown, { ...statuses, manual: 1 })
  assert.deepEqual(reviewed.reviewReasons, { status: 1 })
  // A stale image reference after approval can only be queued for cleanup.
  await db.prepare("UPDATE enrollments SET image='d1/enrollment/removed.png' WHERE id=?").bind(evidence).run()
  const [cleanup] = (await api(owner)).enrollment.queue
  assert.equal(cleanup.state, 'approved')
  assert.equal(cleanup.reason, undefined)
  await api(owner, { action: 'enrollClean', id: evidence })
  assert.deepEqual((await api(owner)).enrollment.reviewReasons, { status: 1 })

  const photos = [jpeg(192 * 1024 + 1), jpeg(8192)]
  const bill = {
    action: 'apply', configRev: current.config.rev, consent: true, payout: require('./payout-fixture.cjs'),
    inbound: 2000, outbound: 3500, photos: photos.map(photo),
    receipts: photos.map(() => ({ kind: 'other' })),
  }
  // Simulate 200 KiB remaining without allocating 256 MiB. The second file crosses the quota.
  await db.prepare("INSERT INTO proof_chunks(path,seq,bytes,content) VALUES('fixture',0,?,X'00')")
    .bind(256 * 1024 * 1024 - 200 * 1024).run()
  await api(student, bill, 503)
  assert.equal(await chunks(), 1)
  assert.equal(await db.prepare('SELECT COUNT(*) n FROM requests').first('n'), 0)
  await db.prepare("DELETE FROM proof_chunks WHERE path='fixture'").run()

  const { id } = await api(student, bill)
  const row = (await api(owner)).queue[0]
  assert.equal(row.id, id)
  assert.equal(row.proof, 2)
  assert.deepEqual(row.receipts, bill.receipts)
  assert.equal(row.byMail, true)
  assert.deepEqual((await api(session)).queue, [])
  for (const [n, data] of photos.entries()) await checkImage('proof=' + id + '&n=' + n, data)
  const count = await chunks()
  await api(owner, { action: 'issue', count: 1 }, 403)
  const code = hex(6).toUpperCase()
  await db.prepare('INSERT INTO tickets(code,issued) VALUES(?,?)').bind(code, Date.now()).run()
  await api({ 'x-ride-receipt': hex(20) }, { ...bill, code }, 403)
  assert.equal(await chunks(), count)
  // Legacy two-photo requests don't specify how the direction totals split.
  const approval = { action: 'approve', id, rev: row.rev, riskConfirmed: true }
  assert(row.safetyHold && row.reviewToken && row.receiptAmounts.every(item => item.unverified))
  await api(owner, approval, 409)
  assert.equal(await chunks(), count)
  await api(owner, { ...approval, fraudReview: {
    token: row.reviewToken, independent: true, reason: '두 영수증과 방향별 실결제액 대조 완료',
  } })
  assert.equal(await chunks(), 0)
  await (await request('/api?proof=' + id, session, null, 404)).json()
  console.log('D1 전용 · 수윙스 검토 이미지와 영수증 일치, 권한, 저장 한도 초과 롤백, 미인증 신청 차단과 심사 후 삭제 통과')
}

exercise(false).then(() => exercise(true)).catch(error => { console.error(error); process.exitCode = 1 })

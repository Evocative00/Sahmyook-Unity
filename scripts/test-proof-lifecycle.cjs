// Run after build. All bindings, identities, images and scheduled events are local to this test.
const assert = require('node:assert/strict')
const { createHash, randomBytes, randomUUID } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
if (process.platform === 'win32') {
  // workerd needs a writable temp directory for its disposable SQLite files.
  const scratch = path.join(root, 'work', 'proof-lifecycle')
  fs.mkdirSync(scratch, { recursive: true })
  process.env.TMP = process.env.TEMP = scratch
}
const { Miniflare, Response: LocalResponse } = require('miniflare')
const { fixture } = require('./suwings-fixture.cjs')
const payout = require('./payout-fixture.cjs')

const dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const origin = 'https://proof.test'
const hex = () => randomBytes(32).toString('hex')
const jpeg = size => {
  const data = randomBytes(size)
  data.writeUInt16BE(0xffd8)
  data.writeUInt16BE(0xffd9, size - 2)
  return data
}
const photo = data => 'data:image/jpeg;base64,' + data.toString('base64')
const bill = (...photos) => ({
  action: 'apply', configRev: 1, inbound: 1800, outbound: 0, consent: true, payout, photos: photos.map(photo),
  receipts: photos.map(() => ({ kind: 'other' })),
})
const enrollment = number => ({
  action: 'enroll', consent: true, number, suwings: fixture(number, 'unclear').toString('base64'),
})

// This extra Worker module exists in memory only. Change storage per request without
// resetting D1 or adding a failure switch to production code.
const harness = `
  import worker from './index.js'
  import { withEnv } from 'cloudflare:workers'
  export default {
    async fetch(request, env, ctx) {
      const url = new URL(request.url)
      if (url.pathname === '/tick') {
        const jobs = []
        const event = { scheduledTime: Number(url.searchParams.get('at')), cron: '17 * * * *' }
        await worker.scheduled(event, env, { waitUntil(job) { jobs.push(job) } })
        await Promise.all(jobs)
        return new Response(null, { status: 204 })
      }
      const mode = request.headers.get('x-test-storage')
      if (!mode) return worker.fetch(request, env, ctx)
      const local = { ...env }, bucket = env.BUCKET
      if (mode === 'legacy') delete local.BUCKET
      else if (mode === 'lost-commit') {
        local.DB = {
          prepare: env.DB.prepare.bind(env.DB),
          async batch(statements) {
            await env.DB.batch(statements)
            throw Error('simulated lost D1 response')
          },
        }
      } else {
        if (mode === 'r2-only') delete local.FREE_PROOFS
        let puts = 0
        local.BUCKET = {
          get: bucket.get.bind(bucket),
          async put(...args) {
            if (++puts === 2) {
              if (mode === 'lost-put') await bucket.put(...args)
              throw Error('simulated upload failure')
            }
            return bucket.put(...args)
          },
          async delete(...args) {
            if (mode === 'delete' || mode === 'lost-put') throw Error('simulated delete failure')
            return bucket.delete(...args)
          },
        }
      }
      return withEnv(local, () => worker.fetch(request, local, ctx))
    },
  }
`

const project = 'demo-school'
const email = uid => uid + (uid === 'alumni' ? '@example.test' : '@syuin.ac.kr')
const login = uid => {
  const now = Math.floor(Date.now() / 1000)
  const payload = { aud: project, iss: 'https://securetoken.google.com/' + project, sub: uid,
    email: email(uid), exp: now + 3600, auth_time: now, firebase: { sign_in_provider: 'password' } }
  return { action: 'mailConfirm', consent: true, kind: uid === 'alumni' ? 'alumni' : 'student',
    idToken: 'test.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.signature' }
}
async function mockFirebase(request) {
  const url = new URL(request.url)
  assert.equal(url.origin, 'https://identitytoolkit.googleapis.com')
  if (url.pathname === '/v1/projects') return LocalResponse.json({ projectId: project })
  assert.equal(url.pathname, '/v1/accounts:lookup')
  const { idToken } = await request.json()
  const uid = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url')).sub
  return LocalResponse.json({ users: [{ localId: uid, email: email(uid), emailVerified: true }] })
}

async function main() {
  const key = hex()
  const files = fs.readdirSync(dist, { recursive: true }).filter(f => f.endsWith('.js'))
  const mf = new Miniflare({
    compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
    modulesRoot: dist,
    modules: [{ type: 'ESModule', path: path.join(dist, 'harness.js'), contents: harness },
      ...files.map(file => ({ type: 'ESModule', path: path.join(dist, file) }))],
    d1Databases: ['DB'], d1Persist: false, r2Buckets: ['BUCKET'], r2Persist: false,
    bindings: { FREE_PROOFS: '1', OWNER_KEY_HASH: createHash('sha256').update(key).digest('hex'),
      MAIL_KEY: hex(), PAYMENT_KEY: hex(), FIREBASE_PROJECT_ID: project,
      FIREBASE_WEB_KEY: ['AI', 'za', 'f'.repeat(35)].join('') },
    outboundService: mockFirebase,
  })
  async function request(url, headers, body, status = 200) {
    const res = await mf.dispatchFetch(origin + url, {
      headers: { ...headers, ...(body && { origin, 'x-ride': '1', 'content-type': 'application/json' }) },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    })
    if (res.status !== status) assert.fail([url, body?.action, status, res.status, await res.text()].join(' '))
    assert.match(res.headers.get('cache-control') || '', /no-store/)
    return res
  }
  const api = async (...args) => (await request('/api', ...args)).json()
  const signup = async uid => ({ 'x-ride-session': (await api({}, login(uid))).session })
  const tick = async hours => {
    const res = await mf.dispatchFetch(origin + '/tick?at=' + (Date.now() + hours * 3600000))
    assert.equal(res.status, 204, await res.text())
  }
  try {
    const db = await mf.getD1Database('DB')
    const bucket = await mf.getR2Bucket('BUCKET')
    const dir = path.join(root, 'drizzle')
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
      const sql = fs.readFileSync(path.join(dir, file), 'utf8').split('--> statement-breakpoint')
      await db.batch(sql.map(s => s.trim()).filter(Boolean).map(s => db.prepare(s)))
    }
    const chunks = () => db.prepare('SELECT COUNT(*) n FROM proof_chunks').first('n')
    const claim = id => db.prepare('SELECT state,proof FROM requests WHERE id=?').bind(id).first()
    const evidence = id => db.prepare('SELECT state,image FROM enrollments WHERE id=?').bind(id).first()
    const objects = async () => (await bucket.list()).objects.map(o => o.key).filter(k => !k.startsWith('maintenance/')).sort()
    const signedIn = await request('/owner', {}, { action: 'login', key })
    const session = { cookie: signedIn.headers.get('set-cookie').split(';')[0] }
    const owner = { ...session, 'x-ride-console': '1' }
    const { mail } = await api(owner)
    assert.equal(mail.open, false)
    await api({}, login('student'), 403)
    await api(owner, { action: 'mailToggle', open: true, rev: mail.manager.rev })
    await api(owner, { action: 'save', name: '모의 행사', date: '2090-03-13', place: '학교', contact: '문의',
      cap: 30000, accepting: 1, funding: 0, stage: 'event', rev: 0 })
    const student = await signup('student')
    const legacy = { ...student, 'x-test-storage': 'legacy' }
    const queue = async () => (await api(owner)).enrollment.queue
    const retry = { action: 'retryProofCleanup' }
    for (const headers of [{}, student, session, { ...student, 'x-ride-console': '1' }]) {
      assert.equal((await api(headers)).proofStorage, undefined)
      await api(headers, retry, headers['x-ride-session'] ? 403 : 401)
    }
    async function checkImage(query, expected, type = 'image/jpeg') {
      for (const headers of [{}, student, { 'x-ride-console': '1' }]) {
        const denied = await request('/api?' + query, headers, null, 403)
        assert((await denied.json()).error)
      }
      const res = await request('/api?' + query, session)
      assert.equal(res.headers.get('content-type'), type)
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
      assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-origin')
      assert.match(res.headers.get('content-security-policy') || '', /sandbox/)
      const bytes = Buffer.from(await res.arrayBuffer())
      if (expected) assert(bytes.equals(expected))
      else assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    }
    async function hidden(query) {
      assert((await (await request('/api?' + query, session, null, 404)).json()).error)
    }

    // Pending D1 pictures created before the switch must remain private and reviewable.
    const first = enrollment('2023987654')
    await api(legacy, first)
    const [{ id: oldId }] = await queue()
    assert.match((await evidence(oldId)).image, /^d1\/enrollment\//)
    await checkImage('evidence=' + oldId, null, 'image/png')
    await api(owner, { action: 'enrollApprove', id: oldId, number: first.number, academicStatus: '재학' })
    await hidden('evidence=' + oldId)
    assert.equal(await chunks(), 0)
    const oldBytes = jpeg(192 * 1024 + 1)
    const { id: old } = await api(legacy, bill(oldBytes))
    assert.equal(await chunks(), 2)
    assert.deepEqual(await objects(), [])
    assert.deepEqual((await api({ ...owner, 'x-test-storage': 'legacy' })).proofStorage, {
      r2: false, d1Bytes: oldBytes.length, d1Limit: 256 * 1024 * 1024, d1Count: 1,
      reviewPending: 1, retryPending: 0,
    })

    const other = await signup('other')
    const next = enrollment('2023987653')
    // A lost D1 acknowledgement is not a rollback. Never discard the committed PNG.
    await api({ ...other, 'x-test-storage': 'lost-commit' }, next, 500)
    const [{ id: pending }] = await queue()
    const png = (await evidence(pending)).image
    assert.match(png, /^enrollment\/[^/]+\.png$/)
    const stored = await bucket.head(png)
    assert(stored, 'Lost D1 acknowledgement must not discard a referenced PNG')
    const meta = stored.httpMetadata
    assert.equal(meta.cacheControl, 'private, no-store')
    assert.equal(meta.contentType, 'image/png')
    await api(other, next, 409)
    assert.deepEqual(await objects(), [png])
    assert.equal((await api(owner)).enrollment.reviewReasons.status, 2)
    const unavailable = await request('/api?evidence=' + pending, { ...session, 'x-test-storage': 'legacy' }, null, 503)
    assert((await unavailable.json()).error)
    await checkImage('evidence=' + pending, null, 'image/png')
    await checkImage('proof=' + old, oldBytes)
    await api(owner, { action: 'cleanup', id: old, rev: 1 }, 400)
    await api(owner, { action: 'enrollClean', id: pending }, 400)
    console.log('가입 개방, D1 → R2 전환 후 기존 사진과 신규 사진의 열람 권한 및 중복 접수 검증')

    // Failure after the first photo must not leave an unreferenced object or a half-written form.
    const [left, right] = [jpeg(8192), jpeg(16384)]
    const pair = { ...bill(left, right), inbound: 0, outbound: 2100 }
    for (const invalid of ['/9j/2R==', '/9j/    2Q==', '/9j/2Q==!!!!']) {
      await api(student, { ...pair, photos: [photo(left), 'data:image/jpeg;base64,' + invalid] }, 400)
      assert.deepEqual(await objects(), [png])
      assert.equal(await chunks(), 2)
    }
    await api({ ...student, 'x-test-storage': 'r2-only' }, pair, 503)
    assert.deepEqual(await objects(), [png])
    assert.equal(await chunks(), 2)
    // If D1 also rejects the fallback, roll back the row and remove the first R2 photo.
    await db.prepare(`INSERT INTO proof_chunks(path,seq,bytes,content)
      SELECT 'quota',0,268435456-SUM(MAX(bytes,4096)),X'00' FROM proof_chunks WHERE seq=0`).run()
    await api({ ...student, 'x-test-storage': 'fallback' }, pair, 503)
    assert.deepEqual(await objects(), [png])
    assert.equal(await chunks(), 3)
    await db.prepare("DELETE FROM proof_chunks WHERE path='quota'").run()
    // R2 stored photo 2 but lost the acknowledgement and could not delete the copy.
    const { id: mixed } = await api({ ...student, 'x-test-storage': 'lost-put' }, pair)
    assert.deepEqual((await api(owner)).queue.find(row => row.id === mixed).receipts, pair.receipts)
    const paths = JSON.parse((await claim(mixed)).proof)
    assert.equal(paths.length, 2)
    assert.match(paths[0], /^proof\//)
    assert.match(paths[1], /^d1\/proof\//)
    const orphan = paths[1].slice('d1/'.length)
    const live = [png, paths[0]]
    assert.deepEqual(await objects(), [...live, orphan].sort())
    await checkImage('proof=' + mixed + '&n=0', left)
    await checkImage('proof=' + mixed + '&n=1', right)
    console.log('두 번째 R2 업로드 실패 시 용량 초과 롤백과 D1 대체 저장 검증')

    const alumni = await signup('alumni')
    const diploma = jpeg(4096)
    const submitDiploma = { action: 'enroll', kind: 'alumni', image: photo(diploma), consent: true }
    await api(alumni, { ...submitDiploma, image: photo(diploma) + '!!!!' }, 400)
    assert.equal((await api(alumni)).enrollment.state, 'none')
    assert.deepEqual(await objects(), [...live, orphan].sort())
    // A diploma can still be reviewed after switching from D1 to R2.
    await api({ ...alumni, 'x-test-storage': 'legacy' }, submitDiploma)
    const { id: d1Grad } = (await queue()).find(e => e.kind === 'alumni')
    assert.match((await evidence(d1Grad)).image, /^d1\/enrollment\//)
    await checkImage('evidence=' + d1Grad, diploma)
    await api(owner, { action: 'enrollReject', id: d1Grad, note: '다시 제출해 주세요' })
    await hidden('evidence=' + d1Grad)
    assert.deepEqual(await evidence(d1Grad), { state: 'rejected', image: null })
    assert.equal(await chunks(), 3)
    await api(alumni, submitDiploma)
    const { id: grad } = (await queue()).find(e => e.kind === 'alumni')
    assert.notEqual(grad, d1Grad)
    assert.equal((await api(alumni)).enrollment.state, 'pending')
    await request('/api?evidence=' + grad, alumni, null, 403)
    await api(alumni, { action: 'enrollApprove', id: grad }, 403)
    const jpg = (await evidence(grad)).image
    assert.match(jpg, /^enrollment\/[^/]+\.jpg$/)
    await checkImage('evidence=' + grad, diploma)
    const automatic = await signup('automatic')
    const number = '2023987652'
    assert.equal((await api(automatic, { action: 'enroll', number, consent: true,
      suwings: fixture(number).toString('base64') })).state, 'approved')
    const bytes = jpeg(1024 * 1024)
    const { id } = await api(automatic, bill(bytes))
    const [receipt] = JSON.parse((await claim(id)).proof)
    assert.match(receipt, /^proof\/[^/]+\.jpg$/)
    await checkImage('proof=' + id, bytes)
    const failure = { ...owner, 'x-test-storage': 'delete' }
    assert.equal((await api(failure, { action: 'approve', id, rev: 1, riskConfirmed: true })).cleanupPending, true)
    assert.equal((await api(failure, { action: 'enrollReject', id: grad, note: '재제출' })).cleanupPending, true)
    await hidden('proof=' + id)
    await hidden('evidence=' + grad)
    assert.deepEqual(await claim(id), { state: 'ready', proof: JSON.stringify([receipt]) })
    assert.deepEqual(await evidence(grad), { state: 'rejected', image: jpg })
    assert.deepEqual(await objects(), [...live, orphan, jpg, receipt].sort())
    assert.equal((await api(failure, retry)).cleanupPending, true)
    assert.deepEqual((await api(owner)).proofStorage, {
      r2: true, d1Bytes: oldBytes.length + right.length, d1Limit: 256 * 1024 * 1024, d1Count: 2,
      reviewPending: 3, retryPending: 2,
    })
    await tick(0)
    assert.deepEqual(await claim(id), { state: 'ready', proof: null })
    assert.deepEqual(await evidence(grad), { state: 'rejected', image: null })
    assert.deepEqual(await objects(), [...live, orphan].sort())
    assert.equal(await chunks(), 3)
    assert.equal((await api(owner)).proofStorage.retryPending, 0)
    console.log('삭제 장애 중 검토 결과 보존, 즉시 열람 차단 및 예약 작업의 삭제 재시도 검증')

    // A rejected member need not wait for the next scheduled tick. If
    // deletion is still unavailable, never overwrite their first reference.
    await api(alumni, submitDiploma)
    const previous = (await queue()).find(e => e.kind === 'alumni').id
    const previousKey = (await evidence(previous)).image
    await api(failure, { action: 'enrollReject', id: previous, note: '재제출' })
    await api({ ...alumni, 'x-test-storage': 'delete' }, submitDiploma, 503)
    assert.equal((await evidence(previous)).image, previousKey)
    await api(alumni, submitDiploma)
    const replacement = (await queue()).find(e => e.kind === 'alumni').id
    assert.notEqual(replacement, previous)
    assert.equal(await bucket.head(previousKey), null)
    await checkImage('evidence=' + replacement, diploma)
    const replacementKey = (await evidence(replacement)).image
    assert.equal((await api(failure, { action: 'enrollApprove', id: replacement })).cleanupPending, true)
    await hidden('evidence=' + replacement)
    assert.equal((await api(alumni)).enrollment.state, 'alumni')
    assert.deepEqual(await evidence(replacement), { state: 'alumni', image: replacementKey })
    assert.equal((await api(owner, retry)).cleanupPending, false)
    assert.deepEqual(await evidence(replacement), { state: 'alumni', image: null })
    assert.deepEqual(await objects(), [...live, orphan].sort())
    console.log('동문 증빙의 D1·R2 검토, 재제출, 번호 없는 승인과 삭제 재시도 검증')

    const orphans = ['enrollment/' + randomUUID() + '.png', 'enrollment/' + randomUUID() + '.jpg']
    const unrelated = ['proof/user.jpg', 'proof/' + randomUUID() + '.png', 'other/' + randomUUID() + '.jpg',
      'enrollment/sub/' + randomUUID() + '.jpg', 'proof/00000000-0000-0000-0000-000000000000.jpg']
    for (const name of [...orphans, ...unrelated]) await bucket.put(name, jpeg(100))
    await tick(23)
    assert.deepEqual(await objects(), [...live, orphan, ...orphans, ...unrelated].sort())
    await tick(25)
    assert.deepEqual(await objects(), [...live, ...unrelated].sort())
    await checkImage('evidence=' + pending, null, 'image/png')
    await checkImage('proof=' + old, oldBytes)
    await checkImage('proof=' + mixed + '&n=0', left)
    await checkImage('proof=' + mixed + '&n=1', right)
    const cancel = await api({ ...student, 'x-test-storage': 'delete' }, { action: 'cancel', id: mixed, rev: 1 })
    assert.equal(cancel.cleanupPending, true)
    assert.equal((await api(owner)).proofStorage.retryPending, 1)
    assert.equal((await api(owner, retry)).cleanupPending, false)
    assert.deepEqual(await claim(mixed), { state: 'cancelled', proof: null })
    assert.equal(await chunks(), 2)
    assert.deepEqual(await objects(), [png, ...unrelated].sort())
    await api(owner, { action: 'enrollApprove', id: pending, number: next.number, academicStatus: '재학' })
    await api(owner, { action: 'reject', id: old, rev: 1, note: '재제출' })
    await tick(26)
    assert.equal(await chunks(), 0)
    assert.deepEqual((await api(owner)).proofStorage, {
      r2: true, d1Bytes: 0, d1Limit: 256 * 1024 * 1024, d1Count: 0, reviewPending: 0, retryPending: 0,
    })
    assert.deepEqual(await objects(), unrelated.sort())
    console.log('미검토 사진·다른 파일 보존, 24시간 경과 후 미참조 증빙만 정리, 반복 실행 검증')

    // An entire retained page must not hide an orphan further down the listing.
    const retained = Array.from({ length: 200 }, (_, i) => 'proof/a-fixture-' + i)
    const last = 'proof/ffffffff-ffff-4fff-bfff-ffffffffffff.jpg'
    for (let i = 0; i < retained.length; i += 10) {
      await Promise.all(retained.slice(i, i + 10).map(name => bucket.put(name, 'fixture')))
    }
    await bucket.put(last, jpeg(100))
    await tick(27)
    assert(await bucket.head(last))
    await tick(28)
    assert.equal(await bucket.head(last), null)
    assert.deepEqual((await bucket.list()).objects.map(o => o.key).sort(), [...retained, ...unrelated].sort())
    console.log('첫 페이지에 삭제할 사진이 없어도 다음 예약 작업에서 나머지 미참조 증빙 정리')
    const readNames=async headers=>(await request('/api?campus=1',headers)).json()
    await request('/api?campus=1',{},null,403)
    assert.deepEqual(await readNames(owner),{names:[],version:''})
    const custom={action:'campusNames',names:['삼육대학교 후문 회차장'],version:''}
    await api(student,custom,403)
    await api(owner,{...custom,names:['삼육대학교 정문 맞은편']},400)
    const updated=await api(owner,custom)
    assert(updated.version)
    assert.deepEqual((await readNames(owner)).names,custom.names)
    await api(owner,custom,409)
    await api(owner,{...custom,names:[],version:updated.version})
    assert.deepEqual((await readNames(owner)).names,[])
    console.log('운영자 학교 지점 추가·삭제, 교외 표기 거부, 덮어쓰기 차단 통과')
  } finally { await mf.dispose() }
}

main().catch(error => { console.error(error); process.exitCode = 1 })

// Exercise the compiled Worker with a fixed Seoul clock and disposable D1.
// Use a future year because SQLite's unixepoch() still uses the real clock.
const assert = require('node:assert/strict')
const { createHash, randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Miniflare, Response } = require('miniflare')
const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist/server')
const cfg = require(path.join(dist, 'wrangler.json'))
const files = fs.readdirSync(dist, { recursive: true }).filter(f => f.endsWith('.js'))
const day = '2090-12-28'
const wall = time => day + 'T' + time
const at = time => Date.parse(wall(time) + ':00+09:00')
const hex = () => randomBytes(32).toString('hex')
let now = at('08:00'), external = 0
const clock = {
  type: 'ESModule', path: path.join(dist, 'local-taxi-clock.js'),
  contents: `import worker from './index.js'
    let time
    Date.now = () => time
    export default { async fetch(req, env, ctx) {
      time = Number(req.headers.get('x-local-clock'))
      if (new URL(req.url).pathname === '/hourly') {
        await worker.scheduled({ cron: '17 * * * *', scheduledTime: time }, env, ctx)
        return new Response(null, { status: 204 })
      }
      return worker.fetch(req, env, ctx)
    } }`,
}
const mf = new Miniflare({
  cf: false, compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
  modulesRoot: dist, modules: [clock, ...files.map(file => ({ type: 'ESModule', path: path.join(dist, file) }))],
  d1Databases: ['DB'], r2Buckets: ['BUCKET'], d1Persist: false, r2Persist: false,
  bindings: { TRUST_SITES_AUTH: '1', ADMIN_EMAIL: 'operator@example.test', MAIL_KEY: hex(), PAYMENT_KEY: hex() },
  outboundService: () => { external++; return new Response('External traffic disabled', { status: 503 }) },
})
const headers = {
  owner: { 'x-ride-console': '1', 'oai-authenticated-user-id': 'operator', 'oai-authenticated-user-email': 'operator@example.test' },
}
async function api(actor, action, data = {}, status = 200) {
  const res = await mf.dispatchFetch('http://taxi.test/api', {
    headers: { ...headers[actor], 'content-type': 'application/json', 'x-ride': '1', 'x-local-clock': String(now) },
    ...(action ? { method: 'POST', body: JSON.stringify({ ...data, action }) } : {}),
  })
  const body = await res.json()
  if (Array.isArray(status)) {
    assert(status.includes(res.status), actor + ' ' + action + ' ' + res.status + ' ' + body.error)
    return res.status
  }
  assert.equal(res.status, status, [actor, action || 'GET', data.trip, data.departure, res.status, body.error].join(' '))
  return body
}

async function test() {
  const db = await mf.getD1Database('DB')
  const folder = path.join(root, 'drizzle')
  for (const file of fs.readdirSync(folder).filter(f => f.endsWith('.sql')).sort()) {
    const ddl = fs.readFileSync(path.join(folder, file), 'utf8').split('--> statement-breakpoint')
    await db.batch(ddl.map(q => q.trim()).filter(Boolean).map(q => db.prepare(q)))
  }
  for (const name of ['a', 'b', 'c', 'd', 'unverified', 'night1', 'night2', 'night3']) {
    const student = 'student:' + name, token = hex()
    const digest = createHash('sha256').update('student-session:' + token).digest('base64')
    headers[name] = { 'x-ride-session': token }
    await db.prepare('INSERT INTO student_mail(student,address,code,account) VALUES(?,?,?,?)')
      .bind(student, name + '@example.test', 'mail:' + name, name).run()
    await db.prepare('INSERT INTO student_sessions(digest,student,expires) VALUES(?,?,?)')
      .bind(digest, student, now + 86400000).run()
    if (name !== 'unverified') await db.prepare("INSERT INTO enrollments(id,student,numberKey,state,image,note,hint,updated) VALUES(?,?,?,'approved',NULL,'','suwings-auto',?)")
      .bind(hex(), student, 'number:' + name, now).run()
  }

  const taxi = async actor => (await api(actor)).taxi
  const slot = async (actor, id) => (await taxi(actor)).slots.find(t => t.id === id)
  const ticket = async (actor, direction = 'inbound') => (await taxi(actor)).currents.find(t => t.direction === direction)
  const count = () => db.prepare('SELECT COUNT(*) n FROM trips').first('n')
  const state = (trip, previous, state) => api('owner', 'taxiState', { trip, previous, state, checked: true })
  const create = (trip, departure) => ({ trip, mode: 'create', departure, consent: true, sharing: true })
  const join = ({ id, team }) => ({ trip: id, mode: 'join', team, consent: true, sharing: true })
  const enter = (actor, data, status) => api(actor, 'taxiJoin', data, status)

  await api('owner', 'save', { name: '모의 총회', date: day, place: '대강당', contact: '모의 문의처',
    cap: 100000, accepting: 0, funding: 0, stage: 'event', rev: 0 })
  const source = { direction: 'inbound', destination: '동행역', meeting: '안쪽 집결 표지', region: '동부',
    opensAt: wall('08:30'), closesAt: wall('12:50'), departure: wall('13:00') }
  const trips = [
    source,
    { ...source, direction: 'outbound', meeting: '학교 집결 표지', closesAt: wall('21:50'), departure: wall('22:00') },
    { ...source, closesAt: wall('12:35'), departure: wall('12:45') },
    { ...source, destination: '상시역', opensAt: null },
    { ...source, destination: '별도마감역', closesAt: wall('12:40') },
    { ...source, destination: '전날역', opensAt: '2090-12-27T23:00' },
    { ...source, destination: '기존역' },
  ]
  await api('owner', 'taxiBatch', { trips, checked: true })
  const slots = (await taxi('owner')).slots
  assert.equal(slots.length, trips.length)
  const school = slots.find(t => t.direction === 'inbound' && t.destination === source.destination && t.departure === at('13:00'))
  const home = slots.find(t => t.direction === 'outbound')
  const wanted = at('08:41')
  const choice = create(school.id, wanted)
  await db.prepare("UPDATE trips SET selfService=0 WHERE destination='기존역'").run()
  for (const row of slots) await state(row.id, 'paused', 'open')
  now = at('08:30') - 1
  await enter('a', choice, 409)
  now++
  assert.equal((await api('owner')).serverNow, at('08:30'))
  await enter('unverified', choice, 403)
  await enter('a', { ...choice, consent: false }, 400)
  await enter('a', { ...choice, sharing: false }, 409)
  for (const value of [String(wanted), null, wanted + 1, wanted + 30000]) {
    await enter('a', create(school.id, value), 400)
  }
  // Too soon, already scheduled at the same station, or later than the source.
  for (const time of ['08:29', '08:40', '12:45', '13:01']) await enter('a', create(school.id, at(time)), 409)
  for (const row of slots.filter(t => t.destination !== source.destination)) await enter('a', create(row.id, wanted), 409)
  assert.equal(await count(), trips.length)
  assert.equal(await ticket('a'), undefined)

  // The chosen time is on the same Korean day even though it falls on the previous UTC date.
  await Promise.all(['a', 'b'].map(actor => enter(actor, choice)))
  const first = await ticket('a'), second = await ticket('b')
  assert.equal(await count(), trips.length + 1)
  assert.match(first.id, new RegExp('^' + school.id + '_[a-zA-Z0-9]{12}$'))
  assert.equal(second.id, first.id)
  assert.notEqual(second.team, first.team)
  assert(first.selfService && first.sign)
  assert.equal(first.departure, wanted)
  assert.equal(first.closesAt, at('08:31'))
  for (const field of ['direction', 'destination', 'meeting', 'region']) assert.equal(first[field], source[field])
  const publicSlot = await slot('c', first.id)
  assert.deepEqual(publicSlot.rooms, [first.team, second.team].sort((a, b) => a - b).map(team => ({ team, size: 1 })))
  for (const actor of ['guest', 'unverified', 'c']) {
    const view = await slot(actor, first.id)
    assert(view && !view.meeting && !view.sign && !view.roster)
    if (actor !== 'c') assert.equal(view.rooms, undefined)
    assert.doesNotMatch(JSON.stringify(view), /student:|@example|mail:|phone|stamp|account|pin|신청|집결 표지/i)
  }
  await enter('c', { ...join(first), departure: wanted }, 400)
  await enter('c', create(first.id, at('08:42')), 409)
  await enter('a', create(school.id, at('11:17')), 409)
  assert.equal(await count(), trips.length + 1)
  const move = { trip: first.id, stamp: second.stamp, team: first.team, consent: true }
  assert.equal((await ticket('b')).waitingTeam, first.team)
  await state(school.id, 'open', 'paused')
  assert.equal((await ticket('b')).state, 'paused')
  assert.equal((await ticket('b')).waitingTeam, undefined)
  await api('b', 'taxiMove', move, 409)
  await state(school.id, 'paused', 'open')
  await enter('c', join(first))
  const peer = await ticket('c')
  assert.equal(peer.meeting, first.meeting)
  assert.equal(peer.team, first.team)
  assert.equal(peer.roster.length, 2)
  assert.doesNotMatch(JSON.stringify(peer.roster), /student|@example|phone|stamp|code|account|pin/i)
  assert.equal((await ticket('b')).size, 1)
  await state(school.id, 'open', 'paused')
  assert.equal(await slot('d', first.id), undefined)
  await enter('d', join(first), 409)
  await enter('d', create(school.id, at('10:00')), 409)
  assert.equal((await ticket('a')).id, first.id)
  await state(school.id, 'paused', 'open')
  now = at('08:31')
  await enter('d', join(first), 409)
  await enter('d', choice, 409)
  assert.equal(await count(), trips.length + 1)

  // Two simultaneous choices by a single account can only create one trip.
  const race = await Promise.all(['18:03', '18:04'].map(t => enter('a', create(home.id, at(t)), [200, 409])))
  assert.deepEqual(race.sort(), [200, 409])
  assert.equal(await count(), trips.length + 2)
  assert.equal((await ticket('a')).id, first.id)
  const returning = await ticket('a', 'outbound')
  assert([at('18:03'), at('18:04')].includes(returning.departure))
  assert.equal((await slot('d', returning.id)).rooms.length, 1)
  await enter('d', create(returning.id, at('11:30')), 409)
  await state(home.id, 'open', 'ended')
  assert.equal(await slot('d', returning.id), undefined)
  await enter('d', join(returning), 409)
  assert.equal((await ticket('a', 'outbound')).id, returning.id)

  // Selecting the exact preset departure must reuse its existing trip.
  await enter('d', create(school.id, school.departure))
  assert.equal((await ticket('d')).id, school.id)
  assert.equal(await count(), trips.length + 2)
  // Empty departures stay hidden. Reusing the same minute must not revive a stale room.
  await api('d', 'taxiLeave', { trip: school.id, stamp: (await ticket('d')).stamp })
  const extra = create(school.id, at('12:17'))
  await enter('d', extra)
  const old = await ticket('d')
  await api('d', 'taxiLeave', { trip: old.id, stamp: old.stamp })
  assert.equal(await slot('d', old.id), undefined)
  await enter('d', extra)
  const fresh = await ticket('d')
  assert.equal(fresh.id, old.id)
  assert(fresh.team > old.team)
  await state(old.id, 'open', 'ended')
  await enter('d', extra, 409)
  assert.equal(await count(), trips.length + 3)
  await enter('d', create(school.id, at('12:18')))
  const empty = await ticket('d')
  await api('d', 'taxiLeave', { trip: empty.id, stamp: empty.stamp })
  await state(school.id, 'open', 'ended')
  assert.equal(await slot('owner', empty.id), undefined)
  assert.equal((await ticket('b')).state, 'paused')
  assert.equal((await ticket('a')).id, first.id)
  for (const row of (await taxi('owner')).slots) await state(row.id, row.state, 'ended')
  assert.equal(await db.prepare('SELECT COUNT(*) n FROM members WHERE trip IS NOT NULL').first('n'), 0)
  assert.equal(external, 0)
  console.log('학생 출발 시각 선택 통과 · 한국 날짜·모집 경계, 동시 개설, 방향별 중복 차단, 개인정보, 원본 중지·종료')

  // A catalog station may share a parent and minute with other stations.
  // Keep all legacy rows in D1 so they cannot accidentally act as sources.
  const anchor = { ...source, destination: '태릉입구역', meeting: '운영자 지정 태릉 집결지',
    region: '노원·도봉·강북', opensAt: wall('09:00'), closesAt: wall('13:10'), departure: wall('13:20') }
  const outbound = { ...anchor, direction: 'outbound', meeting: '공동 학교 집결지',
    closesAt: wall('21:50'), departure: wall('22:00') }
  const override = { ...anchor, destination: '수원역', region: '수원·화성·오산', meeting: '운영자 지정 수원 집결지' }
  await api('owner', 'taxiBatch', { trips: [anchor, outbound, override], checked: true })
  const published = (await taxi('owner')).slots
  const toSchool = published.find(t => t.direction === 'inbound' && t.destination === anchor.destination)
  const fromSchool = published.find(t => t.direction === 'outbound')
  const managed = published.find(t => t.destination === override.destination)
  const baseline = await count()
  for (const t of [toSchool, fromSchool]) {
    assert.equal(t.id.length, 12)
    await state(t.id, 'paused', 'open')
  }
  const minute = at('11:30')
  const station = (name, parent = toSchool, departure = minute) => ({ ...create(parent.id, departure), mode: 'createStation', station: name })
  const seoul = station('서울역')
  const gangnam = station('강남역')
  now = at('09:00') - 1
  await enter('a', seoul, 409)
  now++
  await enter('guest', seoul, 401)
  await enter('unverified', seoul, 403)
  await enter('a', { ...seoul, sharing: false }, 409)
  for (const data of [
    { ...seoul, consent: false },
    { ...seoul, mode: undefined }, { ...seoul, departure: undefined },
    { ...seoul, mode: 'create' }, { ...seoul, station: undefined },
    ...['아무데나역', ' 서울역', '서울역 010-1234-5678', '서울역 test@example.com', '서울역 1번 출구', '', null, 42].map(name => station(name)),
  ]) await enter('a', data, 400)
  await enter('a', station('서울역', toSchool, at('09:10')), 409)
  await enter('a', station('서울역', toSchool, toSchool.departure + 60000), 409)
  // An operator's station cannot be reopened through another station's schedule.
  for (const actor of ['guest', 'unverified']) assert.equal((await slot(actor, toSchool.id)).reservedStations, undefined)
  const reserved = (await slot('a', toSchool.id)).reservedStations
  assert(reserved.includes('수원역') && !reserved.includes(source.destination))
  assert(!(await slot('a', fromSchool.id)).reservedStations.includes('수원역'))
  await enter('a', station('태릉입구역'), 409)
  await enter('a', station('수원역'), 409)
  await state(managed.id, 'paused', 'open')
  await enter('a', station('서울역', managed), 409)
  await state(managed.id, 'open', 'ended')
  assert((await slot('a', toSchool.id)).reservedStations.includes('수원역'))
  await enter('a', station('수원역'), 409)
  assert.equal(await count(), baseline)
  assert.equal(await ticket('a'), undefined)

  await Promise.all([enter('a', { ...seoul, meeting: '학생 지정', region: '학생 입력', destination: '임의 주소' }), enter('b', gangnam)])
  await enter('c', create(toSchool.id, minute))
  const [one, two, legacy] = await Promise.all(['a', 'b', 'c'].map(actor => ticket(actor)))
  assert.deepEqual([one.destination, two.destination, legacy.destination], ['서울역', '강남역', '태릉입구역'])
  assert.equal(new Set([one.id, two.id, legacy.id]).size, 3)
  assert.equal(await count(), baseline + 3)
  for (const t of [one, two, legacy]) {
    assert.match(t.id, new RegExp('^' + toSchool.id + '_[a-zA-Z0-9]{12}$'))
    assert.equal(t.departure, minute)
    assert.equal(t.closesAt, at('11:20'))
    assert.equal(t.direction, 'inbound')
    assert.equal(t.state, 'open')
    assert.equal(t.size, 1)
  }
  assert.equal(legacy.meeting, anchor.meeting)
  assert.notEqual(one.meeting, '학생 지정')
  assert.notEqual(one.region, '학생 입력')
  for (const t of [one, two]) {
    assert(t.id.startsWith(toSchool.id + '_S'))
    assert(t.meeting && t.meeting !== anchor.meeting)
    assert(t.region && t.region !== anchor.region)
    for (const actor of ['guest', 'unverified', 'd']) {
      const view = await slot(actor, t.id)
      assert(view && !view.meeting && !view.sign && !view.roster)
      assert(!JSON.stringify(view).includes(t.meeting))
      if (actor === 'd') assert.deepEqual(view.rooms, [{ team: t.team, size: 1 }])
      else assert.equal(view.rooms, undefined)
    }
  }
  await enter('d', { ...join(one), station: '서울역' }, 400)
  await enter('d', station('강남역', one, at('11:15')), 409)
  await enter('d', join(one))
  const joined = await ticket('d')
  assert.equal(joined.id, one.id)
  assert.equal(joined.team, one.team)
  assert.equal(joined.meeting, one.meeting)
  await api('d', 'taxiLeave', { trip: joined.id, stamp: joined.stamp })
  await enter('d', create(one.id))
  const separate = await ticket('d')
  assert.equal(separate.id, one.id)
  assert.notEqual(separate.team, one.team)
  await api('d', 'taxiLeave', { trip: separate.id, stamp: separate.stamp })

  // At the exact scheduled departure a different station must still use a
  // child, while a request without a station retains the original trip.
  const last = station('서울역', fromSchool, fromSchool.departure)
  await enter('a', last)
  await enter('b', create(fromSchool.id, fromSchool.departure))
  await enter('c', last)
  const away = await ticket('a', 'outbound'), again = await ticket('c', 'outbound')
  assert.match(away.id, new RegExp('^' + fromSchool.id + '_[a-zA-Z0-9]{12}$'))
  assert.equal(away.destination, '서울역')
  assert.equal(away.meeting, outbound.meeting)
  assert.equal(away.departure, fromSchool.departure)
  assert.equal(away.closesAt, fromSchool.closesAt)
  assert.equal(again.id, away.id)
  assert.notEqual(again.team, away.team)
  assert.equal((await ticket('b', 'outbound')).id, fromSchool.id)
  assert.equal(await count(), baseline + 4)

  await state(toSchool.id, 'open', 'paused')
  assert.equal(await slot('d', one.id), undefined)
  assert.equal((await ticket('b')).state, 'paused')
  await enter('d', join(one), 409)
  await enter('d', seoul, 409)
  await enter('d', join(away))
  assert.equal((await ticket('d', 'outbound')).meeting, outbound.meeting)
  await state(toSchool.id, 'paused', 'open')
  assert.equal((await ticket('a')).state, 'open')
  now = at('11:20')
  await enter('d', join(one), 409)
  await enter('d', seoul, 409)
  await state(toSchool.id, 'open', 'ended')
  assert.equal(await slot('d', two.id), undefined)
  assert.equal((await ticket('a')).state, 'paused')
  assert.equal((await ticket('a', 'outbound')).state, 'open')
  assert.equal(external, 0)
  console.log('추가 역 양방향 모집 통과 · 같은 시각 역별 분리, 정시 출발, 집결지, 동의·권한, 운영자 마감')

  // The proposal is a private signal on an existing team, not a relocation.
  // a and d share a team; c is on the same trip, but in a different team.
  const homeTicket = actor => ticket(actor, 'outbound')
  const partner = await homeTicket('d')
  const ref = t => ({ trip: t.id, stamp: t.stamp })
  const signal = (actor, t, signal, status) => api(actor, 'taxiSignal', { ...ref(t), signal }, status)
  const me = t => t.roster.find(p => p.me)
  now = away.departure - 900000 - 1
  await signal('a', away, 'fallback', 409)
  now++
  await signal('guest', away, 'fallback', 401)
  await signal('unverified', away, 'fallback', 403)
  await signal('c', away, 'fallback', 409)
  await signal('c', again, 'fallback', 409)
  await signal('a', away, 'fallback:late', 400)
  await signal('a', away, 'cancel')
  await signal('a', away, 'fallback', 409)
  await signal('a', away, 'here')
  await signal('d', partner, 'late')
  const before = await homeTicket('a')
  await signal('a', away, 'fallback')
  await signal('a', away, 'fallback', 409)
  const proposed = await homeTicket('a')
  for (const key of ['id','team','stamp','meeting','sign','size','present','arrived','round'])
    assert.equal(proposed[key], before[key], key)
  assert.deepEqual(me(proposed), { ...me(before), fallback: true })
  assert.equal((await homeTicket('d')).roster.find(p => !p.me).fallback, true)
  assert(!(await homeTicket('c')).roster.some(p => p.fallback))
  assert.doesNotMatch(JSON.stringify(await slot('guest', away.id)), /fallback|집결지/)
  await signal('a', away, 'fallbackOff')
  assert.deepEqual(me(await homeTicket('a')), me(before))
  await signal('d', partner, 'fallback')
  const late = me(await homeTicket('d'))
  assert(late.fallback && late.signal === 'late' && !late.arrived)
  now = away.departure + 600000 - 1
  assert.equal((await homeTicket('a')).removable, 0)
  const marker = await db.prepare('SELECT marker FROM members WHERE trip=? AND student=?').bind(away.id, 'student:d').first('marker')
  await api('a', 'taxiRelease', { ...ref(away), round: before.round, removalKey: marker, consent: true }, 409)
  now++
  assert.equal((await homeTicket('a')).removalKey, marker)
  await signal('d', partner, 'here')
  assert(!me(await homeTicket('d')).fallback)
  // The leader election uses the SQLite wall clock. Seed the elected leader
  // for this future fixture, then use the actual PIN, consent and departure APIs.
  await db.prepare('INSERT INTO taxi_settlements(id,trip,team,leader,round) VALUES(?,?,?,?,?)')
    .bind(hex().slice(0,12), away.id, away.team, 'student:a', hex()).run()
  await api('a', 'taxiPin', { ...ref(away), round: (await homeTicket('a')).round })
  const { pin, round, settlementId } = await homeTicket('a')
  assert.match(pin, /^\d{4}$/)
  for (const [actor, t] of [['a', away], ['d', partner]])
    await api(actor, 'taxiAgree', { ...ref(t), round, pin, consent: true })
  await signal('a', away, 'fallback', 409)
  const voted = await homeTicket('a')
  assert.equal(voted.pin, pin)
  assert.equal(voted.round, round)
  assert(voted.roster.every(p => p.approved && p.arrived))
  await api('a', 'taxiConfirm', { ...ref(away), team: away.team, size: 2, round, settlementId, consent: true })
  await signal('a', away, 'fallback', 409)
  assert((await homeTicket('d')).confirmed)
  assert.equal(external, 0)
  console.log('대체 장소 제안·취소 통과 · 조원 공개 범위, 지각 유예, 도착·탑승 동의 및 출발 확정 유지')

  // A rolling window opens the night before its Korean departure date.
  // Keep an ordinary operator schedule alongside it to catch accidental renewal.
  const dayMs = 86400000
  const next = time => at(time) + dayMs
  const rolling = { id: 'R0123456789A' }
  await db.prepare("UPDATE student_sessions SET expires=? WHERE student LIKE 'student:night%' OR student='student:d'")
    .bind(next('23:55') + dayMs).run()
  const seed = db.prepare(`INSERT INTO trips(id,destination,meeting,departure,direction,state,sign,region,opensAt,closesAt,selfService)
    VALUES(?,?,?,?,'inbound','open','ABCDE',?,?,?,1)`)
  await seed.bind(rolling.id, anchor.destination, anchor.meeting, next('23:55'), anchor.region, at('23:45'), next('23:45')).run()
  await seed.bind('AB0123456789', override.destination, override.meeting, next('23:55'), override.region, next('00:00'), next('23:45')).run()
  const midnight = create(rolling.id, next('00:00'))
  now = at('23:45') - 1
  await enter('night1', midnight, 409)
  now++
  await enter('night1', create(rolling.id, at('23:56')), 409)
  await enter('night1', station('서울역', rolling, at('23:59')), 409)
  await enter('night1', midnight)
  const night = await ticket('night1')
  assert.equal(night.departure, next('00:00'))
  assert.equal(night.closesAt, at('23:50'))
  await enter('night2', join(night))
  for (const actor of ['night1', 'night2']) await api(actor, 'taxiLeave', ref(await ticket(actor)))
  now = next('03:01')
  const routes = (await slot('night1', rolling.id)).reservedStations
  assert(routes.includes(override.destination) && !routes.includes('서울역'))
  await enter('night1', station('서울역', rolling, next('03:11')), 409)
  await enter('night1', station('서울역', rolling, next('03:27')))
  const dawn = await ticket('night1')
  assert.equal(dawn.destination, '서울역')
  assert.equal(dawn.departure, next('03:27'))
  await enter('night2', join(dawn))
  assert.equal((await ticket('night2')).team, dawn.team)
  for (const actor of ['night1', 'night2']) await api(actor, 'taxiLeave', ref(await ticket(actor)))

  const hourly = async time => {
    now = time
    const result = await mf.dispatchFetch('http://taxi.test/hourly', { headers: { 'x-local-clock': String(now) } })
    assert.equal(result.status, 204)
  }
  const future = () => db.prepare('SELECT * FROM trips WHERE departure>?').bind(next('23:55')).all().then(r => r.results)
  await hourly(next('22:17'))
  await hourly(next('22:17'))
  await hourly(next('23:17'))
  const renewed = await future()
  assert.equal(renewed.length, 1)
  const [following] = renewed
  assert.match(following.id, /^R[A-F0-9]{11}$/)
  assert.equal(following.opensAt, next('23:45'))
  assert.equal(following.closesAt, next('23:45') + dayMs)
  assert.equal(following.departure, next('23:55') + dayMs)
  assert.equal(following.state, 'open')
  for (const key of ['direction', 'destination', 'meeting', 'region']) assert.equal(following[key], anchor[key])

  // Pausing stops both current and already scheduled recruitment, preserving passengers.
  await api('night3', 'taxiPauseRecruitment', { checked: true }, 403)
  await api('owner', 'taxiPauseRecruitment', {}, 400)
  await enter('night1', create(rolling.id, next('23:40')))
  const beforePause = await ticket('night1')
  await enter('night2', join(beforePause))
  await api('owner', 'taxiPauseRecruitment', { checked: true })
  await enter('night3', join(beforePause), 409)
  for (const actor of ['night1', 'night2']) {
    const current = await ticket(actor)
    assert.equal(current.id, beforePause.id)
    assert.equal(current.team, beforePause.team)
    assert.equal(current.size, 2)
  }
  for (const id of [rolling.id, following.id, 'AB0123456789']) assert.equal((await slot('owner', id)).state, 'paused')
  assert((await homeTicket('d')).confirmed)
  await hourly(next('22:17') + dayMs)
  assert.equal((await future()).length, 1)
  assert.equal(external, 0)
  console.log('택시 상시 모집 통과 · 자정과 새벽 3시, 중복 없는 연장, 운영자 일괄 중지 및 기존 동행 보존')
}

test().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => mf.dispose())

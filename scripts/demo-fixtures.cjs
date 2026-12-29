// Used only by the loopback demo with a fresh, disposable Miniflare D1.
const { createHash, randomBytes } = require('node:crypto')
const sharp = require('sharp')
const { fixture } = require('./suwings-fixture.cjs')

async function receipt(amount, date) {
  const image = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="356">
    <rect width="600" height="356" fill="#f5f9ff"/>
    <rect x="24" y="24" width="552" height="308" rx="18" fill="white" stroke="#d2dfe9"/>
    <g font-family="sans-serif" fill="#122e50">
      <text x="56" y="85" font-size="28" font-weight="bold">DEMO / TAXI</text>
      <text x="544" y="85" font-size="22" text-anchor="end">${date}</text>
      <path d="M56 117H544 M56 243H544" stroke="#d2dfe9" stroke-width="2"/>
      <text x="56" y="190" font-size="22">FARE</text>
      <text x="544" y="195" font-weight="bold" text-anchor="end" font-size="40">KRW ${amount.toLocaleString('en-US')}</text>
      <text x="56" y="299" font-size="20" fill="#1858a0">SAMPLE ONLY / NO PAYMENT</text>
    </g>
  </svg>`)
  const jpg = await sharp(image).jpeg().toBuffer()
  return 'data:image/jpeg;base64,' + jpg.toString('base64')
}

async function seedDemo(db, api) {
  const admin = { 'x-ride-console': '1' }
  const initial = await api(admin)
  if (!initial.admin || initial.config.rev || initial.queue.length || initial.mail.manager.total)
    throw Error('운영자 연습은 비어 있는 임시 데이터베이스에서만 시작합니다.')

  // No external identity service. Only the synthetic sessions are preloaded.
  await db.prepare('INSERT INTO mail_service(id,secret,enabled,rev) VALUES(1,?,1,1)')
    .bind('firebase-v1:local-demo:AI' + 'za' + 'f'.repeat(35)).run()
  const date = new Date(Date.now() + (24 + 9) * 3600000).toISOString().slice(0, 10) // tomorrow, KST
  await api(admin, {
    action: 'save', name: '삼육동행 · 운영자 연습', date, place: '모의 행사장', contact: '연습용 문의처',
    cap: 30000, accepting: 1, funding: 1, stage: 'event', rev: 0,
    notice: '내 컴퓨터에서만 진행하는 모의 행사입니다. 실제 개인정보를 입력하거나 송금하지 마세요.',
  })
  const configRev = (await api(admin)).config.rev

  async function student(index, manual = false) {
    const id = 'demo-' + index
    const token = randomBytes(32).toString('hex')
    const digest = createHash('sha256').update('student-session:' + token).digest('base64')
    await db.batch([
      db.prepare('INSERT INTO student_mail(student,address,code,account) VALUES(?,?,?,?)')
        .bind(id, id, 'mail:' + id, id),
      db.prepare('INSERT INTO student_sessions(digest,student,expires) VALUES(?,?,?)')
        .bind(digest, id, Date.now() + 3600000),
    ])
    const headers = { 'x-ride-session': token, 'x-ride-enrollment': 'suwings-v1' }
    const number = String(2099000000 + index)
    const pixels = fixture(number)
    // Offset the bottom cell so the status is readable but requires manual review.
    if (manual) for (let y = 160; y < 224; y++) pixels.copyWithin(y * 320 + 20, y * 320, y * 320 + 300)
    const review = await api(headers, { action: 'enroll', consent: true, number, suwings: pixels.toString('base64') })
    if (review.state !== (manual ? 'pending' : 'approved')) throw Error('모의 학적 확인에 실패했습니다.')
    return headers
  }

  // Match each full amount before adding the next application to the waiting list.
  async function claim(index, amount, stage) {
    const rider = await student(index)
    const request = await api(rider, {
      action: 'apply', configRev, consent: true, inbound: 0, outbound: amount, photos: [await receipt(amount, date)],
    })
    if (stage === 'pending') return
    await api(admin, { action: 'approve', id: request.id, rev: 1, riskConfirmed: true })
    if (stage === 'ready') return
    const guest = { 'x-ride-receipt': randomBytes(20).toString('hex') }
    const { id } = await api(guest, {
      action: 'match', configRev, max: amount, consent: true, sender: '연습후원' + index, cheer: '안전하게 귀가하세요!',
    })
    if (stage === 'offered') return
    await api(rider, { action: 'accept', id, rev: 1, consent: true, bank: '가상은행', account: '0000000000', holder: '연습학생' })
    if (stage === 'report') {
      await api(rider, { action: 'report', id, rev: 2, category: 'missing', confirm: true, note: '입금 전 취소하기로 했어요. 연결을 풀어 주세요.' })
      const report = (await api(admin)).disputes.find(item => item.ref === id)
      for (const [i, actor] of [rider, guest].entries()) {
        await api(actor, { action: 'answerDispute', id: report.id, version: report.version + i, answer: 'none', confirm: true })
      }
      return
    }
    await api(guest, { action: 'send', id, rev: 2 })
    await api(rider, { action: 'receive', id, rev: 3 })
    if (stage === 'reconciled') {
      const row = (await api(admin)).queue.find(item => item.id === request.id)
      await api(admin, { action: 'reconcile', id: row.id, rev: row.rev, amount, version: 0, checked: true })
    }
  }
  await claim(1, 15400, 'reconciled')
  await claim(2, 12300, 'received')
  await claim(3, 8100, 'report')
  await claim(4, 9800, 'offered')
  await claim(5, 6400, 'ready')
  await claim(6, 17100, 'pending')
  await claim(7, 11200, 'pending')
  await student(8, true)

  const taxi = { action: 'taxiCreate', meeting: '모의 행사장 앞', region: '서울 동북권', checked: true }
  await api(admin, { ...taxi, departure: date + 'T21:00', destination: '화랑대역' })
  const trip = (await api(admin)).taxi.slots[0].id
  await api(admin, { action: 'taxiState', trip, previous: 'paused', state: 'open' })
  for (const i of [9, 10]) await api(await student(i), { action: 'taxiJoin', trip, consent: true })
  await api(admin, { ...taxi, departure: date + 'T21:30', destination: '태릉입구역' })
}

module.exports = { seedDemo }

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { startDemo, origin } = require('./demo-admin.cjs')

const admin = { 'x-ride-console': '1' }
const get = (path, headers = {}) => fetch(origin + path, { headers })
const dashboard = async () => (await get('/api', admin)).json()
const post = (body, from = origin) => fetch(origin + '/api', {
  method: 'POST', headers: { ...admin, origin: from, 'x-ride': '1', 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

test('운영자 연습의 가상 데이터, 외부 연결 차단과 재시작 초기화', async () => {
  const stop = await startDemo()
  let previous
  try {
    const page = await get('/admin')
    assert.equal(page.status, 200)
    assert.match(page.headers.get('content-security-policy'), /connect-src 'self'/)
    const styles = new Set((await page.text()).match(/\/_next\/static\/css\/[\w.-]+\.css/g))
    const css = await Promise.all([...styles].map(async path => (await get(path)).text()))
    assert.match(css.join('\n'), /운영자 연습 · 가상 데이터만 사용하세요/)
    assert.equal((await get('/syu.png')).status, 200)
    const guest = await (await get('/api')).json()
    assert.equal(guest.admin, false)
    assert.equal(guest.queue.length, 0)

    const data = await dashboard()
    assert.equal(data.admin, true)
    assert.equal(data.queue.length, 7)
    assert.equal(data.stats.total, 27700)
    assert.equal(data.disputes.length, 1)
    assert.equal(data.taxi.slots.length, 2)
    assert.equal(data.enrollment.queue.filter(r => r.state === 'pending').length, 1)
    const pending = data.queue.filter(r => r.state === 'pending')
    assert.equal(pending.length, 2)
    previous = pending[0].id
    const proof = await get('/api?proof=' + previous + '&n=0')
    assert.equal(proof.headers.get('content-type'), 'image/jpeg')
    assert.equal(Buffer.from(await proof.arrayBuffer()).readUInt16BE(0), 0xffd8)

    const approve = { action: 'approve', id: previous, rev: pending[0].rev, riskConfirmed: true }
    assert.equal((await post(approve, 'https://other.example')).status, 403)
    for (const action of ['mailConnect', 'alertSave']) assert.equal((await post({ action })).status, 403)
    assert.equal((await post(approve)).status, 200)
    assert.equal((await dashboard()).queue.filter(r => r.state === 'pending').length, 1)
  } finally {
    await stop()
  }

  const stopAgain = await startDemo()
  try {
    const fresh = await dashboard()
    assert.equal(fresh.queue.filter(r => r.state === 'pending').length, 2)
    assert(!fresh.queue.some(r => r.id === previous))
  } finally {
    await stopAgain()
  }
})

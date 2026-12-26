// Disposable rehearsal only. This entrypoint is never imported by the deployed Worker.
const { execFileSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { Miniflare } = require('miniflare')
const { seedDemo } = require('./demo-fixtures.cjs')

const root = path.resolve(__dirname, '..')
const host = '127.0.0.1'
const port = 5174
const origin = 'http://' + host + ':' + port
const owner = {
  'oai-authenticated-user-id': 'demo-admin',
  'oai-authenticated-user-email': 'demo-admin@example.test',
  'x-ride-console': '1',
}
const randomKey = () => randomBytes(32).toString('hex')

async function startDemo() {
  const dist = path.join(root, 'dist/server')
  const cfg = require(path.join(dist, 'wrangler.json'))
  const files = fs.readdirSync(dist, { recursive: true }).filter(f => f.endsWith('.js') && f !== 'index.js')
  // Only load the built modules. Never inherit live D1 bindings, secrets or .dev.vars.
  const mf = new Miniflare({
    host, port: 0,
    compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
    modulesRoot: dist,
    modules: ['index.js', ...files].map(f => ({ type: 'ESModule', path: path.join(dist, f) })),
    assets: { directory: path.join(root, 'dist/client'), routerConfig: { has_user_worker: true } },
    d1Databases: ['DB'], d1Persist: false,
    bindings: {
      TRUST_SITES_AUTH: '1', ADMIN_EMAIL: owner['oai-authenticated-user-email'],
      FREE_PROOFS: '1', MAIL_KEY: randomKey(), PAYMENT_KEY: randomKey(),
    },
    outboundService: () => { throw Error('연습 중에는 외부 발송을 차단합니다.') },
  })
  const api = async (headers, body) => {
    const res = await mf.dispatchFetch(origin + '/api', {
      headers: { ...(headers['x-ride-console'] === '1' ? owner : headers), 'x-ride': '1', 'content-type': 'application/json' },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    })
    if (!res.headers.get('content-type')?.includes('application/json')) throw Error('모의 API가 응답하지 않습니다. HTTP ' + res.status)
    const data = await res.json()
    if (!res.ok) throw Error((body?.action || '조회') + ' 연습 준비 실패 · ' + data.error)
    return data
  }

  async function serve(req, res) {
    const fail = (status, error) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify({ error }))
    }
    const h = req.headers
    const openConsole = req.method === 'GET' && req.url === '/admin' && h['sec-fetch-mode'] === 'navigate'
    if (req.socket.remoteAddress !== host || h.host !== host + ':' + port ||
        (h.origin && h.origin !== origin) ||
        (!openConsole && h['sec-fetch-site'] && !['none', 'same-origin'].includes(h['sec-fetch-site'])))
      return fail(403, '이 컴퓨터에서 연습 주소를 직접 열어 주세요.')
    const url = new URL(req.url, origin)
    if (url.origin !== origin) return fail(403, '로컬 주소만 사용할 수 있습니다.')
    if (url.pathname === '/signout-with-chatgpt') {
      res.writeHead(303, { location: '/' })
      return res.end()
    }
    // Only synthesize the mock identity for the console and its image requests.
    // Do not pass caller-supplied cookies, credentials or identity headers to the Worker.
    const consoleRequest = url.pathname === '/api' && h['x-ride-console'] === '1'
    const preview = url.pathname === '/api' && (url.searchParams.has('proof') || url.searchParams.has('evidence'))
    const headers = url.pathname === '/admin' || consoleRequest || preview ? { ...owner } : {}
    let body
    if (req.method === 'POST') {
      if (!consoleRequest || h.origin !== origin || h['x-ride'] !== '1' || !h['content-type']?.startsWith('application/json'))
        return fail(403, '운영자 연습 화면에서만 변경할 수 있습니다.')
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 65536) return fail(413, '입력값이 너무 큽니다.')
        chunks.push(chunk)
      }
      body = Buffer.concat(chunks).toString()
      let data
      try { data = JSON.parse(body) } catch { return fail(400, '입력값을 확인해 주세요.') }
      if (['mailConnect', 'alertSave'].includes(data?.action) || data?.kakao)
        return fail(403, '연습에서는 외부 서비스 연결을 사용할 수 없습니다.')
      headers['content-type'] = 'application/json'
      headers['x-ride'] = '1'
    } else if (req.method !== 'GET') return fail(405, '지원하지 않는 요청입니다.')
    const result = await mf.dispatchFetch(url.href, { method: req.method, headers, body, redirect: 'manual' })
    const type = result.headers.get('content-type') || 'application/octet-stream'
    res.setHeader('Content-Type', type)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; form-action 'self'")
    res.statusCode = result.status
    // Keep the warning visible on every tab without changing the production build.
    if (type.startsWith('text/css') && url.pathname.includes('/css/index.')) {
      res.write(await result.text())
      return res.end('\nheader::before{content:"운영자 연습 · 가상 데이터만 사용하세요";display:block;padding:7px 12px;background:#fff3cd;color:#694000;text-align:center;font-size:14px;font-weight:700}')
    }
    res.end(Buffer.from(await result.arrayBuffer()))
  }
  const server = http.createServer((req, res) => {
    serve(req, res).catch(() => { res.statusCode = 500; res.end('연습 환경을 다시 실행해 주세요.') })
  })
  try {
    const db = await mf.getD1Database('DB')
    const migrations = path.join(root, 'drizzle')
    for (const name of fs.readdirSync(migrations).filter(n => n.endsWith('.sql')).sort()) {
      const sql = fs.readFileSync(path.join(migrations, name), 'utf8')
      for (const statement of sql.split('--> statement-breakpoint')) {
        if (statement.trim()) await db.prepare(statement.trim()).run()
      }
    }
    await seedDemo(db, api)
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, host, resolve)
    })
    return async () => {
      server.close()
      server.closeAllConnections()
      await mf.dispose()
    }
  } catch (error) {
    await mf.dispose()
    throw error
  }
}

async function main() {
  if (!process.env.npm_execpath) throw Error('프로젝트 폴더에서 npm run demo:admin 을 실행하세요.')
  execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], {
    cwd: root, stdio: 'inherit',
    env: { ...process.env, VITE_SITE_URL: origin + '/', WRANGLER_SEND_METRICS: 'false', NEXT_TELEMETRY_DISABLED: '1' },
  })
  const stop = await startDemo()
  console.log('\n삼육동행 · 운영자 연습 준비 완료\n' + origin + '/admin\n')
  console.log('가상 신청 7건 · 수령 27,700원 · 실명, 학교 메일, 실제 계좌나 키를 입력하지 마세요.')
  console.log('Ctrl+C로 종료하면 연습 DB가 사라집니다. 다시 실행하면 처음부터 연습할 수 있어요.')
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}

if (require.main === module) main().catch(error => {
  console.error(error.code === 'EADDRINUSE' ? '5174 포트가 사용 중입니다. 이전 연습을 종료해 주세요.' : error)
  process.exitCode = 1
})
module.exports = { startDemo, origin }

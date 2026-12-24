import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const checker = fileURLToPath(new URL('./check-secrets.mjs', import.meta.url))
const dummy = 'synthetic'.repeat(6)
function setup(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'syu-index-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  // A local hook may have exported the caller's Git index or working tree.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)))
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' })
  git('init', '--quiet')
  copyFileSync(new URL('../.gitignore', import.meta.url), join(cwd, '.gitignore'))
  const put = (name, text) => writeFileSync(join(cwd, name), text)
  const check = (status) => {
    const result = spawnSync(process.execPath, [checker], { cwd, env, encoding: 'utf8' })
    const log = result.stdout + result.stderr
    assert.ok(!log.includes(dummy) && !log.includes('sensitive-name'))
    assert.equal(result.status, status)
    return log
  }
  return { git, put, check }
}

test('팀원의 정상 코드, 가짜 자료, 스테이지에 올리지 않은 변경은 통과', t => {
  const { git, put, check } = setup(t)
  put('예시 파일.ts', [
    'const value = env.RESEND_API_KEY',
    'const RESEND_API_KEY = process.env.RESEND_API_KEY',
    "const config = { PAYMENT_KEY: 'a'.repeat(64), MAIL_KEY: hex() }",
    "const ok = key.startsWith('-----BEGIN PRIVATE KEY-----')",
    'const url = "https://sudonghaeng.kr"',
  ].join('\n'))
  git('add', '--', '예시 파일.ts')
  put('예시 파일.ts', 'MAIL_KEY=' + dummy)
  put('.dev.vars', 'MAIL_KEY=' + dummy)
  check(0)
})

test('운영 파일은 기본 제외하고 강제로 올린 비공개 파일은 감지', t => {
  const { git, put, check } = setup(t)
  const names = ['.env.production', '.dev.vars', 'cloudflare-private/nested/info',
    'worker-secrets.json', 'owner-key.txt', 'next-owner-key.txt', 'firebase-web.json',
    'db-id.txt', 'practice-db-id.txt', 'nested/a-service-account-1.json', 'app/service_account.json']
  assert.equal(git('check-ignore', '--no-index', '--', ...names).trim().split(/\r?\n/).length, names.length)
  put('worker-secrets.json', '{}')
  git('add', '-f', '--', 'worker-secrets.json')
  assert.match(check(1), /비공개 파일/)
})

test('스테이지에 남은 키를 종류별로 찾고 이름과 값을 출력하지 않음', t => {
  const { git, put, check } = setup(t)
  const name = 'sensitive-name.txt'
  put(name, [
    'const MAIL_KEY = "' + dummy + '"',
    're_' + dummy,
    'whsec_' + dummy,
    '-----BEGIN PRIVATE KEY-----' + '\\n' + dummy,
    JSON.stringify({ type: 'service_account' }),
    '//registry.npmjs.org/:_authToken=' + dummy,
  ].join('\n'))
  git('add', '--', name)
  put(name, 'already removed from working tree')
  const log = check(1)
  for (const label of ['운영 설정값', 'Resend 키', '웹훅 서명 키', '개인키', '서비스 계정', '패키지 인증 토큰']) {
    assert.ok(log.includes(label), label)
  }
  git('add', '--', name)
  check(0)
})

test('다른 파일에 들어간 여러 줄 개인키도 감지', t => {
  const { git, put, check } = setup(t)
  put('sample.txt', ['-----BEGIN RSA PRIVATE KEY-----', dummy].join('\n'))
  git('add', '--', 'sample.txt')
  assert.match(check(1), /개인키/)
})

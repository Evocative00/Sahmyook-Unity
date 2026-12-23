import { randomBytes } from 'node:crypto'
import { writeFile, readFile } from 'node:fs/promises'

const file = new URL('../.dev.vars', import.meta.url)
const key = () => randomBytes(32).toString('hex')
const defaults = [
  '# 개발 기기에서만 사용하는 값입니다. 커밋하거나 운영 환경에 복사하지 마세요.',
  'ADMIN_EMAIL=seedy@sites.test',
  'PAYMENT_KEY=' + key(),
  'MAIL_KEY=' + key(),
  '# FIREBASE_WEB_KEY=',
  '# FIREBASE_PROJECT_ID=',
  '',
].join('\n')

// Do not overwrite local keys. Existing encrypted data depends on them.
try {
  await writeFile(file, defaults, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
  console.log('로컬 전용 .dev.vars를 생성했습니다.')
} catch (error) {
  if (error.code !== 'EEXIST') throw error
}
const config = await readFile(file, 'utf8')
for (const name of ['PAYMENT_KEY', 'MAIL_KEY']) {
  if (!new RegExp('^' + name + '=[0-9a-f]{64}\\r?$', 'mi').test(config))
    throw new Error('.dev.vars의 ' + name + ' 값을 확인하세요. 64자리 16진수가 필요합니다.')
}
if (!/^ADMIN_EMAIL=seedy@sites\.test\r?$/m.test(config))
  throw new Error('로컬 운영자 화면에는 모의 계정 seedy@sites.test를 사용하세요.')

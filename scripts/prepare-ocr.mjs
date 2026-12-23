import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Read only pinned npm assets from the local installation. No downloads.
const root = fileURLToPath(new URL('../', import.meta.url))
const output = join(root, 'public', 'ocr', 'v6')
const files = [
  ['tesseract.js/dist/tesseract.min.js', '10fff78484067759c43028a02a72d76d0b90eb17302bb23b58a9ec5410bc928b'],
  ['tesseract.js/dist/worker.min.js', '38645599043239c0eb6db08a6504a92dcdc292200535f3e9339cd77c4443b842'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', '775a35df6f2ae100e02609443e6bd5cafcd07983dd6175454ca4a432a7730687'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', '9d7c43fb206dc9f48475228b46bf35f888fa9e6259da2e67d5a75c77049f2dc7'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', '45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91'],
  ['@tesseract.js-data/kor/4.0.0_best_int/kor.traineddata.gz', '78c21276ab14c9bb734d83be1055d9fe5469a4e7e977c51ad385be5737e61126'],
]

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const pending = []
for (const [file, expected] of files) {
  const bytes = await readFile(join(root, 'node_modules', file))
  if (sha256(bytes) !== expected) {
    throw new Error('OCR 원본 SHA-256 불일치: ' + file)
  }
  const target = join(output, basename(file))
  try {
    if (sha256(await readFile(target)) === expected) continue
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  pending.push({ target, bytes })
}

// No writes until all six source files pass verification.
await mkdir(output, { recursive: true })
for (const { target, bytes } of pending) await writeFile(target, bytes)
console.log('OCR 파일 ' + files.length + '개 검증 완료, ' + pending.length + '개 갱신')

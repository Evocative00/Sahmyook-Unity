// Small, client-only XLSX writer. No external requests, formulas or hyperlinks.
type Sheet = {
  name: string
  headers: string[]
  widths: number[]
  rows: (string | number)[][]
  money?: number[] // zero-based column indices
}

const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const relationships = 'http://schemas.openxmlformats.org/package/2006/relationships'
const spreadsheet = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
const encoder = new TextEncoder()

function escapeText(value: string) {
  return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
    .replace(/_x([0-9a-f]{4})_/gi, '_x005F_x$1_')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/\r/g, '&#13;')
}

function column(index: number) {
  let label = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(65 + (n - 1) % 26) + label
  }
  return label
}

// Style indices: normal, header, plain, amount, striped, striped amount.
const styles = `<styleSheet xmlns="${main}">
  <fonts count="2">
    <font><sz val="11"/><color rgb="FF1F3551"/><name val="맑은 고딕"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="맑은 고딕"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF163B68"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F6FC"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="6">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    ${[0, 0, 3, 3].map((fill, i) =>
      `<xf numFmtId="${i % 2 ? 3 : 0}" fontId="0" fillId="${fill}" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>`
    ).join('')}
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

function worksheet({ headers, widths, rows, money }: Sheet) {
  if (!headers.length || headers.length > 16384 || rows.length >= 1048576) {
    throw new Error('엑셀에서 처리할 수 있는 행 또는 열 수를 벗어났습니다.')
  }
  const monetary = new Set(money)
  const columns = headers.map((_, i) => column(i))
  const range = `A1:${columns.at(-1)}${rows.length + 1}`
  const cols = columns.map((_, i) => {
    const width = Number.isFinite(widths[i]) ? Math.min(255, Math.max(1, widths[i])) : 18
    return `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`
  })
  function row(values: (number | string)[], n: number) {
    if (values.length !== headers.length) throw new Error('엑셀 열 개수가 일치하지 않습니다.')
    const cells = values.map((v, i) => {
      const style = n === 1 ? 1 : 2 + (n % 2) * 2 + Number(monetary.has(i))
      const cell = `<c r="${columns[i]}${n}" s="${style}"`
      if (typeof v === 'number') {
        if (!Number.isFinite(v)) throw new Error('엑셀 숫자 값을 확인해 주세요.')
        return `${cell}><v>${v}</v></c>`
      }
      // Fixed type even for leading =, +, -, @, tabs, and zero-prefixed IDs.
      if (v.length > 32767) throw new Error('엑셀 셀의 글자 수 제한을 초과했습니다.')
      return `${cell} t="inlineStr"><is><t xml:space="preserve">${escapeText(v)}</t></is></c>`
    })
    return `<row r="${n}" ht="${n === 1 ? 27 : 21}" customHeight="1">${cells.join('')}</row>`
  }
  return `<worksheet xmlns="${main}"><dimension ref="${range}"/>
    <sheetViews><sheetView workbookViewId="0" showGridLines="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
      <selection pane="bottomLeft" activeCell="A2" sqref="A2"/>
    </sheetView></sheetViews>
    <cols>${cols.join('')}</cols><sheetData>${row(headers, 1)}${rows.map((r, i) => row(r, i + 2)).join('')}</sheetData>
    <autoFilter ref="${range}"/></worksheet>`
}

export function writeWorkbook(sheets: Sheet[]): Uint8Array<ArrayBuffer> {
  if (!sheets.length) throw new Error('내려받을 시트가 없습니다.')
  const files = new Map<string, Uint8Array>()
  const add = (path: string, xml: string) => files.set(path, encoder.encode(declaration + xml))
  const links = [`<Relationship Id="styles" Type="${rel}/styles" Target="styles.xml"/>`]
  const types = [
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    `<Override PartName="/xl/workbook.xml" ContentType="${spreadsheet}.sheet.main+xml"/>`,
    `<Override PartName="/xl/styles.xml" ContentType="${spreadsheet}.styles+xml"/>`
  ]
  const names = new Set<string>()
  const tabs = sheets.map((sheet, i) => {
    const name = sheet.name.trim()
    if (!name || name.length > 31 || /[\x00-\x1f\[\]:*?\\/\ufffe\uffff]|^'|'$/.test(name) || names.has(name.toUpperCase())) {
      throw new Error('엑셀 시트 이름을 확인해 주세요.')
    }
    names.add(name.toUpperCase())
    const id = i + 1
    const path = `worksheets/sheet${id}.xml`
    add('xl/' + path, worksheet(sheet))
    links.push(`<Relationship Id="rId${id}" Type="${rel}/worksheet" Target="${path}"/>`)
    types.push(`<Override PartName="/xl/${path}" ContentType="${spreadsheet}.worksheet+xml"/>`)
    return `<sheet name="${escapeText(name)}" sheetId="${id}" r:id="rId${id}"/>`
  })
  add('xl/styles.xml', styles)
  add('xl/workbook.xml', `<workbook xmlns="${main}" xmlns:r="${rel}"><bookViews><workbookView/></bookViews><sheets>${tabs.join('')}</sheets></workbook>`)
  add('xl/_rels/workbook.xml.rels', `<Relationships xmlns="${relationships}">${links.join('')}</Relationships>`)
  add('_rels/.rels', `<Relationships xmlns="${relationships}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  add('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${types.join('')}</Types>`)
  return zip(files)
}

const crcTable = Uint32Array.from({ length: 256 }, (_, c) => {
  for (let i = 0; i < 8; i++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0)
  return c
})

// ZIP32 STORE, targeting small event ledgers. One output allocation, no server upload.
function zip(files: Map<string, Uint8Array>): Uint8Array<ArrayBuffer> {
  const entries = Array.from(files, ([path, data]) => ({ name: encoder.encode(path), data }))
  const size = entries.reduce((n, e) => n + 76 + 2 * e.name.length + e.data.length, 22)
  if (size >= 2 ** 32 || entries.length >= 65535) throw new Error('엑셀 파일이 너무 큽니다.')
  const output = new Uint8Array(size)
  const view = new DataView(output.buffer)
  const u16 = (p: number, n: number) => view.setUint16(p, n, true)
  const u32 = (p: number, n: number) => view.setUint32(p, n, true)
  const directory = entries.reduce((n, e) => n + 30 + e.name.length + e.data.length, 0)
  let local = 0, central = directory
  for (const { name, data } of entries) {
    let crc = 0xffffffff
    for (const byte of data) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8)
    u32(local, 0x04034b50)
    u16(local + 4, 20)
    u16(local + 12, 33) // DOS date 1980-01-01
    u32(local + 14, ~crc)
    u32(local + 18, data.length)
    u32(local + 22, data.length)
    u16(local + 26, name.length)
    output.set(name, local + 30)
    output.set(data, local + 30 + name.length)
    u32(central, 0x02014b50)
    u16(central + 4, 20)
    output.set(output.subarray(local + 4, local + 30), central + 6)
    u32(central + 42, local)
    output.set(name, central + 46)
    local += 30 + name.length + data.length
    central += 46 + name.length
  }
  u32(central, 0x06054b50)
  u16(central + 8, entries.length)
  u16(central + 10, entries.length)
  u32(central + 12, central - directory)
  u32(central + 16, directory)
  return output
}

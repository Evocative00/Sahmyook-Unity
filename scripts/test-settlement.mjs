import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import test from 'node:test'
import {crc32} from 'node:zlib'

// Node 22.13+. Load the same TS modules as the client without Vite, user settings or disk output.
const urls = new Map()
function source(name) {
  if (!urls.has(name)) {
    const ts = readFileSync(new URL('../app/' + name + '.ts', import.meta.url), 'utf8')
    const js = stripTypeScriptTypes(ts)
      .replaceAll('import.meta.env.DEV', 'false')
      .replace(/from\s+['"]\.\/([a-z-]+)['"]/g, (_, dep) => 'from "' + source(dep) + '"')
    urls.set(name, 'data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
  }
  return urls.get(name)
}
const {ledger, totals, filterLedger, defaultFilter, koreaStamp} = await import(source('ledger'))
const {missingDetails,intakeChanges,inReview,archiveTasks}=await import(source('operations'))
const {empty,defaults}=await import(source('data'))
const {settlementWorkbook} = await import(source('settlement-export'))

const now = Date.parse('2090-03-13T15:00:00Z')
test('접수 준비와 신청·후원 변경은 홈 화면 단계와 별개다',()=>{
  assert.deepEqual(missingDetails(defaults),['총회 날짜','장소','1인 지원 한도','공개 문의처'])
  const cfg={...defaults,date:'2090-03-13',place:'강당',contact:'문의처',cap:30000}
  assert.deepEqual(missingDetails(cfg),[])
  assert.deepEqual(missingDetails({...cfg,contact:' ',cap:0}),['1인 지원 한도','공개 문의처'])
  assert.deepEqual(intakeChanges(cfg,{...cfg,stage:'event'}),[])
  assert.deepEqual(intakeChanges({...cfg,accepting:1},{...cfg,funding:1}),['교통비 신청 닫기','후원 연결 열기'])
})

test('분할 후원 단계는 신청 기준으로 집계하고 잔액·신고·기한을 구분한다',()=>{
  const request={state:'ready',amount:10000,received:3000,parts:[
    {state:'done',amount:3000},{state:'offered',amount:1000,expiresAt:now+300000},
    {state:'sent',amount:3000,changed:now-1800000}
  ]}
  for(const key of ['ongoing','ready','offered','soon','late','sent'])assert.equal(inReview(request,key,now),true,key)
  for(const key of ['finished','authorized','pending','hold'])assert.equal(inReview(request,key,now),false,key)
  assert.equal(inReview({...request,amount:7000},'ready',now),false)
  assert.equal(inReview({...request,parts:[{state:'hold',amount:3000}]},'ready',now),false)
  for(const state of ['done','partial'])assert.equal(inReview({state},'finished',now),true)
})

test('마감 전 남은 일은 미종료 회차, 진행 중인 신청, 미처리 신고와 인증만 표시한다',()=>{
  assert.deepEqual(archiveTasks(empty),[])
  const d={...empty,config:{...defaults,funding:1},mail:{open:true},enrollment:{queue:[{state:'pending'}]},
    taxi:{slots:[{state:'paused'}]},queue:[{state:'ready'}],disputes:[{closed:0}]}
  assert.deepEqual(archiveTasks(d).map(t=>t.tab),['settings','mail','mail','taxi','disputes','review'])
  assert.deepEqual(archiveTasks({...empty,enrollment:{queue:[{state:'approved'}]},disputes:[{closed:1}],
    queue:['done','partial','rejected','cancelled'].map(state=>({state}))}),[])
})
const privateFields = {
  sender:'모의표시명', holder:'테스트예금주', account:'FAKE_ACCOUNT_ONLY', email:'SYNTHETIC_MAIL_ONLY',
  note:'비공개메모예시', cheer:'비공개응원예시', proof:'SYNTHETIC_IMAGE_ONLY', payment:'SYNTHETIC_PAYMENT_ONLY',
}
const row = (id, state, amount, extra = {}) => ({
  id, state, amount, created:now, changed:now, rev:1, ...privateFields, ...extra,
})
const audit = (id, version, checked, amount) => ({id, version, checked, amount, at:now})
const first = '000000000012', second = 'B00000000034'
const log = [audit(first, 1, true, 12300), audit(second, 1, true, 6300), audit(second, 2, false, 6300)]
const data = {
  admin:true, serverNow:now, reconciliationLog:log,
  config:{name:'=1+2 & <테스트>', date:'2090-03-14', contact:'FAKE_CONTACT_ONLY'},
  disputes:[{detail:'FAKE_DISPUTE_ONLY'}],
}
const rows = [
  row(first, 'done', 12300, {created:now-1, reconciliation:log[0], parts:[
    row('P000000000A1','done',5000), row('P000000000A2','done',7300),
  ]}),
  row(second, 'partial', 10000, {received:6300, settlement:'FF0011223344', reconciliation:log[2],
    parts:[row('P000000000B1','done',6300)]}),
  row('C00000000056', 'ready', 14000, {received:1000, parts:[
    row('P000000000C1','done',1000), row('P000000000C2','authorized',3000),
  ]}),
  row('D00000000078', 'ready', 9000, {parts:[row('P000000000D1','hold',2000)]}),
  row('E00000000090', 'rejected', 4000),
  row('F00000000001', 'cancelled', 2000),
].map(ledger)

test('분할 연결을 중복 합산하지 않고 미지원액, 신고 잔액, 대조 취소를 구분한다', () => {
  const total = totals(rows)
  assert.deepEqual(total, {
    count:6, approved:45300, received:19600, active:5000, waiting:10000, blocked:7000, shortfall:3700,
    checked:1, unchecked:1, eligible:2, checkedAmount:12300, uncheckedAmount:6300, mismatch:0,
  })
  const {approved, received, active, waiting, blocked, shortfall} = total
  assert.equal(approved, received + active + waiting + blocked + shortfall)
  const inconsistent = ledger(row(first,'done',12000,{parts:[row('P000000000A1','done',8000)]}))
  assert.equal(inconsistent.mismatch, true)
  assert.equal(inconsistent.eligible, false)
})

test('접수일은 한국 시각 기준이며 신청, 후원 연결, 조별 정산 번호로 검색할 수 있다', () => {
  const ids = fields => filterLedger(rows, {...defaultFilter, ...fields}).map(r => r.request.id)
  assert.equal(koreaStamp(now), '2090-03-14 00:00:00')
  assert.deepEqual(ids({to:'2090-03-13'}), [first])
  assert.deepEqual(ids({from:'2090-03-14',kind:'taxi'}), [second])
  assert.deepEqual(ids({term:'0000-0000-0012'}), [first])
  assert.deepEqual(ids({term:'p000 0000 00a2'}), [first])
  assert.deepEqual(ids({term:'ff00-1122-3344'}), [second])
  assert.deepEqual(ids({status:'unchecked'}), [second])
  assert.deepEqual(ids({status:'hold'}), ['D00000000078'])
  assert.deepEqual(ids({status:'waiting'}), ['C00000000056'])
})

// Read the writer's uncompressed ZIP32 entries and verify the directory, size and CRC.
function workbook(dashboard, selection=rows, filter=defaultFilter) {
  const bytes = Buffer.from(settlementWorkbook(dashboard, selection, filter))
  const end = bytes.length - 22
  assert.equal(bytes.readUInt32LE(end), 0x06054b50)
  const entries = bytes.readUInt16LE(end+10)
  let offset = bytes.readUInt32LE(end+16)
  assert.equal(offset+bytes.readUInt32LE(end+12), end)
  const files = new Map()
  for (let i=0; i<entries; i++) {
    assert.equal(bytes.readUInt32LE(offset), 0x02014b50)
    const local = bytes.readUInt32LE(offset+42)
    assert.equal(bytes.readUInt32LE(local), 0x04034b50)
    assert.equal(bytes.readUInt16LE(local+8), 0)
    const nameLength = bytes.readUInt16LE(offset+28)
    const name = bytes.toString('utf8',offset+46,offset+46+nameLength)
    assert.equal(bytes.toString('utf8',local+30,local+30+bytes.readUInt16LE(local+26)),name)
    const start = local+30+nameLength+bytes.readUInt16LE(local+28)
    const xml = bytes.subarray(start,start+bytes.readUInt32LE(offset+24))
    assert.equal(crc32(xml), bytes.readUInt32LE(offset+16), name)
    assert.ok(!files.has(name))
    files.set(name,xml.toString('utf8'))
    offset += 46+nameLength+bytes.readUInt16LE(offset+30)+bytes.readUInt16LE(offset+32)
  }
  assert.equal(offset,end)
  return files
}
const files = workbook(data)
const sheet = (book, n) => book.get('xl/worksheets/sheet' + n + '.xml')
const allXML = book => [...book.values()].join('\n')
const rowCount = xml => [...xml.matchAll(/<row /g)].length - 1

test('엑셀 파일에 네 시트가 있고 요약 금액은 숫자 셀에 정확히 기록된다', () => {
  const names = Array.from(files.get('xl/workbook.xml').matchAll(/<sheet name="([^"]+)"/g), m=>m[1])
  assert.deepEqual(names, ['정산 요약','신청별 정산','후원 연결','대조 이력'])
  assert.equal([...files.keys()].filter(name=>name.startsWith('xl/worksheets/')).length,4)
  assert.deepEqual([2,3,4].map(n=>rowCount(sheet(files,n))),[6,6,3])
  const summary = Object.fromEntries(Array.from(
    sheet(files,1).matchAll(/<t [^>]+>([^<]+)<\/t><\/is><\/c><c r="B\d+" [^>]*><v>(\d+)<\/v>/g),
    m => [m[1], Number(m[2])],
  ))
  assert.deepEqual(summary, {
    '신청 건수':6, '개인 신청':5, '택시 신청':1, '승인 금액':45300, '수령 확인액':19600,
    '연결 진행액':5000, '후원 대기액':10000, '배정 보류액':7000, '마감 잔액':3700,
    '정산 대조 대상':2, '대조 완료':1, '대조 완료액':12300, '미대조':1, '미대조액':6300, '금액 불일치':0,
  })
  assert.match(sheet(files,2), /t="inlineStr"><is><t [^>]+>000000000012<\/t>/)
  assert.match(sheet(files,4), /대조 취소/)
})

test('엑셀에서 개인 정보, 신고 상세, 검색어 및 필터 밖 대조 기록은 제외된다', () => {
  const filter = {...defaultFilter,term:'ff00-1122-3344'}
  const selected = workbook(data,filterLedger(rows,filter),filter)
  const xml = allXML(selected)
  assert.deepEqual([2,3,4].map(n=>rowCount(sheet(selected,n))),[1,1,2])
  assert.ok(xml.includes(second) && !xml.includes(first))
  assert.ok(xml.includes('번호 검색 적용') && !xml.includes(filter.term))
  for (const text of [...Object.values(privateFields),data.config.contact,data.disputes[0].detail]) {
    assert.ok(!allXML(files).includes(text) && !xml.includes(text))
  }
})

test('수식처럼 보이는 행사명은 문자열로만 내보내며 XML 특수 문자를 이스케이프한다', () => {
  for (const prefix of ['=', '+', '-', '@', '\t=']) {
    const book = workbook({...data,config:{...data.config,name:prefix+'1+2 & <테스트>'}})
    assert.ok(sheet(book,1).includes('t="inlineStr"><is><t xml:space="preserve">'+prefix+'1+2 &amp; &lt;테스트&gt;</t>'))
    assert.doesNotMatch(allXML(book), /<f(?:\s|>)|<hyperlink\b|TargetMode="External"/)
  }
})

test('운영자가 아니거나 대조 이력 데이터를 받지 못하면 내보내기를 거절한다', () => {
  for (const overrides of [{admin:false},{reconciliationLog:undefined}]) {
    assert.throws(()=>settlementWorkbook({...data,...overrides}, rows, defaultFilter), /운영자 전용/)
  }
})

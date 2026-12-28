import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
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
const {missingDetails,intakeChanges,inReview,archiveTasks,proofSize,matchStatus}=await import(source('operations'))
const {empty,defaults}=await import(source('data'))
const {settlementWorkbook} = await import(source('settlement-export'))
const {canReleaseUnopened,canCloseUnconfirmed}=await import(source('unresponsive'))
const {donationPolicy,pendingReceiptLimit}=await import(source('donation-policy'))
const {claimAmounts,byStudentAction}=await import(source('claim-amounts'))
const {onPaymentStop,stopPayment}=await import(source('payment-visibility'))

const now = Date.parse('2090-03-13T15:00:00Z')
test('기존 편도와 방향 미상 신청을 보존하고 남은 방향·한도만 허용한다',async()=>{
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(':memory:')
  try{
    const dir=new URL('../drizzle/',import.meta.url)
    const migrate=name=>db.exec(readFileSync(new URL(name,dir),'utf8'))
    for(const file of readdirSync(dir).sort().filter(n=>n.endsWith('.sql')&&n<'0019'))migrate(file)
    db.exec("INSERT INTO settings(id,name,date,place,cap,contact,accepting,funding,rev) VALUES(1,'','','',20000,'',1,0,1)")
    const add=(id,student,i,o,amount=i+o)=>db.prepare(`INSERT INTO requests
      (id,student,code,inbound,outbound,amount,state,created,changed,rev)
      VALUES(?,?,?,?,?,?,'pending',1,1,1)`).run(id,student,id,i,o,amount).changes
    add('one','A',8000,0)
    add('old','B',0,0,4000)
    assert.throws(()=>add('two','A',0,12000),/UNIQUE/)
    migrate('0019_directional_claims.sql')
    for(const [i,o] of [[1,0],[0,1],[1,1]])assert.throws(()=>add('other','B',i,o),/UNIQUE/)
    assert.throws(()=>add('repeat','A',1,0),/UNIQUE/)
    assert.equal(add('over','A',0,12001),0)
    assert.equal(add('two','A',0,12000),1)
    assert.equal(db.prepare('UPDATE settings SET cap=19999 WHERE id=1').run().changes,0)
    assert.equal(db.prepare('SELECT sum(amount) AS total FROM requests WHERE student=?').get('A').total,20000)
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
  }finally{db.close()}
})

test('다른 탭의 송금 알림은 같은 연결과 같은 버전의 계좌만 숨긴다',async()=>{
  const received=[]
  let done
  const stopped=new Promise(resolve=>{done=resolve})
  const close=[onPaymentStop('P1',2,()=>{received.push('target');done()}),
    onPaymentStop('P1',3,()=>received.push('newer')),onPaymentStop('P2',2,()=>received.push('other'))]
  const timer=setTimeout(()=>done(),2000)
  try{
    stopPayment('P1',2)
    await stopped
    await new Promise(resolve=>setImmediate(resolve))
    assert.deepEqual(received,['target'])
  }finally{
    clearTimeout(timer)
    for(const finish of close)finish?.()
  }
})
test('수령 대기 세 건, 송금 전 한 건, 미종결 신고를 구분한다',()=>{
  const policy=(...values)=>donationPolicy(values.map(state=>({state})))
  assert.equal(pendingReceiptLimit,3)
  assert.deepEqual(policy('done','sent','sent','unconfirmed'),{pending:2,blocked:null})
  assert.deepEqual(policy('sent','sent','sent'),{pending:3,blocked:'limit'})
  assert.equal(policy('sent','authorized').blocked,'active')
  assert.equal(policy('offered','sent').blocked,'active')
  assert.equal(policy('sent','hold','authorized').blocked,'hold')
})

test('이전 서버의 INSERT도 동시 송금·같은 학생·미종결 신고·수령 대기 상한을 지킨다',async()=>{
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(':memory:')
  try{
    const dir=new URL('../drizzle/',import.meta.url)
    const migrate=name=>db.exec(readFileSync(new URL(name,dir),'utf8'))
    for(const file of readdirSync(dir).sort().filter(n=>n.endsWith('.sql')&&n<'0018'))migrate(file)
    const add=db.prepare(`INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev,settlement)
      VALUES(?,?,?,4000,0,4000,'ready',1,1,1,?)`)
    for(const id of ['A','B','C','D','E'])add.run(id,id,id,null)
    add.run('A2','A','taxi','team')
    const gift=(id,parent)=>db.prepare(`INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev)
      VALUES(?,?,'donor',1000,'offered',1,1,1)`).run(id,parent).changes
    const move=(id,state)=>db.prepare('UPDATE parts SET state=? WHERE id=?').run(state,id)
    gift('P1','A')
    move('P1','sent')
    assert.throws(()=>gift('P2','B'),/UNIQUE/)
    migrate('0018_repeat_donation.sql')
    assert.equal(gift('P2','A'),0)
    assert.equal(gift('P2','A2'),0)
    assert.equal(gift('P2','B'),1)
    assert.equal(gift('P3','C'),0)
    move('P2','authorized')
    assert.equal(gift('P3','C'),0)
    move('P1','hold')
    move('P2','hold')
    assert.equal(gift('P3','C'),0)
    move('P1','done')
    move('P2','sent')
    assert.equal(gift('P3','A'),0)
    db.exec("UPDATE requests SET state='sent',donor='donor' WHERE id='D'")
    assert.equal(gift('P3','C'),1)
    move('P3','sent')
    assert.equal(gift('P4','E'),0)
    db.exec("UPDATE requests SET state='hold' WHERE id='D'")
    assert.equal(gift('P4','E'),0)
    db.exec("UPDATE requests SET state='done' WHERE id='D'")
    assert.equal(gift('P4','E'),1)
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
  }finally{db.close()}
})
test('동의 후 30분부터 미열람이 기록된 송금 대기 건만 해제할 수 있다',()=>{
  const r={state:'authorized',changed:now-30*60_000,accountOpenedAt:0}
  assert.equal(canReleaseUnopened(r,now-1),false)
  assert.equal(canReleaseUnopened(r,now),true)
  for(const accountOpenedAt of [undefined,null,now-1])
    assert.equal(canReleaseUnopened({...r,accountOpenedAt},now),false)
  for(const state of ['sent','done','hold','unconfirmed','offered'])
    assert.equal(canReleaseUnopened({...r,state},now),false)
})
test('검토 시작 24시간 뒤에도 무응답일 때만 미확인 종료하고 문제 제기와 답변 불일치는 보류한다',()=>{
  const c={state:'review',reviewed:now-24*60*60_000,closed:0,studentAnswer:'none',donorAnswer:''}
  assert.equal(canCloseUnconfirmed(c,now-1),false)
  assert.equal(canCloseUnconfirmed(c,now),true)
  for(const overrides of [{reviewed:0},{state:'open'},{closed:now},{donorAnswer:'paid'},
    {donorAnswer:'none'},{studentAnswer:'issue'},{studentAnswer:'',donorAnswer:'issue'}])
    assert.equal(canCloseUnconfirmed({...c,...overrides},now),false)
})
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
  for(const state of ['done','partial','unconfirmed'])assert.equal(inReview({state},'finished',now),true)
})

test('사진 삭제 재시도에는 검토 중인 신청을 제외하고, 사진이 여러 장이어도 신청 한 건으로 센다',()=>{
  const queue=[{state:'pending',proof:2},{state:'ready',proof:2},{state:'done',proof:0},
    {state:'cancelled',proof:1},{state:'rejected',proof:1},{state:'partial'}]
  assert.deepEqual(queue.filter(r=>inReview(r,'cleanup',now)).map(r=>r.state),['ready','cancelled','rejected'])
  assert.deepEqual(archiveTasks({...empty,queue:queue.slice(2),proofStorage:{retryPending:2}}),[])
})

test('D1 사진 사용량은 비어 있는 경우와 최소 할당량을 구분해 표시한다',()=>{
  assert.equal(proofSize(0),'0 MiB')
  assert.equal(proofSize(4096),'4 KiB')
  assert.equal(proofSize(1.5*1024*1024),'1.5 MiB')
  assert.equal(proofSize(256*1024*1024),'256 MiB')
})

test('마감 전 남은 일은 미종료 회차, 진행 중인 신청, 미처리 신고와 인증만 표시한다',()=>{
  assert.deepEqual(archiveTasks(empty),[])
  const d={...empty,config:{...defaults,funding:1},mail:{open:true},enrollment:{queue:[{state:'pending'}]},
    taxi:{slots:[{state:'paused'}]},queue:[{state:'ready'}],disputes:[{closed:0}]}
  assert.deepEqual(archiveTasks(d).map(t=>t.tab),['settings','mail','mail','taxi','disputes','review'])
  assert.deepEqual(archiveTasks({...empty,enrollment:{queue:[{state:'approved'}]},disputes:[{closed:1}],
    queue:['done','partial','unconfirmed','rejected','cancelled'].map(state=>({state}))}),[])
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
    count:6, approved:45300, received:19600, active:5000, waiting:10000, blocked:7000, unconfirmed:0, shortfall:3700,
    checked:1, unchecked:1, eligible:2, checkedAmount:12300, uncheckedAmount:6300, mismatch:0,
  })
  const {approved, received, active, waiting, blocked, unconfirmed, shortfall} = total
  assert.equal(approved, received + active + waiting + blocked + unconfirmed + shortfall)
  const inconsistent = ledger(row(first,'done',12000,{parts:[row('P000000000A1','done',8000)]}))
  assert.equal(inconsistent.mismatch, true)
  assert.equal(inconsistent.eligible, false)
})

const unresolved = row('P000000000F2','unconfirmed',3200)
const split = row('F00000000002','unconfirmed',9500,{received:3600,parts:[
  row('P000000000F1','done',2400),unresolved,row('P000000000F3','done',1200),
]})
const direct = row('F00000000003','unconfirmed',4200)

test('입금 미확인액은 진행액과 대기액에서 빼고 다른 연결의 신고와 잔액을 구분한다', () => {
  for (const state of ['offered','hold']) {
    const live = ledger({...split,state:'ready',parts:[...split.parts,row('P000000000F4',state,1500)]})
    assert.deepEqual([live.received,live.unconfirmed,live.active,live.shortfall],[3600,3200,1500,0])
    assert.deepEqual([live.waiting,live.blocked],state==='hold'?[0,1200]:[1200,0])
    assert.equal(live.mismatch,false)
    assert.equal(live.eligible,false)
  }
  const waiting = ledger({...split,state:'ready',received:0,parts:[unresolved]})
  assert.equal(waiting.waiting,6300)
  assert.equal(waiting.active,0)
  assert.equal(waiting.label,'후원 대기')
  const selection = filterLedger([...rows,waiting,ledger(direct)],{...defaultFilter,status:'unconfirmed'})
  assert.deepEqual(selection.map(r=>r.request.id),[split.id,direct.id])
})

test('미확인 종료 시 배정되지 않은 잔액만 마감 잔액이며 실제 수령한 연결의 합만 대조한다', () => {
  const manual = ledger(split)
  assert.deepEqual([manual.received,manual.unconfirmed,manual.shortfall],[3600,3200,2700])
  assert.equal(manual.unchecked,true)
  const full = ledger({...split,amount:6800,reconciliation:audit(split.id,1,true,3600)})
  assert.equal(full.checked,true)
  assert.equal(full.shortfall,0)
  assert.equal(totals([full]).checkedAmount,3600)
  for (const request of [direct,{...split,received:0,parts:[unresolved]}]) {
    const only = ledger(request)
    assert.deepEqual([only.mismatch,only.eligible,only.unchecked,only.checked],[false,false,false,false])
    assert.equal(only.review,'대상 외')
  }
  assert.deepEqual(totals([manual,ledger(direct)]),{
    count:2,approved:13700,received:3600,active:0,waiting:0,blocked:0,unconfirmed:7400,shortfall:2700,
    checked:0,unchecked:1,eligible:1,checkedAmount:0,uncheckedAmount:3600,mismatch:0,
  })
  for (const overrides of [{received:3500},{amount:6700},{parts:split.parts.filter(p=>p!==unresolved)},
    {parts:[...split.parts,row('P000000000F4','sent',1500)]}]) {
    const invalid = ledger({...split,...overrides})
    assert.equal(invalid.mismatch,true)
    assert.equal(invalid.eligible,false)
  }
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
test('정산 필터와 엑셀에서 편도 두 건과 왕복, 조별 택시를 구분한다',()=>{
  const fares=[
    row('A00000000001','ready',8000,{inbound:8000}),
    row('A00000000002','ready',12000,{outbound:12000}),
    row('A00000000003','ready',5000,{inbound:3000,outbound:2000}),
    row('A00000000004','ready',5000,{outbound:5000,settlement:'FF0011223344'}),
  ].map(ledger)
  const pick=kind=>filterLedger(fares,{...defaultFilter,kind})
  assert.deepEqual(pick('personal'),fares.slice(0,3))
  for(const [i,kind] of ['inbound','outbound','both','taxi'].entries())assert.deepEqual(pick(kind),[fares[i]])
  const xml=sheet(workbook(data,pick('outbound'),{...defaultFilter,kind:'outbound'}),2)
  assert.match(xml,/개인 · 귀갓길/)
  assert.doesNotMatch(xml,/개인 · 오는 길|개인 · 왕복|조별 택시/)
})
const allXML = book => [...book.values()].join('\n')
const rowCount = xml => [...xml.matchAll(/<row /g)].length - 1
const summaryAmounts = book => Object.fromEntries(Array.from(
  sheet(book,1).matchAll(/<t [^>]+>([^<]+)<\/t><\/is><\/c><c r="B\d+" [^>]*><v>(\d+)<\/v>/g),
  m => [m[1], Number(m[2])],
))

test('엑셀 파일에 네 시트가 있고 요약 금액은 숫자 셀에 정확히 기록된다', () => {
  const names = Array.from(files.get('xl/workbook.xml').matchAll(/<sheet name="([^"]+)"/g), m=>m[1])
  assert.deepEqual(names, ['정산 요약','신청별 정산','후원 연결','대조 이력'])
  assert.equal([...files.keys()].filter(name=>name.startsWith('xl/worksheets/')).length,4)
  assert.deepEqual([2,3,4].map(n=>rowCount(sheet(files,n))),[6,6,3])
  assert.deepEqual(summaryAmounts(files), {
    '신청 건수':6, '개인 신청':5, '택시 신청':1, '승인 금액':45300, '수령 확인액':19600,
    '연결 진행액':5000, '후원 대기액':10000, '배정 보류액':7000, '입금 미확인액':0, '마감 잔액':3700,
    '정산 대조 대상':2, '대조 완료':1, '대조 완료액':12300, '미대조':1, '미대조액':6300, '금액 불일치':0,
  })
  assert.match(sheet(files,2), /t="inlineStr"><is><t [^>]+>000000000012<\/t>/)
  assert.match(sheet(files,4), /대조 취소/)
})

test('엑셀 요약·신청·연결 시트는 미확인액과 수령액을 각각 숫자로 기록한다', () => {
  const book = workbook(data,[ledger(split),ledger(direct)])
  const summary = summaryAmounts(book)
  assert.equal(summary['입금 미확인액'],7400)
  assert.equal(summary['수령 확인액'],3600)
  assert.equal(summary['미대조액'],3600)
  assert.equal(summary['마감 잔액'],2700)
  assert.equal(summary['금액 불일치'],0)
  assert.match(sheet(book,2),/<c r="L2" [^>]*><v>3200<\/v>/)
  assert.match(sheet(book,2),/<c r="L3" [^>]*><v>4200<\/v>/)
  assert.match(sheet(book,3),/<c r="E3" [^>]*><v>0<\/v><\/c><c r="F3" [^>]*><v>3200<\/v>/)
  assert.match(sheet(book,3),/<c r="E5" [^>]*><v>0<\/v><\/c><c r="F5" [^>]*><v>4200<\/v>/)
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

test('분할 신청에서 송금 알림, 수령 완료, 후원 대기를 중복 없이 보여 준다',()=>{
 const parts=[{state:'done',amount:3000},{state:'sent',amount:6300}]
 const claim={amount:12300,received:3000,state:'ready',parts}
 const amounts=r=>Object.fromEntries(claimAmounts(r).map(line=>[line.id,line.amount]))
 assert.deepEqual(amounts(claim),{received:3000,sent:6300,waiting:3000})
 assert.equal([...parts].sort(byStudentAction)[0].state,'sent')
 assert.equal(claimAmounts({...claim,received:9300}),null)
 assert.deepEqual(amounts({...claim,state:'partial',parts:parts.slice(0,1)}),{received:3000,shortfall:9300})
 assert.deepEqual(amounts({...claim,parts:[parts[0],{state:'hold',amount:6300}]}),{received:3000,hold:6300,blocked:3000})
 assert.deepEqual(amounts({...claim,state:'unconfirmed',parts:[parts[0],{state:'unconfirmed',amount:6300}]}),{received:3000,unconfirmed:6300,shortfall:3000})
 assert.deepEqual(amounts({...claim,parts:[parts[0],{state:'authorized',amount:2000},{state:'offered',amount:3000}]}),
  {received:3000,authorized:2000,offered:3000,waiting:4300})
 assert.deepEqual(amounts({state:'done',amount:12300,received:0}),{received:12300})
})

test('every won stays in one place while a share is under review',()=>{
 const part=(state,amount)=>({id:state,state,amount,created:1,changed:1,rev:1})
 const r={id:'C',state:'ready',amount:50000,received:20000,created:1,changed:1,rev:1,parts:[part('done',20000),part('sent',15000),part('overdue',15000)]}
 const entry=ledger(r)
 assert.deepEqual([entry.received,entry.active,entry.waiting,entry.mismatch],[20000,30000,0,false])
 assert.equal(claimAmounts(r).reduce((n,l)=>n+l.amount,0),50000)
 const open=ledger({...r,parts:r.parts.slice(0,2)})
 assert.equal(open.waiting,15000)
 const frozen=ledger({...r,frozen:true,parts:r.parts.slice(0,2)})
 assert.deepEqual([frozen.waiting,frozen.blocked,frozen.mismatch],[0,15000,false])
 assert.equal(donationPolicy([part('overdue',1)]).blocked,'overdue')
 // A running ten-minute deadline is not also reported as a 30-minute delay.
 const old={...part('authorized',1),changed:0}
 assert.equal(matchStatus(old,36e5).late,true)
 assert.equal(matchStatus({...old,transferExpiresAt:37e5},36e5).late,false)
})

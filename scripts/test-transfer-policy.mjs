// node --test scripts/test-transfer-policy.mjs
// Pure countdown rules, and the actual 0027 SQL on a populated, disposable database.
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {createRequire} from 'node:module'
import test from 'node:test'
import * as policy from '../app/transfer-policy.ts'
import {exactCheckout,higherLimit,rememberLimit,transferQuote} from '../app/transfer-amount.ts'

test('only an exact checkout for this connection and amount can auto-open',()=>{
 const share={id:'gift',amount:25500,fullAmount:70000}
 assert.equal(exactCheckout(transferQuote('gift',25500,50000),share),false)
 const exact=transferQuote('gift',25500,25500)
 assert.equal(exactCheckout(exact,share),true)
 assert.equal(exactCheckout(exact,{...share,id:'other'}),false)
 assert.equal(exactCheckout(exact,{...share,amount:15000}),false)
 for(const [amount,limit] of [[undefined,50000],[0,50000],[50001,50000],[25500,'50000'],[5.5,10],[1,1000001]]){
  assert.equal(transferQuote('gift',amount,limit),undefined)
 }
})
test('only a higher limit for the same share is shown and clearing a session removes it',()=>{
 const share={id:'gift',amount:25500}
 try{
  rememberLimit(transferQuote('gift',25500,50000))
  assert.equal(higherLimit(share),50000)
  assert.equal(higherLimit({...share,id:'other'}),undefined)
  assert.equal(higherLimit({...share,amount:23000}),undefined)
  rememberLimit(transferQuote('gift',25500,25500))
  assert.equal(higherLimit(share),undefined)
  rememberLimit(transferQuote('gift',25500,50000))
 }finally{rememberLimit()}
 assert.equal(higherLimit(share),undefined)
})

const deadline=1_798_000_600_000,left=seconds=>policy.transferLeft(deadline,deadline-seconds*1000)
test('the limit is 600 seconds and the clock never goes below zero',()=>{
 assert.equal(policy.DONATION_TRANSFER_TIMEOUT_SECONDS,600)
 for(const [seconds,text] of [[600,'10:00'],[599,'09:59'],[330,'05:30'],[180,'03:00'],[60,'01:00'],[30,'00:30'],[1,'00:01'],[0,'00:00'],[-1,'00:00'],[-86400,'00:00']])
  assert.equal(policy.clockText(left(seconds)),text)
 // A fraction of the last second is still time the server accepts.
 assert.equal(policy.transferLeft(deadline,deadline-1),1)
 assert.equal(policy.transferLeft(deadline,deadline),0)
})
test('the tone changes at three minutes and one minute only',()=>{
 assert.deepEqual([600,181,180,61,60,0].map(policy.transferTone),['calm','calm','caution','caution','urgent','urgent'])
})
test('an operator cannot release on silence before the extra review period',()=>{
 const t={expiredAt:0,donorAnswer:'',studentAnswer:'',releasedAt:0},r={state:'overdue',timeout:t}
 const later=policy.TRANSFER_REVIEW_SECONDS*1000
 assert.equal(policy.canReleaseTimeout(r,later-1),false)
 assert.equal(policy.canReleaseTimeout(r,later),true)
 assert.equal(policy.canReleaseTimeout({...r,timeout:{...t,studentAnswer:'none'}},1),true)
 assert.equal(policy.canReleaseTimeout({...r,timeout:{...t,studentAnswer:'none',donorAnswer:'paid'}},later),false)
})
const dir=new URL('../drizzle/',import.meta.url),name='0027_donation_transfer_timeout.sql'
const statements=file=>readFileSync(new URL(file,dir),'utf8').split('--> statement-breakpoint').filter(s=>s.trim())
function apply(db,file){
 db.exec('BEGIN')
 try{for(const s of statements(file))db.exec(s);db.exec('COMMIT')}
 catch(e){db.exec('ROLLBACK');throw e}
}
function legacy(t){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 for(const file of readdirSync(dir).filter(f=>f.endsWith('.sql')&&f<'0027').sort())apply(db,file)
 const claim=db.prepare("INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev,received) VALUES(?,?,?,?,0,?,?,1,1,1,?)")
 claim.run('C1','s1','c1',50000,50000,'ready',20000)
 claim.run('C2','s2','c2',10000,10000,'done',10000)
 claim.run('C3','s3','c3',10000,10000,'cancelled',0)
 const share=db.prepare("INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev,payment,accountOpenedAt) VALUES(?,?,?,?,?,1,1,1,?,?)")
 for(const row of [['P1','C1','d1',20000,'done',null,5],['P2','C1','d2',15000,'authorized','v2:x',5],['P3','C1','d3',15000,'authorized','legacy',null],['P4','C2','d4',10000,'done',null,0]])share.run(...row)
 return db
}
test('Wrangler splits the migration at the same places and keeps the trigger whole',()=>{
 const {unstable_splitSqlQuery:split}=createRequire(import.meta.url)('wrangler')
 const list=split(readFileSync(new URL(name,dir),'utf8'))
 assert.equal(list.length,statements(name).length)
 assert.match(list.at(-1),/CREATE TRIGGER guard_part_total[\s\S]*\bEND\s*;?\s*$/)
})
test('0028 preserves all existing payments and supports old Worker writes',t=>{
 const db=legacy(t)
 apply(db,name)
 const file='0028_next_donor_account.sql'
 const {unstable_splitSqlQuery:split}=createRequire(import.meta.url)('wrangler')
 const list=split(readFileSync(new URL(file,dir),'utf8'))
 assert.equal(list.length,statements(file).length)
 const snapshot=()=>JSON.stringify(['parts','requests','match_events'].map(table=>
  db.prepare('SELECT * FROM '+table+' ORDER BY id').all().map(({payout,payoutUntil,payoutConsentAt,...r})=>{
   assert(!payout&&!payoutUntil&&!payoutConsentAt)
   return r
  })))
 const before=snapshot()
 for(const stmt of list)db.exec(stmt)
 assert.equal(snapshot(),before)
 db.exec("UPDATE parts SET payoutUntil=99999,accountOpenedAt=0 WHERE id='P2'; UPDATE parts SET accountOpenedAt=2,transferExpiresAt=600002 WHERE id='P2'")
 assert.equal(db.prepare("SELECT payoutUntil FROM parts WHERE id='P2'").get().payoutUntil,null)
 db.exec("DELETE FROM parts WHERE id='P3'; UPDATE requests SET payout='cipher',payoutUntil=99999 WHERE id='C1'")
 db.exec("INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev) VALUES('P5','C1','d5',2500,'offered',2,2,1)")
 assert.equal(db.prepare("SELECT payout FROM requests WHERE id='C1'").get().payout,null)
})
test('existing claims, gifts, payments and opened accounts are untouched',t=>{
 const db=legacy(t),read=()=>JSON.stringify([db.prepare('SELECT * FROM requests ORDER BY id').all(),db.prepare('SELECT id,parent,donor,amount,state,created,changed,rev,payment,accountOpenedAt FROM parts ORDER BY id').all()])
 const before=read()
 apply(db,name)
 assert.equal(read(),before)
 assert.equal(db.prepare('SELECT COUNT(*) n FROM parts WHERE transferExpiresAt IS NOT NULL OR reportedAt IS NOT NULL').get().n,0)
 assert.equal(db.prepare('SELECT COUNT(*) n FROM transfer_timeouts').get().n,0)
 // The previous Worker does not know the new columns. Its writes still work.
 db.exec("INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev) VALUES('C4','s4','c4',10000,0,10000,'ready',1,1,1)")
 const old=db.prepare("INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev) VALUES(?,'C4',?,?,'offered',1,1,1)")
 old.run('P5','d5',6000)
 assert.throws(()=>old.run('P6','d6',4001),/allocation exceeds claim/)
 old.run('P7','d7',4000)
 assert.match(JSON.stringify(db.prepare("EXPLAIN QUERY PLAN SELECT id FROM parts WHERE state='authorized' AND transferExpiresAt<=9 ORDER BY transferExpiresAt LIMIT 9").all()),/part_transfer/)
})
test('a failed migration leaves the previous schema usable',t=>{
 const db=legacy(t)
 db.exec('CREATE TABLE transfer_timeouts(x)')
 assert.throws(()=>apply(db,name))
 assert(!db.prepare('PRAGMA table_info(parts)').all().some(c=>c.name==='transferExpiresAt'))
 db.exec('DROP TABLE transfer_timeouts')
 apply(db,name)
})
test('the documented rollback turns unresolved shares into ordinary reports',t=>{
 const db=legacy(t)
 apply(db,name)
 db.exec(`UPDATE parts SET state='overdue',payment=NULL,transferExpiresAt=9 WHERE id='P2';
  INSERT INTO transfer_timeouts(id,parent,student,donor,amount,openedAt,deadline,expiredAt,studentAnswer,studentAt) VALUES('P2','C1','s1','d2',15000,5,9,9,'none',10)`)
 const guide=readFileSync(new URL('../docs/donation-transfer-timeout.md',import.meta.url),'utf8')
 const sql=guide.match(/<!-- rollback-sql -->\s*```sql\n([\s\S]*?)```/)?.[1]
 assert(sql,'rollback SQL must stay documented')
 db.exec(sql)
 assert.equal(db.prepare("SELECT state FROM parts WHERE id='P2'").get().state,'hold')
 const d=db.prepare("SELECT ref,parent,amount,student,donor,studentAnswer,closed FROM disputes").all()
 assert.deepEqual({...d[0]},{ref:'P2',parent:'C1',amount:15000,student:'s1',donor:'d2',studentAnswer:'none',closed:0})
 assert.equal(db.prepare('SELECT SUM(amount) n FROM parts WHERE parent=?').get('C1').n,50000)
 db.exec(sql)
 assert.equal(db.prepare('SELECT COUNT(*) n FROM disputes').get().n,1)
})

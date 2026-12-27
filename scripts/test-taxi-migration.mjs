// node --test scripts/test-taxi-migration.mjs
// Apply the actual SQL to a populated, disposable pre-0025 database.
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {createRequire} from 'node:module'
import test from 'node:test'

const dir=new URL('../drizzle/',import.meta.url)
const migration='0025_taxi_together.sql'
const roomsMigration='0026_taxi_rooms.sql'
test('Wrangler keeps each multi-statement taxi trigger intact during deployment',()=>{
 const {unstable_splitSqlQuery:split}=createRequire(import.meta.url)('wrangler')
 for(const [file,count] of [[migration,3],[roomsMigration,2]]){
  const sql=readFileSync(new URL(file,dir),'utf8')
  const statements=split(sql)
  assert.equal(statements.length,sql.split('--> statement-breakpoint').filter(s=>s.trim()).length)
  const triggers=statements.filter(q=>q.startsWith('CREATE TRIGGER'))
  assert.equal(triggers.length,count)
  for(const trigger of triggers)assert.match(trigger,/\bEND\s*;?\s*$/)
 }
})
const oldFiles=readdirSync(dir).filter(f=>/^\d{4}_.*\.sql$/.test(f)&&f<'0025_').sort()
function apply(db,file){
 const sql=readFileSync(new URL(file,dir),'utf8')
 db.exec('BEGIN')
 try{
  for(const stmt of sql.split('--> statement-breakpoint'))if(stmt.trim())db.exec(stmt)
  db.exec('COMMIT')
 }catch(e){db.exec('ROLLBACK');throw e}
}

function legacy(t){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 db.exec('PRAGMA foreign_keys=ON; PRAGMA recursive_triggers=ON')
 for(const file of oldFiles)apply(db,file)
 db.exec(`
  INSERT INTO settings(id,name,date,place,cap,contact,accepting,funding,rev)
   VALUES(1,'test','2026-12-28','test',30000,'test',1,0,12);
  INSERT INTO trips(id,destination,meeting,departure,state,sign,region,opensAt,closesAt) VALUES
   ('out','석계역','test',300,'open','SIGN1','서울',100,290),
   ('past','석계역','old',300,'ended','SIGN2','',NULL,NULL),
   ('pause','별내역','test',400,'paused','SIGN3','경기',100,380);
  INSERT INTO members(student,code,trip,team,arrived,stamp) VALUES
   ('leader','A','out',1,1,'a'),('rider','B','out',1,1,'b'),
   ('waiting','C','out',2,1,'c'),('coming','D','out',2,0,'d'),
   ('left','E',NULL,0,0,'e');
  INSERT INTO taxi_settlements(id,trip,team,leader,confirmed) VALUES
   ('frozen','out',1,'leader',1),('pending','out',2,'waiting',0);
  INSERT INTO taxi_passengers(student,settlement) VALUES ('leader','frozen'),('rider','frozen');
  INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev,settlement)
   VALUES('paid-out','leader','A',0,16000,16000,'pending',301,301,1,'frozen');
 `)
 assert.equal(db.prepare('SELECT count(*) n FROM requests').get().n,1)
 return db
}
const conflict=(db,sql,pattern)=>assert.throws(()=>db.exec(sql),pattern)
function integrity(db){
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
 assert.deepEqual(db.prepare(`SELECT name FROM sqlite_schema WHERE name IN ('members_next','passengers_next')`).all(),[])
}

test('0025 preserves legacy assignments, closed trips, claims and both settlement states',t=>{
 const db=legacy(t)
 const checks=[
  'SELECT * FROM settings','SELECT * FROM requests',
  'SELECT id,destination,meeting,departure,state,sign,region,opensAt,closesAt FROM trips ORDER BY id',
  'SELECT student,code,trip,team,arrived,stamp FROM members ORDER BY student',
  'SELECT id,trip,team,leader,confirmed FROM taxi_settlements ORDER BY id',
  'SELECT student,settlement FROM taxi_passengers ORDER BY student'
 ]
 const snapshot=()=>checks.map(sql=>db.prepare(sql).all())
 const old=snapshot()
 const sameStudent="INSERT INTO members(student,code,team,arrived,stamp) VALUES('leader','unused',0,0,'x')"
 const sameCode="INSERT INTO members(student,code,team,arrived,stamp) VALUES('extra','A',0,0,'x')"
 const sameDeparture="INSERT INTO trips(id,destination,meeting,departure,state,sign) VALUES('extra','석계역','test',300,'paused','TEST')"
 const samePassenger="INSERT INTO taxi_passengers(student,settlement) VALUES('leader','pending')"
 function uniqueness(){
  conflict(db,sameStudent,/UNIQUE constraint failed: members.student/)
  conflict(db,sameCode,/UNIQUE constraint failed: members.code/)
  conflict(db,sameDeparture,/UNIQUE constraint failed: trips./)
  conflict(db,samePassenger,/UNIQUE constraint failed: taxi_passengers.student/)
  conflict(db,"INSERT INTO taxi_settlements(id,trip,team,leader) VALUES('extra','out',1,'rider')",/UNIQUE constraint failed: taxi_settlements.trip/)
 }
 uniqueness()
 apply(db,migration)
 uniqueness()
 assert.deepEqual(snapshot(),old)
 for(const table of ['members','taxi_passengers','trips'])
  assert.equal(db.prepare(`SELECT count(*) n FROM ${table} WHERE direction IS NOT 'outbound'`).get().n,0)
 assert.deepEqual(db.prepare('SELECT * FROM trips WHERE selfService IS NOT 0').all(),[])
 assert.deepEqual(db.prepare('SELECT * FROM members WHERE signal IS NOT NULL OR approved IS NOT NULL OR ready IS NOT 0 OR attempts IS NOT 0').all(),[])
 assert.deepEqual(db.prepare('SELECT * FROM taxi_settlements WHERE round IS NOT NULL OR pin IS NOT NULL OR pinUntil IS NOT NULL').all(),[])
 integrity(db)
})

test('0026 preserves open, paused and ended trips and never reuses an emptied room number',t=>{
 const db=legacy(t)
 apply(db,migration)
 db.exec(`
  UPDATE members SET trip='out',team=5 WHERE student='left';
  INSERT INTO taxi_settlements(id,trip,team,leader,confirmed) VALUES('ended','past',7,'former',1);
  INSERT INTO taxi_alerts(id,trip,team,reason,at) VALUES('alert','pause',9,'unsafe',200);
 `)
 const snapshot=()=>['settings','members','taxi_settlements','taxi_passengers','taxi_alerts','requests'].map(
  table=>db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()
 )
 const before=snapshot()
 apply(db,roomsMigration)
 assert.deepEqual(snapshot(),before)
 const states=()=>db.prepare('SELECT id,state,lastTeam FROM trips ORDER BY id').all().map(t=>[t.id,t.state,t.lastTeam])
 assert.deepEqual(states(),[['out','open',5],['past','ended',7],['pause','paused',9]])
 db.exec(`
  UPDATE members SET trip=NULL,team=0 WHERE student='left';
  INSERT INTO members(student,code,trip,team,arrived,stamp)
   SELECT 'new','F',id,lastTeam+1,0,'f' FROM trips WHERE id='out';
 `)
 assert.equal(db.prepare("SELECT team FROM members WHERE student='new'").get().team,6)
 db.exec(`
  UPDATE members SET trip=NULL,team=0 WHERE student='new';
  UPDATE members SET trip='out',team=(SELECT lastTeam+1 FROM trips WHERE id='out') WHERE student='left';
  UPDATE members SET team=2 WHERE student='left';
 `)
 assert.deepEqual(states(),[['out','open',7],['past','ended',7],['pause','paused',9]])
 integrity(db)
})

test('0025 permits both directions but keeps seat, departure, claim, budget and alert limits',t=>{
 const db=legacy(t)
 apply(db,migration)
 db.exec(`
  INSERT INTO trips(id,destination,meeting,departure,state,sign,direction,selfService)
   VALUES('in','석계역','station',300,'paused','IN','inbound',1);
  INSERT INTO members(student,code,trip,team,arrived,stamp,direction)
   SELECT student,code,'in',team,1,stamp||'2','inbound' FROM members WHERE team=1;
  INSERT INTO taxi_settlements(id,trip,team,leader,confirmed) VALUES('school','in',1,'leader',1);
  INSERT INTO taxi_passengers(student,settlement,direction)
   SELECT student,'school','inbound' FROM taxi_passengers WHERE settlement='frozen';
 `)
 assert.equal(db.prepare(`SELECT count(*) n FROM taxi_passengers p JOIN taxi_settlements s ON s.id=p.settlement
  JOIN trips t ON t.id=s.trip AND t.direction=p.direction JOIN members m ON m.student=p.student
  AND m.direction=p.direction AND m.team=s.team AND m.trip=t.id WHERE s.confirmed=1`).get().n,4)
 conflict(db,"INSERT INTO members(student,code,team,arrived,stamp,direction) VALUES('extra','A',0,0,'z','inbound')",/members.code, members.direction/)
 conflict(db,"INSERT INTO members(student,code,team,arrived,stamp,direction) VALUES('leader','Z',0,0,'z','inbound')",/members.student, members.direction/)
 conflict(db,"INSERT INTO taxi_passengers(student,settlement,direction) VALUES('leader','school','inbound')",/taxi_passengers.student, taxi_passengers.direction/)
 const batch=`INSERT INTO trips(id,destination,meeting,departure,state,sign,direction,selfService) VALUES
  ('other','별내역','test',300,'paused','OTHER','inbound',1),
  ('repeat','석계역','test',300,'open','REPEAT','inbound',1)`
 conflict(db,batch,/UNIQUE constraint failed: trips./)
 assert.equal(db.prepare("SELECT count(*) n FROM trips WHERE id='other'").get().n,0)
 db.exec("UPDATE trips SET state='ended' WHERE id='in'")
 db.exec(batch)
 const claim=db.prepare(`INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev,settlement)
  VALUES(?,'leader',?,?,0,?,'pending',501,501,1,'school')`)
 assert.equal(claim.run('too-much','X',14001,14001).changes,0)
 assert.equal(claim.run('exact','Y',14000,14000).changes,1)
 conflict(db,"INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev,settlement) VALUES('dupe','leader','Z',1,0,1,'authorized',520,520,1,'school')",/UNIQUE constraint failed: requests.settlement/)
 const alert="INSERT INTO taxi_alerts(id,trip,team,reason,at) VALUES('alert2','out',1,'unsafe',102)"
 db.exec("INSERT INTO taxi_alerts(id,trip,team,reason,at) VALUES('alert1','out',1,'unsafe',101)")
 conflict(db,alert,/UNIQUE constraint failed: taxi_alerts.trip/)
 db.exec("UPDATE taxi_alerts SET seen=1 WHERE id='alert1'")
 db.exec(alert)
 integrity(db)
})

test('0025 invalidates only affected pending rosters and clears old votes on PIN rotation',t=>{
 const db=legacy(t)
 apply(db,migration)
 db.exec(`
  INSERT INTO trips(id,destination,meeting,departure,state,sign,direction,selfService)
   VALUES('in','석계역','station',300,'open','IN','inbound',1);
  INSERT INTO members(student,code,trip,team,arrived,stamp,direction)
   SELECT student,code,'in',team,1,stamp||'2','inbound' FROM members WHERE trip='out';
  INSERT INTO taxi_settlements(id,trip,team,leader,confirmed,round)
   VALUES('one','in',1,'leader',0,'first'),('two','in',2,'waiting',0,'second');
 `)
 const state=team=>db.prepare("SELECT round,pin,pinUntil FROM taxi_settlements WHERE trip='in' AND team=?").get(team)
 const cast=()=>{
  db.exec(`UPDATE taxi_settlements SET pin='1234',pinUntil=500 WHERE trip='in';
   UPDATE members SET attempts=3,approved=(SELECT round FROM taxi_settlements s WHERE s.trip=members.trip AND s.team=members.team) WHERE trip='in'`)
  return [state(1),state(2)]
 }
 function invalidated(team,prior){
  const current=state(team)
  assert(current.round&&current.round!==prior.round)
  assert.equal(current.pin,null)
  assert.equal(current.pinUntil,null)
  assert.equal(db.prepare("SELECT count(*) n FROM members WHERE trip='in' AND team=? AND (approved IS NOT NULL OR attempts<>0)").get(team).n,0)
 }
 const [one,two]=cast()
 db.exec("UPDATE members SET signal='looking',arrived=1 WHERE trip='in' AND student='leader'")
 assert.deepEqual(state(1),one)
 db.exec("INSERT INTO members(student,code,trip,team,arrived,stamp,direction) VALUES('extra','F','in',1,0,'f','inbound')")
 invalidated(1,one)
 assert.deepEqual(state(2),two)
 assert.equal(db.prepare("SELECT count(*) n FROM members WHERE trip='in' AND team=2 AND approved='second' AND attempts=3").get().n,2)
 db.exec("UPDATE members SET arrived=1 WHERE student='extra'")
 const before=cast()
 db.exec("UPDATE members SET team=2 WHERE student='extra'")
 invalidated(1,before[0])
 invalidated(2,before[1])
 const arrival=cast()
 db.exec("UPDATE members SET arrived=0 WHERE student='extra'")
 invalidated(2,arrival[1])
 assert.deepEqual(state(1),arrival[0])
 const leaving=cast()
 db.exec("UPDATE members SET trip=NULL,team=0 WHERE student='extra'")
 invalidated(2,leaving[1])
 cast()
 db.exec("UPDATE taxi_settlements SET round='rotated', pin='5678', pinUntil=600 WHERE id='one'")
 assert.equal(state(1).pin,'5678')
 assert.equal(state(1).pinUntil,600)
 assert.equal(db.prepare("SELECT count(*) n FROM members WHERE trip='in' AND team=1 AND approved IS NULL AND attempts=0").get().n,2)
 db.exec("UPDATE members SET trip=NULL,team=0,arrived=0 WHERE trip='out' AND team=1")
 assert.equal(db.prepare("SELECT count(*) n FROM taxi_settlements s JOIN taxi_passengers p ON s.id=p.settlement WHERE s.id='frozen' AND s.confirmed=1 AND s.round IS NULL").get().n,2)
 integrity(db)
})

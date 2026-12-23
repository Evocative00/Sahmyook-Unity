import {env} from 'cloudflare:workers'
import type {TaxiState,TripSlot,MyTrip,TeamInfo} from './data'

const q=(statement:string,...args:unknown[])=>env.DB!.prepare(statement).bind(...args)
const id=()=>crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase()
const result=(error:string,status=409)=>Response.json({error},{status,headers:{'Cache-Control':'no-store'}})
const ok=()=>Response.json({ok:true},{headers:{'Cache-Control':'no-store'}})
const text=(v:unknown)=>typeof v==='string'?v.trim():''
function koreanMinute(v:string){
 if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v))return NaN
 const ms=Date.parse(v+':00+09:00')
 return Number.isFinite(ms)&&new Date(ms+9*3600000).toISOString().slice(0,16)===v?ms:NaN
}
// Both joining and moving use the same admission window in the write statement.
// Confirmed groups can still meet, mark arrival and settle after admissions close.
const admitting="state='open' AND COALESCE(opensAt,0)<=? AND MIN(departure,COALESCE(closesAt,departure))>MAX(?,unixepoch()*1000)"
const approvedMail="SELECT code FROM student_mail WHERE student=? AND EXISTS (SELECT 1 FROM enrollments e WHERE e.student=student_mail.student AND e.state='approved')"
export async function boundCode(user:string){
 const verified=await q("SELECT code FROM members WHERE student=? AND code IN (SELECT code FROM tickets) UNION ALL "+approvedMail+" LIMIT 1",user,user).first<string>("code")
 return verified||(await q("SELECT t.code FROM tickets t JOIN requests r ON r.code=t.code WHERE r.student=? ORDER BY r.created DESC LIMIT 1",user).first<{code:string}>())?.code
}
export async function taxiState(user:string|null,operator:boolean):Promise<TaxiState>{
 const now=Date.now()
 // Show the first non-full, unconfirmed group in exactly the order used by joinSql.
 // Only aggregate seat counts leave this query. Location and signage stay private.
 const slots=(await q(`WITH seats AS (
    SELECT m.trip,m.team,COUNT(*) occupied,COALESCE(s.confirmed,0) departed
    FROM members m LEFT JOIN taxi_settlements s ON s.trip=m.trip AND s.team=m.team
    WHERE m.trip IS NOT NULL GROUP BY m.trip,m.team
  )
  SELECT t.id,t.destination,t.region,t.departure,t.opensAt,t.closesAt,t.state,
    COALESCE((SELECT occupied FROM seats WHERE trip=t.id AND departed=0 AND occupied<4 ORDER BY team LIMIT 1),0) occupancy,
    (SELECT COUNT(*) FROM seats WHERE trip=t.id AND departed=0 AND occupied=4) fullTeams,
    (SELECT COUNT(*) FROM seats WHERE trip=t.id AND departed=1) confirmedTeams
  FROM trips t WHERE t.state!='ended' AND (?=1 OR (t.departure>? AND t.state='open'))
  ORDER BY t.departure,t.destination`,+operator,now).all<TripSlot>()).results
 let verified=false,current:MyTrip|null=null,settlement:TaxiState['settlement']=null
 if(user){
  verified=Boolean(await boundCode(user))
  // Ending a trip clears live assignments. Count only the passengers recorded at departure.
  const frozen=await q("SELECT s.id,s.leader=p.student leader,t.destination,t.departure,s.team,"+
   "(SELECT COUNT(*) FROM taxi_passengers n WHERE n.settlement=s.id) size "+
   "FROM taxi_passengers p JOIN taxi_settlements s ON s.id=p.settlement JOIN trips t ON t.id=s.trip "+
   "WHERE p.student=? AND s.confirmed=1",user).first<{id:string;leader:number;destination:string;departure:number;team:number;size:number}>()
  if(frozen)settlement={...frozen,leader:!!frozen.leader}
  current=await q("SELECT t.id,t.destination,t.region,t.opensAt,t.closesAt,t.departure,t.meeting,t.state,t.sign,m.stamp,m.team,m.arrived,s.id settlementId,s.leader=m.student leader,s.confirmed,"+
   "(SELECT COUNT(*) FROM members n WHERE n.trip=m.trip AND m.team=n.team) size,(SELECT SUM(n.arrived) FROM members n WHERE n.trip=m.trip AND m.team=n.team) present "+
   "FROM members m JOIN trips t ON t.id=m.trip LEFT JOIN taxi_settlements s ON s.trip=m.trip AND s.team=m.team WHERE m.student=? AND t.state!='ended'",user).first<MyTrip>()
  if(current){
   current.leader=!!current.leader
   current.hasLeader=!!current.settlementId
   current.confirmed=!!current.confirmed
  }
  if(current&&!current.confirmed&&current.size!==2&&current.state==='open'&&(current.opensAt??0)<=now&&(current.closesAt??current.departure)>now){
   current.waitingTeam=await q("SELECT team FROM members WHERE trip=? AND team<>? GROUP BY team HAVING COUNT(*)=1 ORDER BY team LIMIT 1",current.id,current.team).first<number>('team')
  }
 }
 let groups:TeamInfo[]=[]
 if(operator){
  const meta=(await q("SELECT id,meeting,sign FROM trips WHERE state<>?",'ended').all<TripSlot>()).results
  for(const slot of slots)Object.assign(slot,meta.find(row=>row.id===slot.id))
  groups=(await q("SELECT m.trip,m.team,COUNT(*) size,SUM(m.arrived) present,s.id settlementId,s.confirmed FROM members m "+
   "LEFT JOIN taxi_settlements s ON s.trip=m.trip AND s.team=m.team WHERE m.trip IN (SELECT id FROM trips WHERE state<>?) GROUP BY m.trip,m.team ORDER BY m.team",'ended').all<TeamInfo>()).results
   .map(g=>({...g,hasLeader:!!g.settlementId,confirmed:!!g.confirmed}))
 }
 return{slots,verified,current,groups,settlement}
}

// Assign the first team with space and reserve its seat in one D1 statement.
const joinSql="INSERT INTO members(student,code,trip,team,arrived,stamp) "+
 "SELECT ?,k.code,t.id,COALESCE((SELECT n.team FROM members n WHERE n.trip=t.id AND NOT EXISTS(SELECT 1 FROM taxi_settlements s WHERE s.trip=n.trip AND s.team=n.team AND s.confirmed=1) GROUP BY n.team HAVING COUNT(*)<4 ORDER BY n.team LIMIT 1),(SELECT COALESCE(MAX(n.team),0)+1 FROM members n WHERE n.trip=t.id)),0,? "+
 "FROM trips t JOIN (SELECT code FROM tickets UNION ALL "+approvedMail+") k ON k.code=? WHERE t.id=? AND "+admitting+" "+
 "AND NOT EXISTS (SELECT 1 FROM taxi_passengers WHERE student=?) "+
 "AND NOT EXISTS (SELECT 1 FROM requests r WHERE r.code=k.code AND r.student<>?) "+
 "AND NOT EXISTS (SELECT 1 FROM members o WHERE o.code=k.code AND o.student<>?) "+
 "ON CONFLICT(student) DO UPDATE SET code=excluded.code,trip=excluded.trip,team=excluded.team,arrived=0,stamp=excluded.stamp "+
 "WHERE (members.code=excluded.code OR members.code LIKE 'mail:%') AND members.trip IS NULL"

// A representative who leaves or moves before departure gives up the role in the same transaction.
const releaseIfLeft=(user:string,trip:string)=>q("DELETE FROM taxi_settlements WHERE confirmed=0 AND leader=? AND trip=? "+
 "AND NOT EXISTS (SELECT 1 FROM members m WHERE m.student=taxi_settlements.leader AND m.trip=taxi_settlements.trip AND m.team=taxi_settlements.team)",user,trip)
const unlocked=" AND NOT EXISTS (SELECT 1 FROM taxi_settlements s WHERE s.trip=members.trip AND s.team=members.team AND s.confirmed=1)"

async function confirmDeparture(b:Record<string,unknown>,user:string|null,operator:boolean){
 const trip=text(b.trip),team=Number(b.team),size=Number(b.size),pending=text(b.settlementId)
 if(!operator&&!user)return result('학생 로그인 또는 비회원 개인 조회키를 확인해 주세요.',401)
 if(!Number.isSafeInteger(team)||team<1||!Number.isInteger(size)||size<2||size>4||!pending||b.consent!==true)return result('대표자와 실제 탑승 인원을 확인하세요.',400)
 // A fresh settlement number links only the membership snapshot made by this successful update.
 const settlement=id()
 const changes=await env.DB!.batch([
  q("UPDATE taxi_settlements SET id=?,confirmed=1 WHERE id=? AND confirmed=0 AND trip=? AND team=? "+
    "AND EXISTS(SELECT 1 FROM trips t WHERE t.id=taxi_settlements.trip AND t.state<>'ended') "+
    "AND EXISTS(SELECT 1 FROM members m WHERE m.trip=taxi_settlements.trip AND m.team=taxi_settlements.team AND m.student=taxi_settlements.leader AND (?=1 OR (m.student=? AND m.stamp=?))) "+
    "AND (SELECT COUNT(*) FROM members m WHERE m.trip=taxi_settlements.trip AND m.team=taxi_settlements.team)=? "+
    "AND NOT EXISTS(SELECT 1 FROM members m LEFT JOIN taxi_passengers p ON p.student=m.student WHERE m.trip=taxi_settlements.trip AND m.team=taxi_settlements.team AND (m.arrived<>1 OR p.student IS NOT NULL))",
    settlement,pending,trip,team,+operator,user,text(b.stamp),size),
  q("INSERT INTO taxi_passengers(student,settlement) SELECT m.student,s.id FROM taxi_settlements s JOIN members m ON m.trip=s.trip AND m.team=s.team WHERE s.id=? AND s.confirmed=1 AND s.trip=? AND s.team=?",settlement,trip,team)
 ])
 return changes[0].meta.changes?ok():result('대표자만 출발을 확정할 수 있습니다. 모든 조원의 도착 표시와 현재 인원을 확인하세요.')
}
export async function taxiAction(b:Record<string,unknown>,user:string|null,admin:boolean){
 const action=b.action,trip=text(b.trip),now=Date.now()
 if(action==='taxiConfirm')return confirmDeparture(b,user,admin&&!user)
 if(action==='taxiCreate'||action==='taxiState'){
  if(!admin)return result('운영자 전용입니다.',403)
  if(action==='taxiCreate'){
   const meeting=text(b.meeting),destination=text(b.destination),when=text(b.departure),region=text(b.region)
   if([b.opensAt,b.closesAt,b.region].some(v=>v!=null&&typeof v!=='string')||region.length>20||/[\u0000-\u001f]/.test(region))return result('권역과 모집 시간을 확인하세요. 권역은 20자까지 입력할 수 있어요.',400)
   if(!meeting||!destination||meeting.length>70||destination.length>40||/[\r\n]/.test(meeting+destination)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(when))return result('공통 도착지, 집결 장소와 출발 시각을 확인하세요.',400)
   const departure=koreanMinute(when)
   if(!Number.isFinite(departure)||departure<=now)return result('출발 시각은 한국 시각 기준으로 현재 이후여야 합니다.',400)
   const opensAt=text(b.opensAt)?koreanMinute(text(b.opensAt)):null
   const closesAt=text(b.closesAt)?koreanMinute(text(b.closesAt)):null
   const end=closesAt??departure
   if(!Number.isFinite(end)||end<=now||end>departure||(opensAt!==null&&(!Number.isFinite(opensAt)||opensAt>=end)))
    return result('모집 시작은 마감보다 빨라야 하고, 마감은 현재 이후부터 출발 시각까지로 정해 주세요.',400)
   if(b.checked!==true)return result('현장 운영과 안전 안내를 확인하세요.',400)
   const r=await q("INSERT OR IGNORE INTO trips(id,destination,meeting,departure,state,sign,region,opensAt,closesAt) SELECT ?,?,?,?,'paused',?,?,?,? FROM settings WHERE id=1 AND contact<>'' AND date<>''",id(),destination,meeting,departure,id().slice(0,5),region,opensAt,closesAt).run()
   return r.meta.changes?ok():result('먼저 행사 날짜와 공개 문의처를 저장하고, 같은 도착지와 시간이 이미 등록됐는지 확인하세요.')
  }
  const target=text(b.state)
  if(!['open','paused','ended'].includes(target))return result('올바르지 않은 상태입니다.',400)
  const state=text(b.previous)
  if(target==='ended'){
   // Close admission and release the group without releasing the student's code to a different device.
   const batch=await env.DB!.batch([q("UPDATE trips SET state='ended' WHERE id=? AND state=? AND state!='ended'",trip,state),
     q("DELETE FROM taxi_settlements WHERE confirmed=0 AND trip=? AND EXISTS(SELECT 1 FROM trips WHERE id=? AND state='ended')",trip,trip),
     q("UPDATE members SET trip=NULL,team=0,arrived=0 WHERE trip=? AND EXISTS(SELECT 1 FROM trips WHERE id=? AND state='ended')",trip,trip)])
   return batch[0].meta.changes?ok():result('회차가 바뀌었습니다. 새로고침해 주세요.')
  }
  const status=await q("UPDATE trips SET state=? WHERE id=? AND state=? AND state!='ended' AND (?='paused' OR (COALESCE(closesAt,departure)>? AND EXISTS(SELECT 1 FROM settings WHERE id=1 AND contact<>'' AND date<>'')))",target,trip,state,target,now).run()
  return status.meta.changes?ok():result('출발 시각, 행사 날짜와 문의처를 확인하고 새로고침해 주세요.')
 }
 if(!user)return result('학생 로그인 또는 비회원 개인 조회키를 확인해 주세요.',401)
 if(action==='taxiJoin'){
  if(b.consent!==true)return result('동행 안내를 확인해 주세요.',400)
  const code=await boundCode(user)||text(b.code).replace(/[-\s]/g,'').toUpperCase()
  if(!/^(?:[\dA-F]{12}|mail:[a-f0-9]{32})$/.test(code))return result('현장 코드 12자리를 확인하세요.',400)
  const at=Date.now()
  const r=await q(joinSql,user,id(),user,code,trip,at,at,user,user,user).run()
  return r.meta.changes?ok():result('학생 확인 상태, 중복 참여 또는 회차 마감 여부를 확인해 주세요.')
 }
 if(action==='taxiLead'){
  if(typeof b.leader!=='boolean')return result('대표 신청 여부를 선택하세요.',400)
  const stamp=text(b.stamp)
  const r=b.leader
   ?await q("INSERT OR IGNORE INTO taxi_settlements(id,trip,team,leader,confirmed) SELECT ?,m.trip,m.team,m.student,0 "+
     "FROM members m JOIN trips t ON t.id=m.trip WHERE m.student=? AND m.trip=? AND m.stamp=? AND t.state<>'ended' "+
     "AND (SELECT COUNT(*) FROM members n WHERE n.trip=m.trip AND n.team=m.team) BETWEEN 2 AND 4 "+
     "AND NOT EXISTS(SELECT 1 FROM taxi_passengers p WHERE p.student=m.student) "+
     "AND NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.student=m.student AND e.state='alumni')",id(),user,trip,stamp).run()
   :await q("DELETE FROM taxi_settlements WHERE id=? AND leader=? AND trip=? AND confirmed=0 "+
     "AND EXISTS(SELECT 1 FROM members m WHERE m.trip=taxi_settlements.trip AND m.team=taxi_settlements.team AND m.student=? AND m.stamp=?)",text(b.settlementId),user,trip,user,stamp).run()
  if(!r.meta.changes&&b.leader&&await q("SELECT 1 FROM enrollments WHERE student=? AND state='alumni'",user).first())
   return result('동문 인증 회원은 공동 택시비를 신청할 수 없어 대표를 맡을 수 없습니다. 다른 조원이 대표를 맡아 주세요.')
  return r.meta.changes?ok():result('대표자 또는 조 구성이 변경되었습니다. 새로고침 후 확인하세요.')
 }
 if(action==='taxiMove'){
  const team=Number(b.team)
  if(!Number.isSafeInteger(team)||team<1||b.consent!==true)return result('조 이동을 다시 확인하세요.',400)
  // Commit a voluntary move only while the other student is still alone.
  const [r]=await env.DB!.batch([q("UPDATE members SET team=?,stamp=? WHERE student=? AND trip=? AND stamp=? AND team<>? "+
   "AND EXISTS(SELECT 1 FROM trips WHERE id=? AND "+admitting+") "+
   "AND (SELECT COUNT(*) FROM members n WHERE n.trip=members.trip AND n.team=members.team)<>2 "+
   "AND (SELECT COUNT(*) FROM members n WHERE n.trip=members.trip AND n.team=?)=1"+unlocked,
   team,id(),user,trip,text(b.stamp),team,trip,now,now,team),releaseIfLeft(user,trip)])
  return r.meta.changes?ok():result('인원이 바뀌어 이동하지 않았습니다. 현재 조를 확인해 주세요.')
 }
 if(action==='taxiLeave'||action==='taxiArrive'){
  const stamp=text(b.stamp)
  const r=action==='taxiLeave'?(await env.DB!.batch([q("UPDATE members SET trip=NULL,team=0,arrived=0 WHERE student=? AND trip=? AND stamp=?"+unlocked,user,trip,stamp),releaseIfLeft(user,trip)]))[0]
   :await q("UPDATE members SET arrived=? WHERE student=? AND trip=? AND stamp=? AND EXISTS(SELECT 1 FROM trips WHERE id=? AND state!='ended')"+unlocked,b.arrived===true?1:0,user,trip,stamp,trip).run()
  return r.meta.changes?ok():result('동행 상태가 바뀌었습니다. 마이페이지에서 확인하세요.')
 }
 return result('지원하지 않는 작업입니다.',400)
}

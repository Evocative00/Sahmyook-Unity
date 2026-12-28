import {env} from 'cloudflare:workers'
import {eligibleAccounts,eligibleStudent} from './eligibility-server'
import type {TaxiState,TripSlot,MyTrip,TeamInfo,TaxiAlert,TaxiSettlement,TaxiRoom} from './data'
import {meetingAction,meetingDetails} from './taxi-meeting-server'
import {dailyParent} from './taxi-daily-server'
import {findStation,networkAnchor,networkMeeting} from './taxi-stations'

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
// Operator ids have 12 characters. Student-selected departures retain the
// operator id as their prefix, so they cannot become schedules themselves.
const studentTrip=(alias:'t'|'r')=>`(length(${alias}.id)=25 AND substr(${alias}.id,13,1)='_')`
const customTrip=studentTrip('t')
// Ordinary child suffixes are uppercase hexadecimal. S marks a catalog station.
const networkTrip="(length(t.id)=25 AND substr(t.id,13,2)='_S')"
const leadTime=10*60_000
const sourceOpen=`length(p.id)=12 AND p.state='open' AND p.selfService=1 AND trim(p.meeting)<>''
 AND p.opensAt IS NOT NULL AND p.closesAt=p.departure-${leadTime}
 AND (date(p.opensAt/1000,'unixepoch','+9 hours')=date(p.departure/1000,'unixepoch','+9 hours') OR (${dailyParent}))
 AND EXISTS(SELECT 1 FROM settings WHERE id=1 AND trim(contact)<>'' AND date<>'')`
// A separate operator schedule owns its station for the entire Korean day,
// including when paused or ended. Check this on both creation and admission.
const operatorDay=(source:'p'|'t')=>`r.direction=${source}.direction AND NOT ${studentTrip('r')}
 AND date(r.departure/1000,'unixepoch','+9 hours')=date(${source}.departure/1000,'unixepoch','+9 hours')`
const networkAllowed=(destination:'t.destination'|'c.destination')=>`
 p.destination='${networkAnchor.replaceAll("'","''")}' AND ${destination}<>p.destination
 AND NOT EXISTS(SELECT 1 FROM trips r WHERE ${operatorDay('p')} AND r.destination=${destination})`
// Pausing or ending the source stops new admissions without disrupting existing groups.
const parentAllows=`(NOT ${customTrip} OR EXISTS(SELECT 1 FROM trips p
 WHERE p.id=substr(t.id,1,12) AND ${sourceOpen}
 AND t.direction=p.direction AND t.opensAt=p.opensAt AND t.closesAt=t.departure-${leadTime}
 AND ((NOT ${networkTrip} AND t.destination=p.destination AND t.meeting=p.meeting AND t.departure<p.departure)
   OR (${networkTrip} AND ${networkAllowed('t.destination')} AND t.selfService=1 AND t.departure<=p.departure
    AND (t.direction='inbound' OR t.meeting=p.meeting)))))`
const verifiedStudent=async(user:string)=>!!await q('SELECT 1 WHERE '+eligibleStudent('?'),user).first()
export async function taxiState(user:string|null,operator:boolean):Promise<TaxiState>{
 const now=Date.now()
 const verified=user?await verifiedStudent(user):false
 // Guests retain the aggregate counts. Only verified students can browse
 // room numbers and sizes, in the same snapshot and window as the totals.
 const slots:TripSlot[]=(await q(`WITH seats AS (
    SELECT m.trip,m.team,COUNT(*) occupied,COALESCE(s.confirmed,0) departed
    FROM members m LEFT JOIN taxi_settlements s ON s.trip=m.trip AND s.team=m.team
    WHERE m.trip IS NOT NULL GROUP BY m.trip,m.team
  )
  SELECT t.id,t.direction,t.selfService,t.destination,t.region,t.departure,t.opensAt,t.closesAt,t.state,
    CASE WHEN ?=1 AND ${admitting} AND ${parentAllows} THEN (
      SELECT json_group_array(json_object('team',team,'size',occupied)) FROM (
        SELECT team,occupied FROM seats WHERE trip=t.id AND departed=0 AND occupied<4 ORDER BY team
      )
    ) END roomList,
    CASE WHEN ?=1 AND t.destination=? AND t.closesAt>?
     AND EXISTS(SELECT 1 FROM trips p WHERE p.id=t.id AND ${sourceOpen}) THEN (
      SELECT json_group_array(DISTINCT r.destination) FROM trips r WHERE ${operatorDay('t')}
    ) END stationList,
    COALESCE((SELECT occupied FROM seats WHERE trip=t.id AND departed=0 AND occupied<4 ORDER BY team LIMIT 1),0) occupancy,
    (SELECT COUNT(*) FROM seats WHERE trip=t.id AND departed=0 AND occupied=4) fullTeams,
    (SELECT COUNT(*) FROM seats WHERE trip=t.id AND departed=1) confirmedTeams
  FROM trips t WHERE t.state!='ended' AND (?=1 OR (t.departure>? AND t.state='open'
    AND ${parentAllows} AND (NOT ${customTrip} OR EXISTS(SELECT 1 FROM seats WHERE trip=t.id))))
  ORDER BY t.departure,t.destination`,+verified,now,now,+verified,networkAnchor,now,+operator,now)
  .all<TripSlot&{roomList:string|null;stationList:string|null}>()).results
  .map(({roomList,stationList,...t})=>{
   // Only public catalog names are safe to return for unavailable routes.
   if(stationList)t.reservedStations=(JSON.parse(stationList) as string[]).filter(name=>findStation(name)?.name===name)
   return {...t,selfService:!!t.selfService,...(roomList?{rooms:JSON.parse(roomList) as TaxiRoom[]}:{})}
  })
 let currents:MyTrip[]=[],settlements:TaxiSettlement[]=[]
 if(user){
  // Ending a trip clears live assignments. Count only the passengers recorded at departure.
  const frozen=await q("SELECT s.id,s.leader=p.student leader,t.destination,t.direction,t.departure,s.team,"+
   "(SELECT COUNT(*) FROM taxi_passengers n WHERE n.settlement=s.id) size "+
   "FROM taxi_passengers p JOIN taxi_settlements s ON s.id=p.settlement JOIN trips t ON t.id=s.trip "+
   "WHERE p.student=? AND s.confirmed=1 ORDER BY t.departure",user).all<TaxiSettlement>()
  settlements=frozen.results.map(x=>({...x,leader:!!x.leader}))
  currents=(await q("SELECT t.id,t.direction,t.selfService,t.destination,t.region,t.opensAt,t.closesAt,t.departure,t.meeting,CASE WHEN "+parentAllows+" THEN t.state ELSE 'paused' END state,t.sign,m.stamp,m.team,m.arrived,s.id settlementId,s.leader=m.student leader,s.confirmed,"+
   "(SELECT COUNT(*) FROM members n WHERE n.trip=m.trip AND m.team=n.team) size,(SELECT SUM(n.arrived) FROM members n WHERE n.trip=m.trip AND m.team=n.team) present "+
   "FROM members m JOIN trips t ON t.id=m.trip AND m.direction=t.direction LEFT JOIN taxi_settlements s ON s.trip=m.trip AND s.team=m.team WHERE m.student=? AND t.state!='ended' ORDER BY coalesce(s.confirmed,0),t.departure",user).all<MyTrip>()).results
  for(const current of currents){
   current.selfService=!!current.selfService
   current.leader=!!current.leader
   current.hasLeader=!!current.settlementId
   current.confirmed=!!current.confirmed
   if(verified&&!current.confirmed&&current.selfService)await meetingDetails(current,user,now)
   const regroup=current.selfService&&now>=current.departure&&now<current.departure+900000
   if(verified&&!current.confirmed&&current.size!==2&&current.state==='open'&&(current.opensAt??0)<=now&&(regroup||(current.closesAt??current.departure)>now)){
    current.waitingTeam=await q("SELECT team FROM members WHERE trip=? AND team<>?"+unlocked+" GROUP BY team HAVING COUNT(*)=1 ORDER BY team LIMIT 1",current.id,current.team).first<number>('team')
   }
  }
 }
 let groups:TeamInfo[]=[],alerts:TaxiAlert[]|undefined
 if(operator){
  alerts=(await q("SELECT a.id,a.trip,t.destination,t.direction,t.departure,a.team,a.reason,a.at FROM taxi_alerts a JOIN trips t ON t.id=a.trip WHERE a.seen=0 ORDER BY a.at DESC LIMIT 100").all<TaxiAlert>()).results
  const meta=(await q("SELECT id,meeting,sign FROM trips WHERE state<>?",'ended').all<TripSlot>()).results
  for(const slot of slots)Object.assign(slot,meta.find(row=>row.id===slot.id))
  groups=(await q("SELECT m.trip,m.team,COUNT(*) size,SUM(m.arrived) present,s.id settlementId,s.confirmed FROM members m "+
   "LEFT JOIN taxi_settlements s ON s.trip=m.trip AND s.team=m.team WHERE m.trip IN (SELECT id FROM trips WHERE state<>?) GROUP BY m.trip,m.team ORDER BY m.team",'ended').all<TeamInfo>()).results
   .map(g=>({...g,hasLeader:!!g.settlementId,confirmed:!!g.confirmed}))
 }
 return{slots,verified,current:currents[0]??null,currents,groups,settlements,settlement:settlements.find(x=>x.leader)??settlements[0]??null,alerts}
}

// NULL target is an explicit create, never a fallback. Triggers advance the
// trip's high-water mark on insert and rejoin, so a stale link cannot point
// to a new room after everyone leaves. Capacity is checked in the same write.
const joinSql=(selection:string)=>"INSERT INTO members(student,code,trip,team,arrived,stamp,direction,marker) "+
 "SELECT ?,k.code,t.id,COALESCE(choice.target,t.lastTeam+1),0,?,t.direction,lower(hex(randomblob(8))) "+
 "FROM trips t JOIN ("+eligibleAccounts+") k ON k.student=? CROSS JOIN (SELECT ? AS target) choice WHERE "+selection+" AND "+admitting+" AND "+parentAllows+" "+
 "AND (choice.target IS NULL OR ((SELECT COUNT(*) FROM members n WHERE n.trip=t.id AND n.team=choice.target) BETWEEN 1 AND 3 "+
 "AND NOT EXISTS (SELECT 1 FROM taxi_settlements s WHERE s.trip=t.id AND s.team=choice.target AND s.confirmed=1))) "+
 "AND (t.selfService=0 OR ?=1) "+
 "AND NOT EXISTS (SELECT 1 FROM taxi_passengers WHERE student=? AND direction=t.direction) "+
 "AND NOT EXISTS (SELECT 1 FROM requests r WHERE r.code=k.code AND r.student<>?) "+
 "AND NOT EXISTS (SELECT 1 FROM members o WHERE o.code=k.code AND o.student<>?) "+
 "ON CONFLICT(student,direction) DO UPDATE SET code=excluded.code,trip=excluded.trip,team=excluded.team,arrived=0,stamp=excluded.stamp,marker=excluded.marker,signal=NULL,approved=NULL,ready=0,attempts=0 "+
 "WHERE members.trip IS NULL"

// During the 23:45 handoff, never allow the new source to book the previous day.
const sameDay="date(c.at/1000,'unixepoch','+9 hours')=date(p.departure/1000,'unixepoch','+9 hours')"
// The uniqueness index excludes ended departures. Check *all* states to
// prevent a new custom time from reopening a closed or ended departure.
const addCustom=`INSERT INTO trips(id,destination,meeting,departure,direction,state,sign,region,opensAt,closesAt,selfService)
 SELECT ?,p.destination,p.meeting,c.at,p.direction,'open',?,p.region,p.opensAt,c.at-${leadTime},1
 FROM trips p CROSS JOIN (SELECT ? AS at) c
 WHERE p.id=? AND ${sourceOpen} AND ${sameDay} AND p.opensAt<=? AND c.at-${leadTime}>MAX(?,unixepoch()*1000)
 AND c.at<p.departure AND NOT EXISTS(SELECT 1 FROM trips x
  WHERE x.direction=p.direction AND x.destination=p.destination AND x.departure=c.at)`
// Exact departure uses the original slot. Concurrent requests for an earlier
// minute share one child slot but each creates its own room via lastTeam.
const selectedTime=`t.departure=? AND EXISTS(SELECT 1 FROM trips p WHERE p.id=? AND ${sourceOpen}
 AND t.destination=p.destination AND (t.id=p.id OR (${customTrip} AND substr(t.id,1,12)=p.id)))`

// A catalog trip can leave at the anchor's last minute too. Only the station
// name comes from the picker. The server supplies its region and meeting point.
const addStation=`INSERT INTO trips(id,destination,meeting,departure,direction,state,sign,region,opensAt,closesAt,selfService)
 SELECT ?,c.destination,CASE WHEN p.direction='inbound' THEN ? ELSE p.meeting END,
  c.at,p.direction,'open',?,?,p.opensAt,c.at-${leadTime},1
 FROM trips p CROSS JOIN (SELECT ? AS at,? AS destination) c
 WHERE p.id=? AND ${sourceOpen} AND ${sameDay} AND ${networkAllowed('c.destination')}
 AND p.opensAt<=? AND c.at-${leadTime}>MAX(?,unixepoch()*1000) AND c.at<=p.departure
 AND NOT EXISTS(SELECT 1 FROM trips x
  WHERE x.direction=p.direction AND x.destination=c.destination AND x.departure=c.at)`
const selectedStation=`t.departure=? AND t.destination=? AND ${networkTrip} AND substr(t.id,1,12)=?`

// A representative who leaves or moves before departure gives up the role in the same transaction.
const releaseIfLeft=(user:string,trip:string)=>q("DELETE FROM taxi_settlements WHERE confirmed=0 AND leader=? AND trip=? "+
 "AND NOT EXISTS (SELECT 1 FROM members m WHERE m.student=taxi_settlements.leader AND m.trip=taxi_settlements.trip AND m.team=taxi_settlements.team)",user,trip)
const unlocked=" AND NOT EXISTS (SELECT 1 FROM taxi_settlements s WHERE s.trip=members.trip AND s.team=members.team AND s.confirmed=1)"

async function confirmDeparture(b:Record<string,unknown>,user:string|null,operator:boolean){
 const trip=text(b.trip),team=Number(b.team),size=Number(b.size),pending=text(b.settlementId)
 if(!operator&&!user)return result('학교 계정으로 먼저 로그인해 주세요.',401)
 if(!Number.isSafeInteger(team)||team<1||!Number.isInteger(size)||size<2||size>4||!pending||b.consent!==true)return result('대표자와 실제 탑승 인원을 확인하세요.',400)
 // A fresh settlement number links only the membership snapshot made by this successful update.
 const settlement=id()
 const changes=await env.DB!.batch([
  q("UPDATE taxi_settlements SET id=?,confirmed=1,pin=NULL,pinUntil=NULL WHERE id=? AND confirmed=0 AND trip=? AND team=? "+
    "AND EXISTS(SELECT 1 FROM trips t WHERE t.id=taxi_settlements.trip AND t.state<>'ended' AND (t.selfService=0 OR (?=0 AND taxi_settlements.round=? AND taxi_settlements.pin IS NOT NULL AND taxi_settlements.pinUntil>max(?,unixepoch()*1000) AND "+
    "NOT EXISTS(SELECT 1 FROM members a WHERE a.trip=taxi_settlements.trip AND a.team=taxi_settlements.team AND a.approved IS NOT taxi_settlements.round)))) "+
    "AND EXISTS(SELECT 1 FROM members m WHERE m.trip=taxi_settlements.trip AND m.team=taxi_settlements.team AND m.student=taxi_settlements.leader AND (?=1 OR (m.student=? AND m.stamp=?))) "+
    "AND (SELECT COUNT(*) FROM members m WHERE m.trip=taxi_settlements.trip AND m.team=taxi_settlements.team)=? "+
    "AND NOT EXISTS(SELECT 1 FROM members m LEFT JOIN taxi_passengers p ON p.student=m.student AND p.direction=m.direction WHERE m.trip=taxi_settlements.trip AND m.team=taxi_settlements.team AND (m.arrived<>1 OR p.student IS NOT NULL OR NOT "+eligibleStudent('m.student')+"))",
    settlement,pending,trip,team,+operator,text(b.round),Date.now(),+operator,user,text(b.stamp),size),
  q("INSERT INTO taxi_passengers(student,settlement,direction) SELECT m.student,s.id,m.direction FROM taxi_settlements s JOIN members m ON m.trip=s.trip AND m.team=s.team WHERE s.id=? AND s.confirmed=1 AND s.trip=? AND s.team=? AND changes()=1",settlement,trip,team)
 ])
 return changes[0].meta.changes?ok():result('대표자만 출발을 확정할 수 있습니다. 모든 조원의 재학 인증과 도착 표시, 현재 인원을 확인하세요.')
}
export async function taxiAction(b:Record<string,unknown>,user:string|null,admin:boolean){
 const action=b.action,trip=text(b.trip),now=Date.now()
 // A member can always leave or give up a pending role. An operator can
 // confirm on site only if every passenger passes the same eligibility check.
 if((action==='taxiJoin'||action==='taxiMove'||action==='taxiArrive'||
   (action==='taxiLead'&&b.leader===true)||(action==='taxiConfirm'&&!(admin&&!user)))&&
   (!user||!await verifiedStudent(user)))return result('학교 이메일과 수윙스 재학 인증을 먼저 마쳐 주세요.',403)
 if(action==='taxiConfirm')return confirmDeparture(b,user,admin&&!user)
 if(action==='taxiAlertRead'){
  if(!admin)return result('운영자 전용입니다.',403)
  const r=await q('UPDATE taxi_alerts SET seen=1 WHERE id=? AND seen=0',text(b.id)).run()
  return r.meta.changes?ok():result('이미 확인한 신고입니다.')
 }
 if(action==='taxiPauseRecruitment'){
  if(!admin)return result('운영자 전용입니다.',403)
  if(b.checked!==true)return result('전체 모집 중단을 확인해 주세요.',400)
  // Block admissions through the parent. Leave riders, room counters and settlements intact.
  await q(`UPDATE trips AS t SET state='paused' WHERE state='open' AND NOT ${customTrip}
   AND COALESCE(closesAt,departure)>?`,now).run()
  return ok()
 }
 if(action==='taxiCreate'||action==='taxiBatch'||action==='taxiState'){
  if(!admin)return result('운영자 전용입니다.',403)
  if(action!=='taxiState'){
   if(b.checked!==true)return result('만남 장소와 안전 안내를 확인하세요.',400)
   const items=action==='taxiCreate'?[b]:b.trips
   if(!Array.isArray(items)||items.length<1||items.length>20)return result('한 번에 1~20개 회차를 만들어 주세요.',400)
   const rows=[]
   for(const b of items){
   if(!b||typeof b!=='object'||Array.isArray(b))return result('회차를 확인하세요.',400)
   const direction=b.direction===undefined&&action==='taxiCreate'?'outbound':b.direction
   if(direction!=='inbound'&&direction!=='outbound')return result('학교행 또는 귀가행을 선택하세요.',400)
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
   rows.push({id:id(),destination,meeting,departure,direction,sign:id().slice(0,5),region,opensAt,closesAt})
   }
   // A single INSERT is atomic, including on duplicate or concurrent submissions.
   try{
    const r=await q(`INSERT INTO trips(id,destination,meeting,departure,direction,state,sign,region,opensAt,closesAt,selfService)
     SELECT value->>'id',value->>'destination',value->>'meeting',value->>'departure',value->>'direction','paused',
            value->>'sign',value->>'region',value->>'opensAt',value->>'closesAt',1 FROM json_each(?)
     WHERE EXISTS(SELECT 1 FROM settings WHERE id=1 AND contact<>'' AND date<>'')`,JSON.stringify(rows)).run()
    return r.meta.changes===rows.length?ok():result('먼저 행사 날짜와 공개 문의처를 저장하세요.')
   }catch(e){
    if(/UNIQUE constraint failed/i.test(String(e)))return result('방향과 역, 시간이 같은 회차가 있어 저장하지 않았어요. 중복을 확인해 주세요.')
    throw e
   }
  }
  const target=text(b.state)
  if(!['open','paused','ended'].includes(target))return result('올바르지 않은 상태입니다.',400)
  const state=text(b.previous)
  if(target==='ended'){
   // Close admission and release the group without releasing the student's code to a different device.
   const batch=await env.DB!.batch([q("UPDATE trips SET state='ended' WHERE id=? AND state=? AND state!='ended'",trip,state),
     q("DELETE FROM taxi_settlements WHERE confirmed=0 AND trip=? AND EXISTS(SELECT 1 FROM trips WHERE id=? AND state='ended')",trip,trip),
     q("UPDATE members SET trip=NULL,team=0,arrived=0 WHERE trip=? AND EXISTS(SELECT 1 FROM trips WHERE id=? AND state='ended')",trip,trip),
     // An empty student time keeps its room counter until its source ends.
     // Only retire empty times. Existing riders still need their meeting page.
     q(`UPDATE trips AS t SET state='ended' WHERE ${customTrip} AND substr(t.id,1,12)=? AND t.state<>'ended'
       AND EXISTS(SELECT 1 FROM trips WHERE id=? AND state='ended')
       AND NOT EXISTS(SELECT 1 FROM members WHERE trip=t.id)`,trip,trip)])
   return batch[0].meta.changes?ok():result('회차가 바뀌었습니다. 새로고침해 주세요.')
  }
  const status=await q("UPDATE trips SET state=? WHERE id=? AND state=? AND state!='ended' AND (?='paused' OR ((selfService=0 OR ?=1) AND COALESCE(closesAt,departure)>? AND EXISTS(SELECT 1 FROM settings WHERE id=1 AND contact<>'' AND date<>'')))",target,trip,state,target,+(b.checked===true),now).run()
  return status.meta.changes?ok():result('출발 시각, 행사 날짜와 문의처를 확인하고 새로고침해 주세요.')
 }
 if(!user)return result('학교 계정으로 먼저 로그인해 주세요.',401)
 if(['taxiSignal','taxiAlert','taxiPin','taxiAgree','taxiRelease'].includes(String(action))){
  if(action!=='taxiAlert'&&!await verifiedStudent(user))return result('재학 인증을 확인해 주세요.',403)
  return meetingAction(b,user,now)
 }
 if(action==='taxiJoin'){
  if(b.consent!==true)return result('동행 안내를 확인해 주세요.',400)
  const requested=b.departure
  const station=typeof b.station==='string'?findStation(b.station):undefined
  // A previous Worker must reject a catalog POST rather than book its parent station.
  const catalog=b.mode==='createStation'
  if((catalog||b.station!==undefined)&&(!catalog||!station||station.name!==b.station||requested===undefined))
   return result('새 방을 만들 때 역 목록에서 역과 출발 시각을 선택해 주세요.',400)
  const creating=b.mode==='create'||catalog
  if(requested!==undefined&&(!creating||typeof requested!=='number'||!Number.isSafeInteger(requested)||requested%60_000!==0))
   return result('새 방을 만들 때만 출발 시각을 분 단위로 선택할 수 있어요.',400)
  let target:number|null
  if(creating&&b.team===undefined)target=null
  else if(b.mode==='join'&&typeof b.team==='number'&&Number.isSafeInteger(b.team)&&b.team>0)target=b.team
  else return result('새로고침 후 참여할 방을 선택하거나 새 방을 만들어 주세요.')
  const at=Date.now()
  const join=(selection:string,...args:(number|string)[])=>q(joinSql(selection),user,id(),user,target,...args,at,at,+(b.sharing===true),user,user,user)
  if(requested!==undefined){
   if(b.sharing!==true)return result('동행 정보 공유에 동의하려면 새로고침 후 다시 신청해 주세요.')
   if(requested<=at+leadTime)return result('현재 시각보다 10분 넘게 남은 출발 시각을 선택해 주세요.')
   const child=trip+'_'+(station?'S'+id().slice(1):id())
   const sign=id().slice(0,5)
   const [,joined]=await env.DB!.batch([
    station?q(addStation,child,networkMeeting(station.name),sign,station.region,requested,station.name,trip,at,at)
     :q(addCustom,child,sign,requested,trip,at,at),
    station?join(selectedStation,requested,station.name,trip):join(selectedTime,requested,trip),
    // A conditional membership insert may be a no-op. Remove only our
    // never-used slot, not an empty slot that must keep its lastTeam.
    q("DELETE FROM trips WHERE id=? AND lastTeam=0 AND NOT EXISTS(SELECT 1 FROM members WHERE trip=trips.id)",child)
   ])
   return joined.meta.changes?ok():result('선택한 시각에 방을 만들 수 없어요. 모집 시간과 같은 방향의 참여 내역을 확인해 주세요.')
  }
  const r=await join('t.id=?',trip).run()
  if(r.meta.changes)return ok()
  if(b.sharing!==true)return result('동행 정보 공유에 동의하려면 새로고침 후 다시 신청해 주세요.')
  return result(target===null?'방을 만들지 못했어요. 같은 방향에 이미 참여했거나 모집이 끝났는지 확인해 주세요.':'선택한 방에 참여할 수 없어요. 새로고침 후 빈자리와 내 참여 상태를 확인해 주세요.')
 }
 if(action==='taxiLead'){
  if(typeof b.leader!=='boolean')return result('대표 신청 여부를 선택하세요.',400)
  const stamp=text(b.stamp)
  const r=b.leader
   ?await q("INSERT OR IGNORE INTO taxi_settlements(id,trip,team,leader,confirmed,round) SELECT ?,m.trip,m.team,m.student,0,lower(hex(randomblob(12))) "+
     "FROM members m JOIN trips t ON t.id=m.trip WHERE m.student=? AND m.trip=? AND m.stamp=? AND t.state<>'ended' AND "+eligibleStudent('m.student')+" "+
     "AND (SELECT COUNT(*) FROM members n WHERE n.trip=m.trip AND n.team=m.team) BETWEEN 2 AND 4 "+
     "AND NOT EXISTS(SELECT 1 FROM taxi_passengers p WHERE p.student=m.student AND p.direction=m.direction) "+
     "AND (t.selfService=0 OR (m.arrived=1 AND t.departure<=unixepoch()*1000+900000)) "+
     "AND NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.student=m.student AND e.state='alumni')",id(),user,trip,stamp).run()
   :await q("DELETE FROM taxi_settlements WHERE id=? AND leader=? AND trip=? AND confirmed=0 "+
     "AND EXISTS(SELECT 1 FROM members m WHERE m.trip=taxi_settlements.trip AND m.team=taxi_settlements.team AND m.student=? AND m.stamp=?)",text(b.settlementId),user,trip,user,stamp).run()
  if(!r.meta.changes&&b.leader&&await q("SELECT 1 FROM enrollments WHERE student=? AND state='alumni'",user).first())
   return result('동문 인증 회원은 공동 택시비를 신청할 수 없어 대표를 맡을 수 없습니다. 다른 조원이 대표를 맡아 주세요.')
  return r.meta.changes?ok():result('대표자 또는 조 구성이 변경되었습니다. 새로고침 후 확인하세요.')
 }
 if(action==='taxiMove'){
  const team=b.team
  if(typeof team!=='number'||!Number.isSafeInteger(team)||team<1||b.consent!==true)return result('조 이동을 다시 확인하세요.',400)
  // Commit a voluntary move only while the other student is still alone.
  const [r]=await env.DB!.batch([q("UPDATE members SET team=?,stamp=?,approved=NULL,attempts=0,arrived=0,ready=0,signal=NULL,marker=lower(hex(randomblob(8))) WHERE student=? AND trip=? AND stamp=? AND team<>? "+
   "AND EXISTS(SELECT 1 FROM trips t WHERE t.id=? AND "+parentAllows+" AND (("+admitting+") OR (selfService=1 AND state='open' AND departure<=unixepoch()*1000 AND departure+900000>unixepoch()*1000))) "+
   "AND (SELECT COUNT(*) FROM members n WHERE n.trip=members.trip AND n.team=members.team)<>2 "+
   "AND (SELECT COUNT(*) FROM members n WHERE n.trip=members.trip AND n.team=? AND NOT EXISTS(SELECT 1 FROM taxi_settlements s WHERE s.trip=n.trip AND s.team=n.team AND s.confirmed=1))=1"+unlocked,
   team,id(),user,trip,text(b.stamp),team,trip,now,now,team),releaseIfLeft(user,trip)])
  return r.meta.changes?ok():result('인원이 바뀌어 이동하지 않았습니다. 현재 조를 확인해 주세요.')
 }
 if(action==='taxiLeave'||action==='taxiArrive'){
  const stamp=text(b.stamp)
  const r=action==='taxiLeave'?(await env.DB!.batch([q("UPDATE members SET trip=NULL,team=0,arrived=0 WHERE student=? AND trip=? AND stamp=?"+unlocked,user,trip,stamp),releaseIfLeft(user,trip)]))[0]
   :await q("UPDATE members SET arrived=?,signal=?,ready=1 WHERE student=? AND trip=? AND stamp=? AND EXISTS(SELECT 1 FROM trips WHERE id=? AND state!='ended' AND (selfService=0 OR departure<=unixepoch()*1000+900000))"+unlocked,b.arrived===true?1:0,b.arrived===true?'here':null,user,trip,stamp,trip).run()
  return r.meta.changes?ok():result('동행 상태가 바뀌었습니다. 마이페이지에서 확인하세요.')
 }
 return result('지원하지 않는 작업입니다.',400)
}

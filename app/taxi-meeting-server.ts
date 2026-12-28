import {env} from 'cloudflare:workers'
import type {MyTrip,TaxiSignal} from './data'

const q=(s:string,...params:unknown[])=>env.DB!.prepare(s).bind(...params)
const text=(v:unknown)=>typeof v==='string'?v.trim():''
const reply=(error?:string,status=409)=>Response.json(error?{error}:{ok:true},{status:error?status:200,headers:{'Cache-Control':'no-store'}})
const stale='조 구성이 바뀌었거나 처리할 수 없는 상태예요. 새로고침하고 다시 확인해 주세요.'
const names=['토끼','고래','곰','고양이']
const signals:TaxiSignal[]=['here','walking','late','looking','calling','cancel','ready']
// Prefix the existing signal so a proposal cannot check anyone in, remove the
// late grace period, or change a boarding vote. Normal signals replace both.
const releaseAfter="CASE WHEN signal IN ('late','fallback:late') THEN 600000 ELSE 300000 END"

// Only return a roster to an active member. No seat tokens or student keys
// leave the query, and only the elected representative can see the PIN.
export async function meetingDetails(t:MyTrip,user:string,now:number){
 const {results}=await q(`SELECT m.student=? me, m.student=s.leader leader, m.arrived,m.marker,m.ready,m.seat,
   substr(m.signal,1,9)='fallback:' fallback,
   CASE WHEN m.signal IN ('calling','fallback:calling') AND m.student IS NOT s.leader THEN NULL
    WHEN substr(m.signal,1,9)='fallback:' THEN nullif(substr(m.signal,10),'') ELSE m.signal END signal,
   m.approved=s.round approved,s.round,s.pinUntil,
   CASE WHEN s.leader=? AND s.pinUntil>? THEN s.pin END pin,
   (m.arrived=0 AND ?>=t.departure+${releaseAfter}) removable
   FROM members m JOIN trips t ON t.id=m.trip
   LEFT JOIN taxi_settlements s ON s.trip=m.trip AND s.team=m.team
   WHERE m.trip=? AND m.team=? AND coalesce(s.confirmed,0)=0 AND EXISTS(
     SELECT 1 FROM members self WHERE self.trip=m.trip AND self.team=m.team AND self.student=? AND self.stamp=?)
   ORDER BY m.rowid`,user,user,now,now,t.id,t.team,user,t.stamp)
  .all<{me:number;leader:number;arrived:number;marker:string;seat:number|null;signal:TaxiSignal|null;fallback:number|null;ready:number;approved:number;round:string|null;pin:string|null;pinUntil:number|null;removable:number}>()
 if(!results.length)return
 t.round=results[0].round||t.sign
 t.pinUntil=results[0].pinUntil||undefined
 t.pin=results[0].pin||undefined
 t.roster=results.map((m,i)=>({alias:names[m.seat??i],me:!!m.me,leader:!!m.leader,arrived:!!m.arrived,signal:m.signal,...(m.fallback?{fallback:true}:{}),ready:!!m.ready,approved:!!m.approved&&(m.pinUntil??0)>now}))
 t.removable=results.filter(m=>m.removable).length
 if(t.removable)t.removalKey=results.filter(m=>m.removable).map(m=>m.marker).join(',')
 t.size=t.roster.length
 t.present=t.roster.filter(p=>p.arrived).length
}

const active=`student=? AND trip=? AND stamp=? AND EXISTS(
 SELECT 1 FROM trips t WHERE t.id=members.trip AND t.selfService=1 AND t.state<>'ended')
 AND NOT EXISTS(SELECT 1 FROM taxi_settlements s WHERE s.trip=members.trip AND s.team=members.team AND s.confirmed=1)`
const pinQuery=`SELECT s.pin FROM taxi_settlements s WHERE s.trip=members.trip AND s.team=members.team
 AND s.round=? AND s.confirmed=0 AND s.pinUntil>max(?,unixepoch()*1000)`

export async function meetingAction(b:Record<string,unknown>,user:string,now:number){
 const trip=text(b.trip),stamp=text(b.stamp),round=text(b.round)
 if(b.action==='taxiAlert'){
  const reason=text(b.reason)
  if(!['unsafe','missing','other'].includes(reason))return reply('신고 사유를 선택해 주세요.',400)
  const alert=await q(`INSERT OR IGNORE INTO taxi_alerts(id,trip,team,reason,at)
   SELECT ?,trip,team,?,? FROM members WHERE student=? AND trip=? AND stamp=?`,
   crypto.randomUUID(),reason,now,user,trip,stamp).run()
  return alert.meta.changes?reply():reply('접수 중인 신고가 있거나 조가 변경됐어요. 위급할 때는 112로 신고하세요.')
 }
 if(b.action==='taxiSignal'){
  if(b.signal==='fallback'||b.signal==='fallbackOff'){
   const r=await (b.signal==='fallbackOff'
    ?q(`UPDATE members SET signal=nullif(substr(signal,10),'') WHERE ${active} AND substr(signal,1,9)='fallback:'`,user,trip,stamp)
    :q(`UPDATE members SET signal='fallback:'||coalesce(signal,'')
      WHERE ${active} AND signal IS NOT 'cancel' AND coalesce(substr(signal,1,9),'')<>'fallback:'
      AND EXISTS(SELECT 1 FROM trips t WHERE t.id=members.trip AND t.departure<=?)
      AND EXISTS(SELECT 1 FROM members m WHERE m.trip=members.trip AND m.team=members.team AND m.student<>members.student)
      AND EXISTS(SELECT 1 FROM members m WHERE m.trip=members.trip AND m.team=members.team AND m.arrived=0)`,
     user,trip,stamp,now+900000)).run()
   return r.meta.changes?reply():reply(stale)
  }
  const signal=text(b.signal) as TaxiSignal
  if(!signals.includes(signal))return reply('목록에서 상태를 선택해 주세요.',400)
  const r=await q(`UPDATE members SET signal=?,ready=?,arrived=CASE
   WHEN ?='here' THEN 1 WHEN ? IN ('walking','late','cancel') THEN 0 ELSE arrived END
   WHERE ${active} AND (? IN ('ready','cancel') OR EXISTS(SELECT 1 FROM trips t WHERE t.id=members.trip AND t.departure<=?))
   AND (?<>'calling' OR EXISTS(SELECT 1 FROM taxi_settlements s WHERE s.trip=members.trip AND s.team=members.team AND s.leader=members.student))`,
   signal,+(signal!=='cancel'),signal,signal,user,trip,stamp,signal,now+900000,signal).run()
  return r.meta.changes?reply():reply(stale)
 }
 if(b.action==='taxiPin'){
  // Rotate the round along with the PIN. The round trigger clears all votes
  // and failed tries atomically, even if an earlier device is still online.
  const pin=String(1000+crypto.getRandomValues(new Uint32Array(1))[0]%9000)
  const r=await q(`UPDATE taxi_settlements SET round=lower(hex(randomblob(12))),pin=?,pinUntil=?
   WHERE trip=? AND round=? AND leader=? AND confirmed=0
   AND EXISTS(SELECT 1 FROM members m JOIN trips t ON t.id=m.trip WHERE t.selfService=1 AND t.state<>'ended'
    AND m.trip=taxi_settlements.trip AND m.team=taxi_settlements.team AND m.student=? AND m.stamp=? AND t.departure<=?)
   AND (SELECT count(*) FROM members m WHERE m.trip=taxi_settlements.trip AND m.team=taxi_settlements.team) BETWEEN 2 AND 4
   AND NOT EXISTS(SELECT 1 FROM members m WHERE m.trip=taxi_settlements.trip AND m.team=taxi_settlements.team AND m.arrived<>1)`,
   pin,now+300000,trip,round,user,user,stamp,now+900000).run()
  return r.meta.changes?reply():reply('대표가 맞는지, 모든 일행이 도착했는지 확인해 주세요.')
 }
 if(b.action==='taxiAgree'){
  if(b.consent===false){
   const r=await q(`UPDATE members SET approved=NULL WHERE ${active} AND approved=?`,user,trip,stamp,round).run()
   return r.meta.changes?reply():reply(stale)
  }
  const pin=text(b.pin)
  if(b.consent!==true||!/^\d{4}$/.test(pin))return reply('대표 화면의 네 자리 번호와 탑승 동의를 확인해 주세요.',400)
  // Validate and consume an attempt in the same conditional write.
  const row=await q(`UPDATE members SET approved=CASE WHEN (${pinQuery})=? THEN ? ELSE NULL END, attempts=attempts+1
   WHERE ${active} AND arrived=1 AND attempts<5 AND approved IS NOT ? AND (${pinQuery}) IS NOT NULL
   RETURNING approved,attempts`,round,now,pin,round,user,trip,stamp,round,round,now).first<{approved:string|null;attempts:number}>()
  if(!row||row.attempts>=5&&!row.approved)return reply('번호가 만료됐거나 입력 횟수를 초과했어요. 조원과 확인하고 대표에게 새 번호를 요청하세요.')
  return row.approved===round?reply():reply('번호가 일치하지 않아요. 대표 화면을 다시 확인해 주세요.')
 }
 if(b.action==='taxiRelease'&&b.consent===true){
  // No automatic boarding or removal of people who have checked in. A
  // late passenger keeps their place for an additional five minutes.
  const [r]=await env.DB!.batch([
   q(`WITH missing AS MATERIALIZED (SELECT rowid,marker FROM members WHERE trip=? AND arrived=0 AND team=(
     SELECT m.team FROM members m JOIN trips t ON t.id=m.trip LEFT JOIN taxi_settlements s ON s.trip=m.trip AND s.team=m.team
      WHERE m.student=? AND m.trip=? AND m.stamp=? AND m.arrived=1 AND t.selfService=1 AND t.state<>'ended'
      AND coalesce(s.round,t.sign)=? AND coalesce(s.confirmed,0)=0)
    AND (SELECT departure FROM trips WHERE id=members.trip)+${releaseAfter}<=? ORDER BY rowid)
    UPDATE members SET trip=NULL,team=0,approved=NULL,ready=0,signal=NULL WHERE rowid IN(SELECT rowid FROM missing)
    AND (SELECT group_concat(marker) FROM missing)=?`,trip,user,trip,stamp,round,now,text(b.removalKey)),
   q(`DELETE FROM taxi_settlements WHERE trip=? AND confirmed=0 AND NOT EXISTS(
      SELECT 1 FROM members m WHERE m.student=taxi_settlements.leader AND m.team=taxi_settlements.team AND m.trip=taxi_settlements.trip)`,trip)
  ])
  return r.meta.changes?reply():reply('출발 5분 뒤부터 미도착자를 정리할 수 있어요. 지각 표시는 10분까지 기다려 주세요.')
 }
 return reply('참여 상태를 확인해 주세요.',400)
}

import {env} from 'cloudflare:workers'

// R is outside the hex namespace of one-off operator trips. Only an explicitly
// provisioned all-day parent can carry a route over to the next Seoul day.
// Its children are ordinary, fixed departures, including around midnight.
export const dailyParent=`length(p.id)=12 AND substr(p.id,1,1)='R'
 AND p.closesAt=p.opensAt+86400000 AND p.departure=p.closesAt+600000
 AND time(p.departure/1000,'unixepoch','+9 hours')='23:55:00'`

export async function renewTaxiDays(now:number){
 const seoul=now+9*3600_000
 const end=Math.floor(seoul/86400000)*86400000+86400000-9*3600_000-15*60000
 if(now<end-2*3600_000||now>=end)return
 // Both hourly runs use the same guarded INSERT. A concurrent full pause
 // either stops the source before the insert or also pauses tomorrow's rows.
 // Do not replace a manually configured route, even if it has been ended.
 await env.DB!.prepare(`INSERT INTO trips(id,direction,destination,meeting,region,selfService,state,sign,opensAt,closesAt,departure)
  SELECT 'R'||substr(upper(hex(randomblob(6))),1,11),p.direction,p.destination,p.meeting,p.region,1,
   CASE WHEN p.state='open' THEN 'open' ELSE 'paused' END,substr(upper(hex(randomblob(3))),1,5),
   p.closesAt,p.closesAt+86400000,p.departure+86400000
  FROM trips p WHERE ${dailyParent} AND p.selfService=1 AND p.closesAt=? AND trim(p.meeting)<>''
   AND EXISTS(SELECT 1 FROM settings WHERE id=1 AND date<>'' AND trim(contact)<>'' AND stage<>'closed')
   AND EXISTS(SELECT 1 FROM trips a WHERE a.direction=p.direction AND a.closesAt=p.closesAt
    AND length(a.id)=12 AND substr(a.id,1,1)='R' AND a.state='open' AND a.selfService=1)
   AND NOT EXISTS(SELECT 1 FROM trips r WHERE r.destination=p.destination AND r.direction=p.direction
    AND length(r.id)=12 AND r.departure>=p.closesAt+900000 AND r.departure<p.closesAt+87300000)`).bind(end).run()
}

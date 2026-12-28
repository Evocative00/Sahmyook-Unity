import type {DisputeHistory,PartyHistory} from './data'

// Only read these internal identifiers for the console, in the same batch as its
// cases. There is no match_events.parent, and a released part may be gone.
export const historyQuery=`WITH releases AS (
 SELECT student,donor,closed FROM disputes WHERE state='released' AND reviewed>0 AND closed>0
)
SELECT id,student,donor,ref,parent,opened AS at,
 CASE WHEN state='released' AND reviewed>0 THEN closed ELSE 0 END AS released
 FROM disputes
UNION ALL
SELECT NULL,e.student,e.donor,e.ref,coalesce(p.parent,t.parent),e.at,0
 FROM match_events e
 LEFT JOIN parts p ON p.id=e.ref
 LEFT JOIN transfer_timeouts t ON t.id=e.ref
 WHERE e.kind='matched' AND e.at>(SELECT min(closed) FROM releases)
 AND (e.student IN (SELECT student FROM releases) OR e.donor IN (SELECT donor FROM releases))`

export type HistoryRow={
 id:string|null;student:string;donor:string;ref:string;parent:string|null;at:number;released:number
}

export function buildDisputeHistory(rows:HistoryRow[]):DisputeHistory{
 const cases=rows.filter(r=>r.id).sort((a,b)=>b.at-a.at)
 const parents=new Map(cases.map(c=>[c.ref,c.parent]))
 const releases=cases.filter(c=>c.released>0).sort((a,b)=>a.released-b.released)
 const matches=rows.filter(r=>!r.id).sort((a,b)=>a.at-b.at)
 function groups(role:'student'|'donor'){
  const parties=new Map<string,PartyHistory>()
  for(const c of cases){
   if(!c[role])continue
   if(!parties.has(c[role]))parties.set(c[role],{ids:[],rematches:[]})
   parties.get(c[role])!.ids.push(c.id!)
  }
  // Each release can explain at most one later connection, and vice versa.
  // Separate grants on the same application are not automatically rematches.
  const pending=new Map<string,HistoryRow[]>()
  const key=(r:HistoryRow)=>role==='student'?r.parent||parents.get(r.ref):r.donor
  const seen=new Set<string>()
  let next=0
  for(const m of matches){
   while(next<releases.length&&releases[next].released<m.at){
    const c=releases[next++],k=key(c)
    if(!k||!c[role])continue
    if(!pending.has(k))pending.set(k,[])
    pending.get(k)!.push(c)
   }
   const k=key(m)
   if(!k||seen.has(m.ref))continue
   seen.add(m.ref)
   const queue=pending.get(k)
   if(!queue?.length||queue[0][role]!==m[role]||queue[0].ref===m.ref)continue
   const c=queue.shift()!
   parties.get(c[role])!.rematches.push({caseId:c.id!,ref:m.ref,at:m.at})
  }
  return [...parties.values()]
 }
 return {student:groups('student'),donor:groups('donor')}
}

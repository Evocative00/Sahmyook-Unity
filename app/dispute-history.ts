import type {Dispute,DisputeHistory,DisputeParty,PartyHistory} from './data'

// Index the full snapshot once. Searching or paging the desk must not trim history.
export function historyIndex(cases:Dispute[],history?:DisputeHistory){
 const byId=new Map(cases.map(c=>[c.id,c]))
 function index(role:DisputeParty){
  const groups=new Map<string,PartyHistory>()
  for(const group of history?.[role]||[])for(const id of group.ids)groups.set(id,group)
  return groups
 }
 return {byId,student:index('student'),donor:index('donor')}
}
export type HistoryIndex=ReturnType<typeof historyIndex>

export function previousCases(index:HistoryIndex,current:Dispute,role:DisputeParty){
 const group=index[role].get(current.id)
 if(!group)return null
 const rematches=new Map(group.rematches.filter(m=>m.at<=current.opened).map(m=>[m.caseId,m]))
 // A new review is a new dispute row for the same transfer. Keep the original
 // reporter and the most recent review, counting that connection just once.
 const links=new Map<string,{first:Dispute;last:Dispute}>()
 for(const id of group.ids){
  const c=index.byId.get(id)
  if(!c||c.ref===current.ref||c.opened>=current.opened||c.automatic||c.role==='auto'||
     (c.state==='released'&&!c.reviewed))continue
  const link=links.get(c.ref)
  if(link)link.first=c
  else links.set(c.ref,{first:c,last:c})
 }
 return Array.from(links.values(),({first,last})=>({first,last,rematch:rematches.get(last.id)}))
}

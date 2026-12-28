import {states,type RecordView} from './data'

export function koreaStamp(ms:number) {
  return ms ? new Date(ms+9*3600000).toISOString().slice(0,19).replace('T',' ') : ''
}

export function matchesId(r:RecordView, query:string) {
  const term=query.replace(/[\s-]/g,'').toUpperCase()
  return !term || [r.id,r.settlement,...(r.parts||[]).map(p=>p.id)].some(id=>id?.toUpperCase().includes(term))
}

export const statusFilters = {
  all:'전체 상태', unchecked:'미대조', checked:'대조 완료', progress:'후원 진행 중',
  waiting:'후원 대기액 있음', hold:'입금 문제 신고', unconfirmed:'입금 미확인액 있음', partial:'일부 수령 마감',
  done:'전액 수령', pending:'증빙 검토 중', excluded:'반려·취소', mismatch:'금액 불일치'
}
export type LedgerFilter={term:string; kind:string; from:string; to:string; status:keyof typeof statusFilters}
export const defaultFilter:LedgerFilter={term:'',kind:'',from:'',to:'',status:'all'}

export const claimKinds={personal:'개인',inbound:'개인 · 오는 길',outbound:'개인 · 귀갓길',both:'개인 · 왕복',taxi:'조별 택시'}
export function claimKind(r:RecordView):keyof typeof claimKinds{
  if(r.settlement)return 'taxi'
  if(r.inbound)return r.outbound?'both':'inbound'
  return r.outbound?'outbound':'personal'
}

// One row per claim. A live split may have both money received and money still waiting.
export function ledger(request:RecordView) {
  const {state,amount,parts=[],reconciliation}=request
  const approved=['pending','cancelled','rejected'].includes(state)?0:amount
  const received=state==='done'?amount:request.received||0
  const final=state==='done'||state==='partial'||state==='unconfirmed'
  const connections=parts.length?parts:['offered','authorized','overdue','sent','hold','done','unconfirmed'].includes(state)?[request]:[]
  const hold=connections.some(p=>p.state==='hold')
  let active=0, paid=0, unconfirmed=0
  for(const p of connections){
    if(p.state==='done')paid+=p.amount
    else if(p.state==='unconfirmed')unconfirmed+=p.amount
    else active+=p.amount
  }
  // Closed, unconfirmed transfers remain assigned even while other shares are live.
  const rest=approved-received-active-unconfirmed
  // A late transfer report pauses new matching just as a dispute does.
  const paused=hold||!!request.frozen
  const waiting=state==='ready'&&!paused?rest:0
  const blocked=state==='ready'&&paused?rest:0
  const shortfall=state==='partial'||state==='unconfirmed'?rest:0
  const mismatch=received!==paid || rest<0 || rest!==waiting+blocked+shortfall ||
    (final&&active!==0) || (state==='done'&&received<=0) ||
    (state==='partial'&&(received<=0||shortfall<=0||unconfirmed!==0)) ||
    (state==='unconfirmed'&&unconfirmed<=0)
  const eligible=final&&received>0&&!mismatch
  const checked=eligible&&!!reconciliation?.checked
  const unchecked=eligible&&!checked
  const label=hold?'입금 문제 신고':state==='ready'&&request.frozen?'송금 확인 필요':state==='ready'&&active?'후원 진행 중':state==='ready'&&received?'일부 수령 · 후원 대기':states[state]
  const review=mismatch?'금액 불일치':checked?'대조 완료':unchecked?'미대조':final||!approved?'대상 외':'마감 전'
  return {request,connections,approved,received,active,waiting,blocked,unconfirmed,shortfall,hold,checked,unchecked,eligible,mismatch,label,review}
}
export type LedgerRow=ReturnType<typeof ledger>

export function totals(rows:LedgerRow[]) {
  const sum={count:rows.length,approved:0,received:0,active:0,waiting:0,blocked:0,unconfirmed:0,shortfall:0,
    checked:0,unchecked:0,eligible:0,checkedAmount:0,uncheckedAmount:0,mismatch:0}
  for(const r of rows){
    for(const k of ['approved','received','active','waiting','blocked','unconfirmed','shortfall'] as const)sum[k]+=r[k]
    if(r.checked){sum.checked++;sum.checkedAmount+=r.received}
    if(r.unchecked){sum.unchecked++;sum.uncheckedAmount+=r.received}
    if(r.eligible)sum.eligible++
    if(r.mismatch)sum.mismatch++
  }
  return sum
}

export function filterLedger(rows:LedgerRow[],f:LedgerFilter) {
  return rows.filter(row=>{
    const r=row.request
    if(f.kind&&(f.kind==='personal'?!!r.settlement:claimKind(r)!==f.kind))return false
    if(!matchesId(r,f.term))return false
    const day=koreaStamp(r.created).slice(0,10)
    if((f.from&&day<f.from)||(f.to&&day>f.to))return false
    switch(f.status){
      case 'all':return true
      case 'progress':return row.active>0
      case 'waiting':return row.waiting>0
      case 'unconfirmed':return row.unconfirmed>0
      case 'excluded':return ['rejected','cancelled'].includes(r.state)
      case 'partial':case 'pending':case 'done':return r.state===f.status
      default:return row[f.status]
    }
  })
}

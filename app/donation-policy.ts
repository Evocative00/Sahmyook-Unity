import type {RecordView} from './data'

// The 0018 D1 insert guard enforces the same limit even on a Worker rollback.
export const pendingReceiptLimit=3

export function donationPolicy(giving:Pick<RecordView,'state'>[]){
 const pending=giving.filter(g=>g.state==='sent').length
 const blocked=giving.some(g=>g.state==='hold')?'hold' as const:
  giving.some(g=>g.state==='overdue')?'overdue' as const:
  giving.some(g=>g.state==='offered'||g.state==='authorized')?'active' as const:
  pending>=pendingReceiptLimit?'limit' as const:null
 return {pending,blocked}
}

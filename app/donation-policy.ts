import type {RecordView} from './data'

// The D1 insert guard also enforces this default for non-exempt donors.
export const pendingReceiptLimit=3

export function donationPolicy(giving:Pick<RecordView,'state'>[],exempt=false){
 const pending=giving.filter(g=>g.state==='sent').length
 const blocked=giving.some(g=>g.state==='hold')?'hold' as const:
  giving.some(g=>g.state==='overdue')?'overdue' as const:
  giving.some(g=>g.state==='offered'||g.state==='authorized')?'active' as const:
  !exempt&&pending>=pendingReceiptLimit?'limit' as const:null
 return {pending,blocked}
}

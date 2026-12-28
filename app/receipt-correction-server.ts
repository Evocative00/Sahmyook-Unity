import {env} from 'cloudflare:workers'
import {parentUpdate,recordDispute,reopenParent} from './dispute-server'
import {changeNotices} from './match-server'
import {openLateSql} from './transfer-sql'

type ClosedConnection={id:string;rev:number;parent?:string;student:string;donor:string|null;amount:number;state:string}
const q=(sql:string,...params:unknown[])=>env.DB!.prepare(sql).bind(...params)

// Only the most recent automatic, undisputed closure can be corrected directly.
// Keep the original case, the payment allocation and both parties' history.
export async function correctReceipt(r:ClosedConnection,action:'receive'|'report',body:Record<string,unknown>,
 role:'student'|'donor',now:number){
 const parent=r.parent||r.id,received=action==='receive'
 if(!r.donor||received&&role!=='student')return false
 const source=r.parent?
  "parent=? AND EXISTS(SELECT 1 FROM requests r WHERE r.id=parts.parent AND r.student=? AND r.state IN ('ready','unconfirmed'))":
  'id=? AND student=? AND NOT EXISTS(SELECT 1 FROM parts p WHERE p.parent=requests.id)'
 const change=q(`UPDATE ${r.parent?'parts':'requests'} SET state=?,changed=?,rev=rev+1
  WHERE id=? AND rev=? AND state='unconfirmed' AND donor=? AND amount=? AND ${source}
    AND EXISTS(SELECT 1 FROM match_events WHERE ref=? AND kind='receiptClosed')
    AND EXISTS(SELECT 1 FROM disputes d WHERE d.ref=? AND d.parent=? AND d.role='auto'
      AND d.state='unconfirmed' AND d.closed>0 AND d.student=? AND d.donor=? AND d.amount=?
      AND NOT EXISTS(SELECT 1 FROM disputes n WHERE n.ref=d.ref AND (n.rowid>d.rowid OR n.closed=0)))
    ${received?'AND NOT '+openLateSql('?'):''}`,
   received?'done':'hold',now,r.id,r.rev,r.donor,r.amount,parent,r.student,
   r.id,r.id,parent,r.student,r.donor,r.amount,...(received?[parent]:[]))
 const batch=[change,...changeNotices(action,r,now)]
 if(!received)batch.push(recordDispute(body,r,role,now))
 if(r.parent)batch.push(received?parentUpdate(parent,now):reopenParent(parent,now))
 // Reconciliation is an operator's check of a particular amount. Invalidate
 // that check within this transaction so it cannot suppress a later report.
 batch.push(q(`INSERT INTO reconciliation_log(id,version,checked,amount,at)
  SELECT id,version+1,0,amount,? FROM reconciliation_log
  WHERE id=? AND checked=1 AND version=(SELECT MAX(version) FROM reconciliation_log WHERE id=?)
    AND changes()>0`,now,parent,parent))
 const [result]=await env.DB!.batch(batch)
 return result.meta.changes===1
}

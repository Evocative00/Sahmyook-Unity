import {openLateSql} from './transfer-sql.ts'

// Aliases are internal SQL identifiers. Missing reportedAt is the old
// pre-deadline format, where the transition to sent wrote changed instead.
export const sentAt=(part?:string,parent='r')=>part?`COALESCE(${part}.reportedAt,${part}.changed)`:`${parent}.changed`

// Only the reported connection is counted or closed. An independent split
// on the same claim can still be a real transfer while another is disputed.
export function normalSent(part?:string,parent='r'){
 const item=part||parent,at=sentAt(part,parent)
 const source=part?`(${item}.transferExpiresAt IS NULL OR ${at}<${item}.transferExpiresAt)`:
  `${parent}.received=0 AND NOT EXISTS(SELECT 1 FROM parts child WHERE child.parent=${parent}.id)`
 return `${item}.state='sent' AND ${item}.donor IS NOT NULL AND ${parent}.student NOT LIKE 'archived:%'
  AND ${at}>0 AND ${source}
  AND NOT EXISTS(SELECT 1 FROM transfer_timeouts t WHERE t.id=${item}.id)
  AND NOT EXISTS(SELECT 1 FROM disputes d WHERE d.ref=${item}.id AND d.closed=0)
  AND NOT ${openLateSql(parent+'.id')}`
}

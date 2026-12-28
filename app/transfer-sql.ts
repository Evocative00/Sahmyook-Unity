// Shared by the matching, disclosure and public totals. While a late transfer is
// unresolved, the claim takes no new money, the same as during a dispute.
export const openLateSql=(claim:string)=>
 `EXISTS(SELECT 1 FROM transfer_timeouts late WHERE late.parent=${claim} AND late.lateAt>0 AND late.lateClosedAt=0)`
export const pausedSql=(claim:string)=>
 `(EXISTS(SELECT 1 FROM parts h WHERE h.parent=${claim} AND h.state='hold') OR ${openLateSql(claim)})`
// Re-evaluate the clock inside the write, including after waiting on another writer.
export const serverTime="MAX(?,ROUND((julianday('now')-2440587.5)*86400000))"

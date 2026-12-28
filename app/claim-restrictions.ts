import {env} from 'cloudflare:workers'
import {validDisputeText,type ClaimRestriction} from './data'
import {unrestricted} from './eligibility-server'

export function reviewNote(value:unknown){
 if(typeof value!=='string')return ''
 const text=value.normalize('NFKC').trim()
 return text.length>=5&&text.length<=150&&validDisputeText(text)?text:''
}

export type RestrictionRecord=ClaimRestriction&{active:boolean;appealedAt?:number;lift?:string;liftedAt?:number}
export function visibleRestriction(item:RestrictionRecord):ClaimRestriction{
 const {note,at,rev,appeal}=item
 return {note,at,rev,appeal}
}

// The event-scoped record lives on the referenced claim, including after rejection.
// The student index covers all claims, including cancelled ones. Archive clears scan.
// Conditional writes serialize restriction, lift, appeal and new funding decisions.
export async function changeRestriction(action:string,id:string,rev:number,note:string,student:string|null,now:number){
 const db=env.DB!
 const active="json_extract(scan,'$[0].restriction.active')=1 AND json_extract(scan,'$[0].restriction.rev')=?"
 if(action==='appealRestriction'){
  if(!student)return false
  return !!(await db.prepare(`UPDATE requests SET scan=json_set(scan,
   '$[0].restriction.appeal',?,'$[0].restriction.appealedAt',?,'$[0].restriction.rev',?)
   WHERE student=? AND ${active} AND json_extract(scan,'$[0].restriction.appeal') IS NULL`)
   .bind(note,now,rev+1,student,rev).run()).meta.changes
 }
 if(action==='liftRestriction'){
  return !!(await db.prepare(`UPDATE requests SET scan=json_set(scan,
   '$[0].restriction.active',json('false'),'$[0].restriction.lift',?,'$[0].restriction.liftedAt',?,
   '$[0].restriction.rev',?),rev=rev+1 WHERE id=? AND ${active}`)
   .bind(note,now,rev+1,id,rev).run()).meta.changes
 }
 if(action!=='restrictStudent')return false
 const record:RestrictionRecord={note,at:now,rev:now,active:true}
 return !!(await db.prepare(`UPDATE requests SET scan=json_set(
   CASE WHEN json_type(scan,'$[0].restriction')='object' THEN
    json_insert(json_insert(scan,'$[0].pastRestrictions',json('[]')),
     '$[0].pastRestrictions[#]',json_extract(scan,'$[0].restriction'))
   ELSE scan END,'$[0].restriction',json(?)),rev=rev+1
  WHERE id=? AND rev=? AND student NOT LIKE 'archived:%'
   AND json_type(scan,'$[0]')='object' AND ${unrestricted('requests.student')}`)
  .bind(JSON.stringify(record),id,rev).run()).meta.changes
}

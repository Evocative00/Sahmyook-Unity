import {env} from 'cloudflare:workers'
import {eligibleStudent} from './eligibility-server'
import {ktxEvent} from './ktx'
import {inWindow,ktxDuration,ktxGestures,checkinOpensAt,ktxMaxAttempts,ktxPhotoMode,missionExpiry,type KtxMission} from './ktx-checkin'
import {missionPhoto,reviewQueue} from './mission-photo'
import {ProofUpload} from './proof-store'
import {clearMission} from './proof-cleanup'

const sql=(query:string,...values:unknown[])=>env.DB!.prepare(query).bind(...values)
export class MissionError extends Error{
 constructor(message:string,readonly status=400){super(message)}
}
function check(condition:unknown,message:string,status=400):asserts condition{
 if(!condition)throw new MissionError(message,status)
}
const changed='미션 상태가 바뀌었습니다. 새로고침 후 다시 확인해 주세요.'
const duplicate='이미 제출된 현장 사진입니다. 본인의 미션을 직접 촬영해 주세요.'
const gate=`EXISTS(SELECT 1 FROM settings WHERE id=1 AND date=? AND rev=? AND ktxMode=?) AND ${eligibleStudent('?')}`
const fields='id,rev,state,gesture,issued,submitted,attempts,note'
export const ownMission=(student:string)=>sql('SELECT '+fields+' FROM ktx_missions WHERE event=? AND student=?',ktxEvent,student)
export function publicMission(row:Omit<KtxMission,'expires'>):KtxMission{
 return {...row,expires:missionExpiry(row.issued)}
}
export const missionList=()=>sql("SELECT id,rev,state,gesture,submitted,hash FROM ktx_missions WHERE event=? AND state IN ('pending','approved') ORDER BY submitted,id",ktxEvent)
export const approvedTime=(student:string)=>sql("SELECT submitted FROM ktx_missions WHERE event=? AND student=? AND state='approved'",ktxEvent,student).first<number>('submitted')

type Input=Record<string,unknown>
export async function studentMission(student:string,b:Input,now:number){
 check(b.consent===true,'현장 사진 인증 안내에 동의해 주세요.')
 check(Number.isSafeInteger(b.configRev),changed,409)
 const args=[ktxEvent,b.configRev,ktxPhotoMode,student]
 const [config,eligible]=await env.DB!.batch([
  sql('SELECT 1 FROM settings WHERE id=1 AND date=? AND rev=? AND ktxMode=?',...args.slice(0,3)),
  sql('SELECT 1 WHERE '+eligibleStudent('?'),student)
 ])
 check(eligible.results.length,'학교 메일과 재학 인증을 먼저 완료해 주세요.',403)
 check(config.results.length,'현장 인증이 닫혔거나 설정이 변경됐습니다. 새로고침해 주세요.',409)
 check(inWindow(now),'현장 인증은 '+checkinOpensAt+'부터 가능해요.')
 if(b.action==='ktxIssue'){
  const gesture=crypto.getRandomValues(new Uint32Array(1))[0]%ktxGestures.length
  // A double tap or another device reuses the active mission. Reissue only
  // after expiry or rejection, never while a reviewed image awaits deletion.
  const write=sql(`INSERT INTO ktx_missions (id,event,student,gesture,issued,attempts,state,rev)
   SELECT ?,?,?,?,?,1,'issued',1 WHERE ${gate}
   ON CONFLICT(event,student) DO UPDATE SET
   id=excluded.id,gesture=CASE WHEN gesture=excluded.gesture THEN (gesture+1)%${ktxGestures.length} ELSE excluded.gesture END,
   issued=excluded.issued,attempts=attempts+1,state='issued',rev=rev+1,submitted=NULL,note='',digest=NULL,hash=NULL
   WHERE attempts<? AND image IS NULL AND (state='rejected' OR (state='issued' AND issued<=?))`,
   crypto.randomUUID(),ktxEvent,student,gesture,now,...args,ktxMaxAttempts,now-ktxDuration)
  const [,read]=await env.DB!.batch([write,ownMission(student)])
  const row=read.results[0] as Omit<KtxMission,'expires'>|undefined
  check(row&&row.state==='issued'&&missionExpiry(row.issued)>now,'진행 중인 인증이 있거나 재발급할 수 없습니다. 내역과 남은 횟수를 확인해 주세요.',409)
  return {ok:true,mission:publicMission(row)}
 }
 check(typeof b.id==='string'&&Number.isSafeInteger(b.rev),changed,409)
 check(typeof b.hash==='string'&&/^[0-9a-f]{16}$/.test(b.hash),'현장 사진을 다시 촬영해 주세요.')
 const current=await ownMission(student).first<KtxMission>()
 check(current?.state==='issued'&&current.id===b.id&&current.rev===b.rev&&current.issued<=now&&missionExpiry(current.issued)>now,changed,409)
 const bytes=missionPhoto(b.photo)
 check(bytes,'카메라로 현장 사진을 다시 촬영해 주세요.')
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
 const upload=new ProofUpload('mission',b.id)
 try{
  const image=await upload.add(bytes)
  // Guard the actual write after R2. The submission time is when the full
  // request arrived, independent of storage latency and the operator's review.
  const result=await upload.commit(sql(`UPDATE ktx_missions SET image=?,digest=?,hash=?,submitted=?,rev=rev+1,state='pending'
   WHERE id=? AND rev=? AND student=? AND event=? AND state='issued' AND issued<=? AND issued>? AND ${gate}`,
   image,digest,b.hash,now,b.id,b.rev,student,ktxEvent,now,now-ktxDuration,...args))
  check(result.meta.changes,changed,409)
  return {ok:true}
 }catch(error){
  await upload.cancel()
  if(/UNIQUE constraint failed: ktx_missions/i.test(String(error)))throw new MissionError(duplicate,409)
  throw error
 }
}

export async function reviewMission(b:Input){
 check(typeof b.id==='string'&&Number.isSafeInteger(b.rev)&&typeof b.approved==='boolean','처리할 미션을 선택해 주세요.')
 const current=await sql("SELECT image FROM ktx_missions WHERE event=? AND id=? AND rev=? AND state='pending'",ktxEvent,b.id,b.rev).first<{image:string}>()
 check(current?.image,changed,409)
 let note=''
 if(b.approved){
  const {results}=await missionList().all<Parameters<typeof reviewQueue>[0][number]>()
  const item=reviewQueue(results,b.id)[0]
  check(item&&item.rev===b.rev&&b.confirmed===true&&b.similar===item.similar,'지정된 손동작과 70주년기념관 실내외 배경, 유사 사진 여부를 다시 확인해 주세요.',409)
 }else{
  check(typeof b.note==='string'&&b.note.trim()&&b.note.trim().length<=100&&!/[\u0000-\u001f]/.test(b.note),'반려 사유를 100자 이내로 적어 주세요.')
  note=b.note.trim()
 }
 const result=await sql(`UPDATE ktx_missions SET state=?,note=?,rev=rev+1
  WHERE event=? AND id=? AND rev=? AND state='pending' AND image=?`,
  b.approved?'approved':'rejected',note,ktxEvent,b.id,b.rev,current.image).run()
 check(result.meta.changes,changed,409)
 try{await clearMission({id:b.id,image:current.image})}catch{return {ok:true,cleanupPending:true}}
 return {ok:true}
}

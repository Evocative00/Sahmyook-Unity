'use client'
import {useContext,useEffect,useRef,useState} from 'react'
import {Bell,BellRing,CheckCheck,ChevronRight,Clock3,X} from 'lucide-react'
import {showCode,won,type Dashboard,type RideNotice} from './data'
import {photoInviteTitle} from './ktx-checkin'
import {transferMinutes} from './transfer-policy'
import type {Run} from './Ride'
import {storedKey} from './Receipt'
import {currentLogin} from './student-session'
import {TaxiWatches} from './TaxiWatches'
import {hhmm} from './taxi-rooms'
import {directionTag} from './taxi-text'
import './inbox.css'

const when=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
function label(n:RideNotice,current?:string){
 const student=n.role==='student'
 switch(n.kind){
  case 'photoInvite':return photoInviteTitle
  case 'payoutInvite':return n.rematch?'새 후원자와 연결되려면 계좌를 다시 등록하고 제공에 동의해 주세요.':
   n.renewal?'남은 교통비를 후원받으려면 수령 계좌를 다시 등록해 주세요.':'기존 신청은 그대로 유지돼요. 마이페이지에서 수령 계좌를 미리 등록할 수 있어요.'
  case 'approved':return '교통비 신청이 승인됐어요'
  case 'rejected':return '신청이 반려됐어요. 사유를 확인해 주세요'
  case 'matched':return student?(current==='offered'?'후원자가 연결됐어요. 동의 여부를 선택하세요':'후원자가 연결됐어요'):current==='offered'?'학생에게 동의를 요청했어요':'학생과 연결됐어요'
  case 'accepted':return student?'후원자 한 명에게 계좌 확인을 허용했어요':current==='authorized'?'계좌 확인 동의가 완료됐어요. 후원 내역을 확인하세요':'학생이 후원에 동의했어요'
  case 'sent':return student?(current==='sent'?'송금 알림이 왔어요. 입금을 확인해 주세요':'후원자가 송금 사실을 알렸어요'):'학생에게 송금 사실을 알렸어요'
  case 'receiptNudge':return '송금 알림이 온 지 2시간이 지났어요. 입금 내역을 확인해 주세요'
  case 'receiptFinal':return '수령 확인 마지막 안내예요. 미입금이나 금액 차이는 신고해 주세요'
  case 'receiptClosed':return current==='unconfirmed'?'48시간 동안 수령 확인이 없어 미확인 마감됐어요. 추가 송금하지 마세요':'미확인 마감 이력이 있어요. 최신 내역을 확인해 주세요'
  case 'received':return student?'수령 확인이 완료됐어요':'학생이 수령을 확인했어요'
  case 'reported':return '신고가 접수됐어요. 이체를 멈추고 내역을 확인하세요'
  case 'reviewing':return '운영자가 신고 검토를 시작했어요'
  case 'answered':return '신고 건에 거래 확인 답변이 등록됐어요'
  case 'released':return '후원 연결이 해제됐어요. 이 건으로는 송금하지 마세요'
  case 'resolved':return '운영진이 확인 요청을 처리했어요'
  case 'unconfirmed':return '입금 미확인으로 종료됐어요. 추가 송금하지 마세요'
  case 'reopened':return '재검토를 시작했어요. 송금을 멈추고 거래 내역을 확인해 답변해 주세요'
  case 'opened':return student?'계좌 조회 요청이 처리됐어요. 실제 입금 여부는 은행 앱에서 확인해 주세요'
   :current==='authorized'?'계좌를 처음 조회한 뒤 '+transferMinutes+'분 안에 송금하고 ‘보냈어요’를 눌러 주세요':'계좌 조회 기록이 있어요. 후원 내역에서 현재 상태를 확인해 주세요'
  case 'overdue':return student?'후원자의 송금 제한시간이 끝났어요. 입금 내역을 확인해 주세요':'송금 제한시간이 끝났어요. 추가로 송금하지 말고 송금 여부를 알려 주세요'
  case 'unreceived':return student?'입금되지 않았다고 알렸어요':'학생이 입금을 확인하지 못했어요. 송금 여부를 알려 주세요'
  case 'lapsed':return student?'이전 후원 연결이 종료됐어요. 교통비 신청은 그대로 유지돼요':'후원 연결이 종료됐어요. 이전에 확인한 계좌로 송금하지 마세요'
  case 'late':return '종료된 연결의 송금 여부를 확인하고 있어요. 다시 송금하지 마세요'
  case 'lateClosed':return '운영진이 종료된 연결의 송금 확인을 마쳤어요'
  case 'expired':return '학생 동의 또는 계좌 확인 기한이 지나 연결이 종료됐어요'
  case 'reminder':return '학생 동의 마감 5분 전 알림'
 }
}
const identity=()=>currentLogin()?.session||storedKey()
type Props={data:Dashboard;run:Run;onOpenRecord:(n:RideNotice)=>void;onNotifications:(enabled:boolean)=>void}
export function Inbox({data,run,onOpenRecord,onNotifications}:Props){
 const dialog=useRef<HTMLDialogElement>(null)
 const active=useRef<Notification|null>(null)
 const generation=useRef(0)
 const previous=useRef<{owner:string;time:number;ids:Set<string>;rooms:Set<string>}|null>(null)
 const [enabled,enable]=useState(false)
 const [requesting,request]=useState(false)
 const [hint,tell]=useState('')
 const [saving,save]=useState(false)
 const [error,fail]=useState('')
 const notices=(data.inbox||[]).slice(0,40)
 const unread=notices.filter(n=>!n.read)
 const watches=useContext(TaxiWatches)
 const vacancies=watches?.rooms??[]
 const totalUnread=unread.length+vacancies.filter(r=>!r.read).length
 const states=new Map([...data.giving,...data.mine,...data.mine.flatMap(r=>r.parts||[])].map(r=>[r.id,r.state]))
 const prompt=unread.find(n=>n.kind==='reminder'&&states.get(n.ref)==='offered')
 function open(){if(!dialog.current?.open)dialog.current?.showModal()}
 function stop(){active.current?.close();active.current=null}
 useEffect(()=>()=>{generation.current++;stop()},[])
 useEffect(()=>{
  onNotifications(enabled)
  return()=>onNotifications(false)
 },[enabled,onNotifications])
 useEffect(()=>{
  const owner=identity(),prev=previous.current
  if(prev&&(prev.owner!==owner||!data.serverNow)){
   generation.current++;stop();enable(false);tell('');fail('');dialog.current?.close()
  }
  // Do not replay history on mount, account changes, or reconnect.
  if(!data.serverNow){previous.current=null;return}
  const entries=data.inbox||[]
  previous.current={owner,time:data.serverNow,ids:new Set(entries.map(n=>n.id)),rooms:new Set(vacancies.map(r=>r.id))}
  if(!enabled||!prev||prev.owner!==owner||!owner)return
  const newRoom=vacancies.some(r=>!r.read&&!prev.rooms.has(r.id))
  const newNotice=entries.some(n=>!n.read&&!prev.ids.has(n.id)&&n.at>=prev.time)
  if(!newRoom&&!newNotice)return
  try{
   stop()
   const message=new Notification('삼육동행',{body:newNotice?'새 알림이 도착했어요. 알림함을 확인해 주세요.':'택시 동행에 빈자리가 생겼어요. 알림함에서 확인해 주세요.'})
   message.onclick=()=>{
    if(active.current===message&&identity()===owner){window.focus();open()}
    message.close()
   }
   active.current=message
  }catch{enable(false);tell('이 환경에서는 브라우저 알림을 표시할 수 없어요. 알림함을 이용해 주세요.')}
 },[data.inbox,data.serverNow,enabled,watches])
 async function toggle(){
  tell('')
  if(enabled){stop();enable(false);return}
  if(!window.isSecureContext||!('Notification' in window)){tell('이 환경에서는 브라우저 알림을 지원하지 않아요.');return}
  const attempt=generation.current
  request(true)
  try{
   const result=Notification.permission==='default'?await Notification.requestPermission():Notification.permission
   if(generation.current!==attempt)return
   if(result==='granted')enable(true)
   else tell(result==='denied'?'브라우저 사이트 설정에서 알림을 허용한 뒤 다시 켜 주세요.':'알림 허용이 취소됐어요.')
  }catch{tell('브라우저에서 알림을 켤 수 없어요. 알림함을 이용해 주세요.')}
  finally{request(false)}
 }
 async function read(items:RideNotice[]){
  if(!items.length||saving||previous.current?.owner!==identity())return
  const attempt=generation.current
  save(true);fail('')
  try{
   const ok=await run('readNotices',{ids:items.map(n=>n.id)},'')
   if(!ok&&generation.current===attempt)fail('읽음 상태를 저장하지 못했어요. 다시 시도해 주세요.')
  }finally{save(false)}
 }
 function select(n:RideNotice){
  if(previous.current?.owner!==identity())return
  dialog.current?.close()
  if(!n.read)void read([n])
  onOpenRecord(n)
 }
 return <>
  <button className={'inbox-bell'+(prompt?' is-urgent':'')} title={prompt?'학생 동의 마감 임박':'알림함'} aria-haspopup="dialog" aria-label={'알림함, 읽지 않은 알림 '+totalUnread+'건'+(prompt?', 동의 마감 임박':'')} onClick={open}>
   {prompt?<BellRing size={21}/>:<Bell size={21}/>}{totalUnread>0&&<span aria-hidden="true">{totalUnread}</span>}
  </button>
  <dialog className="ride-inbox" ref={dialog} aria-labelledby="ride-inbox-title" onClose={()=>fail('')}>
   <div className="inbox-head">
    <h2 id="ride-inbox-title">알림함</h2>
    {totalUnread>0&&<button disabled={saving} onClick={()=>{watches?.mark();void read(unread)}}><CheckCheck size={17}/>모두 읽음</button>}
    <button aria-label="알림함 닫기" onClick={()=>dialog.current?.close()}><X size={21}/></button>
   </div>
   <div className="inbox-scroll">
    {prompt&&<button className="inbox-urgent" onClick={()=>select(prompt)}><Clock3 size={18}/>{prompt.role==='student'?'동의 마감이 임박했어요. 지금 확인해 주세요.':'학생 동의 마감이 임박했어요.'}<ChevronRight size={17}/></button>}
    <div className="inbox-pref">
     <button aria-pressed={enabled} onClick={toggle} disabled={requesting}><BellRing size={16}/>{enabled?'이 탭 알림 끄기':'이 탭에서 브라우저 알림 켜기'}</button>
     <p role="status">{hint||'이 탭이 열려 있는 동안 새 알림만 보내요. 브라우저가 백그라운드에서 실행되면 알림이 늦어질 수 있어요.'}</p>
    </div>
    {error&&<p role="alert">{error}</p>}
    {watches&&vacancies.length>0&&<ul className="tx-vacancy-list" aria-label="참여 가능한 택시 동행">
     {vacancies.map(r=><li key={r.id} className={r.read?'':'is-new'}>
      <button type="button" className="inbox-item" onClick={()=>{
       if(previous.current?.owner!==identity())return
       dialog.current?.close()
       watches.review(r)
      }}>
       <span><span className="inbox-meta">택시 동행 · {directionTag[r.direction]} · {r.size}/4명</span>
        <strong>{r.destination} {hhmm(r.departure)} 출발 · {r.team}조</strong>
        {r.read?'방 확인하기':<em>빈자리가 있어요</em>}
       </span><ChevronRight size={17}/>
      </button>
     </li>)}
    </ul>}
    {notices.length?<><p className="inbox-note">최근 40건까지 표시해요. 알림을 누르면 내역으로 이동해요.</p>
     <ul>{notices.map(n=><li key={n.id} className={n.read?'':'is-new'}>
      <button className="inbox-item" onClick={()=>select(n)}>
       <span><span className="inbox-meta">{n.renewal?'신청 잔액':n.role==='student'?'신청':'후원'} · {won(n.amount)} · {showCode(n.ref)}</span>
        <strong>{n.kind==='reminder'&&<Clock3 size={16}/>}{label(n,states.get(n.ref))}</strong>
        <time dateTime={new Date(n.at).toISOString()}>{when.format(n.at)}</time>{!n.read&&<em>안 읽음</em>}
       </span><ChevronRight size={17}/>
      </button>
      {!n.read&&<button disabled={saving} className="inbox-read" aria-label={showCode(n.ref)+' '+label(n,states.get(n.ref))+' 읽음 처리'} onClick={()=>void read([n])}>읽음 처리</button>}
     </li>)}</ul></>:vacancies.length?null:<div className="inbox-empty"><Bell size={28}/><h3>아직 알림이 없어요</h3>
      <p>{data.mail.verified?'내 계정의 신청과 후원 진행 상황을 여기서 확인할 수 있어요.':'비회원 후원 알림은 현재 브라우저의 조회키로 확인해요. 회원 내역은 로그인 후 확인해 주세요.'}</p></div>}
   </div>
  </dialog>
 </>
}

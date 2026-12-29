'use client';
import {useState} from 'react';
import {EventSettings} from './EventSettings'
import {CampusSettings} from './CampusSettings'
import {kakaoCheck} from './kakao-claim'
import {busCheck} from './bus-claim'
import {BusReview,TravelCheckin} from './BusReview'
import {MailManager} from './Mail'
import {TaxiManager} from './Taxi'
import {Alerts} from './Alerts'
import {archiveTasks,inReview,matchStatus,transferCase,transferFilters} from './operations'
import {TransferRelease,TransferHistory,TransferTimeline} from './TransferDesk'
import {transferMinutes} from './transfer-policy'
import {canReleaseUnopened} from './unresponsive'
import {OperatorNote} from './OperatorNote'
import {SafetyReview,IndependentReview,RestrictionDesk,RestrictStudent,DecisionHistory,validReviewNote} from './FraudDesk'
import './operations.css'
import {OperationsHome} from './OperationsHome'
import {Settlement} from './Settlement'
import {ReportForm} from './Dispute'
import {DisputeDesk} from './DisputeDesk'
import {ledger,totals,matchesId} from './ledger'
import {EnrollmentReview} from './Enrollment'
import {KtxMissionReview} from './KtxMissionReview'
import {ktxEvent} from './ktx'
import {parkingAmountNotice} from './parking'
import {showCode,states,won,type Dashboard,type RecordView} from './data';
import {type Run,Field,Note,RecordHead} from './Ride';

const koreaTime=new Intl.DateTimeFormat('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZone:'Asia/Seoul'})
const mark=(ms:number)=>Number.isFinite(ms)&&ms>0?koreaTime.format(ms):'시각 확인 중'
function remainingText(ms:number){
 const seconds=Math.ceil(ms/1000)
 return (seconds>=60?Math.floor(seconds/60)+'분 ':'')+(seconds%60?seconds%60+'초 ':'')+'남음'
}
function Matches({data:d,filter,select}:{data:Dashboard;filter:string;select:(value:string)=>void}){
 const parts=d.queue.flatMap(r=>r.parts?.length?r.parts:[r])
 const items:[string,string,number][]=[
  ['pending','영수증 검토',d.queue.filter(r=>r.state==='pending').length],
  ['soon','동의 만료 임박',parts.filter(r=>matchStatus(r,d.serverNow).soon).length],
  ['check','송금 확인 필요',d.queue.filter(r=>transferCase(r,'check')).length],
  ['late','30분 경과',parts.filter(r=>matchStatus(r,d.serverNow).late).length],
  ['hold','입금 문제 신고',parts.filter(r=>r.state==='hold').length]
 ]
 return <div className="box ops-overview">
  <div className="row"><h2>처리 현황</h2><span className="small">한국 시각 {mark(d.serverNow)} 기준</span></div>
  <div className="ops-filters">{items.map(([key,label,count])=><button type="button" key={key} aria-pressed={filter===key} onClick={()=>select(filter===key?'':key)}>
   <span>{label}</span><strong>{count}건</strong>
  </button>)}</div>
  <div className="row"><span>학생 동의 대기 <b>{parts.filter(p=>p.state==='offered').length}건</b></span><span>행사 누적 자동 해제 <b>{d.matchOps?.expired??0}건</b></span></div>
  <p className="small">분할 후원은 연결별로 셉니다. 동의 기한이 5분 이내인 건만 만료 임박으로 표시합니다. 계좌를 처음 확인하고 {transferMinutes}분 안에 송금을 알리지 않으면 ‘송금 확인 필요’로 바뀝니다. 미송금이 확인된 금액만 다시 후원 대기로 돌아갑니다.</p>
 </div>
}
function MatchTime({r,now,practice}:{r:RecordView;now:number;practice:boolean}){
 if(r.parts?.length||r.state==='pending')return null
 const {remaining,elapsed,soon,late}=matchStatus(r,now)
 if(r.state==='offered')return <div className={'ops-time'+(soon?' ops-due':'')}>
  <span>연결 {mark(r.changed)}</span>
  {remaining===null?<span>동의 기한 미지정</span>:<>
   <strong>{remaining===0?'기한 경과 · 해제 처리 확인 중':(soon?'만료 임박 · ':'')+remainingText(remaining)}</strong>
   <span>동의 기한 {mark(r.expiresAt!)}</span></>}
 </div>
 const event={ready:'후원 대기',authorized:'계좌 제공 동의',overdue:'송금 제한시간 종료',sent:'송금 알림',hold:'신고 접수',done:'수령 확인',partial:'일부 수령 마감',unconfirmed:'미확인 종료',cancelled:'취소',rejected:'반려'}[r.state]
 const access=r.accountOpenedAt===0?'계좌 미열람':r.accountOpenedAt&&r.accountOpenedAt>0?'계좌 최초 열람 '+mark(r.accountOpenedAt):'계좌 열람 여부 불명'
 return <div className={'ops-time'+(late?' ops-due':'')}>
  <span>{event} {mark(r.changed)}</span>
  {(r.state==='authorized'||r.state==='sent')&&<strong>{Math.floor(elapsed/60000)}분 경과{late?' · 수동 확인 필요':''}</strong>}
  {!practice&&['authorized','overdue','sent','hold','unconfirmed'].includes(r.state)&&<p>{access}</p>}
  <TransferTimeline r={r} now={now}/>
  {!practice&&!r.transferExpiresAt&&(r.state==='authorized'||r.state==='sent')&&(r.state==='authorized'&&r.accountOpenedAt===0
    ?!late&&<p>학생 동의 후 30분이 지나도 계좌를 열지 않으면 운영자가 해제할 수 있습니다.</p>
    :<p>경과 시간만으로 해제할 수 없습니다. 응답이 없으면 추가 송금 중단을 안내하고 아래에서 신고해 양측에 거래 확인을 요청하세요.</p>)}
 </div>
}
function ParkingReview({src,amount,onReady,late}:{src:string;amount:number;onReady:()=>void;late:boolean}){
 const [failed,setFailed]=useState(false)
 const notice=parkingAmountNotice(amount)
 return <section className="bus-review" data-level="manual">
  <div className="br-heading"><h3>교내 주차비 · 학생 입력 {won(amount)}</h3><strong>직접 확인</strong></div>
  <div className="br-content">
   {failed?<div className="br-photo">
    <p role="alert">주차비 증빙을 불러오지 못했어요.</p>
    <button className="link" type="button" onClick={()=>setFailed(false)}>다시 불러오기</button>
   </div>:<a className="br-photo" href={src} target="_blank" rel="noreferrer">
    <img loading="lazy" src={src} alt="교내 주차비 결제 증빙" onLoad={onReady} onError={()=>setFailed(true)}/>
    <span>원본 크게 보기</span>
   </a>}
   <div className="br-data">
    <p>{late?'삼육대 교내 주차 여부와 할인 후 실결제액을 확인하세요. 결제 시각이 12월 28일이거나 총회 폐회 후 29일 새벽에 출차한 내역인지 대조하세요.':
     '주차 영수증이나 카드 결제 상세에서 삼육대학교 교내 주차 여부, 12월 28일 결제 시각과 할인 후 실결제액을 확인하세요.'}</p>
    {notice&&<p className="br-advice"><strong>금액 재확인</strong> {notice}</p>}
    <div className="br-advice">결제자 한 명만 1건 신청할 수 있어요. 양방향 개인 교통비 및 조별 택시비 대표 정산과 중복할 수 없어요. 주차 장소가 불분명하거나 취소·환불, 동승자 중복 신청이 확인되면 반려해 주세요.</div>
   </div>
  </div>
 </section>
}
export function Review({r,run,now,desk,practice=false,queue}:{r:RecordView,run:Run,now:number,desk?:(id:string)=>void,practice?:boolean,queue?:Map<string,RecordView>}){
 const [riskConfirmed,confirmRisk]=useState(false)
 const [lateParkingConfirmed,confirmLateParking]=useState(false)
 const [reason,setReason]=useState('')
 const [independent,confirmIndependent]=useState(false)
 const [duplicate,markDuplicate]=useState(false)
 const [references,editRefs]=useState<string[]>([])
 const reviewedRefs=r.hasReceiptRef?.map((_,i)=>references[i]?.trim().toUpperCase()||'')||[]
 const invalidRefs=reviewedRefs.some((value,i)=>!!value&&(!/^[A-Z0-9]{6,12}$/.test(value)||reviewedRefs.indexOf(value)!==i))
 const [photos,markLoaded]=useState<number[]>([])
 const [note,setNote]=useState('')
 const checkNeeded=!practice&&!!(r.safetyHold||r.reviewToken)
 const fraudBlocked=!practice&&(invalidRefs||r.restricted||duplicate||checkNeeded&&(!r.reviewToken||!independent||!validReviewNote(reason)))
 const unconfirmed=r.parts?.length?ledger(r).unconfirmed:0
 const proof=(i:number)=>(practice?'/api/practice?role=admin&':'/api?')+'proof='+encodeURIComponent(r.id)+'&n='+i
 const kakao=r.receipts?.some(item=>item.kind==='kakao')
 const general=r.receipts?.some(item=>item.kind==='other')
 const rail=r.receipts?.some(item=>item.kind==='ktx')
 const parking=r.receipts?.some(item=>item.kind==='parking')
 const lateParking=!practice&&r.lateParking===true&&parking===true&&r.receipts?.length===1&&!r.ktx
 const coach=r.receipts?.some(item=>item.kind==='coach')
 const transit=r.receipts?.some(item=>item.kind==='transit')
 const bus=coach||transit
 // The server marks applications covered by this event’s photo requirement.
 // Transit and other claims received under the previous rules have no such marker.
 const needsMission=!!r.ktx||rail||coach||parking
 const held=needsMission&&!lateParking&&(!r.ktx?.at||!!r.ktx.hold)
 const incomplete=(bus||needsMission)&&(!r.receipts?.length||r.receipts.length!==r.proof||parking&&r.proof!==1)
 const waitingPhoto=r.receipts?.some((item,i)=>(item.kind==='transit'||item.kind==='coach'||item.kind==='parking')&&!photos.includes(i))
 const photoReady=(i:number)=>markLoaded(list=>list.includes(i)?list:[...list,i])
 const warnings=(r.risk||[]).filter(t=>{
  if(bus&&t===busCheck||kakao&&t===kakaoCheck)return false
  if(parking&&t==='직접 판독 필요')return false
  // A single mismatched fare is already called out beside the scanned amount.
  const item=r.receipts?.[0]
  if(t==='신청액과 영수증 금액 대조 필요'&&r.proof===1&&r.receipts?.length===1&&
    (item?.kind==='transit'||item?.kind==='coach')&&item.level==='alert'&&item.reading.amount&&
    item.reading.amount!==item.inbound+item.outbound)return false
  return !(t==='직접 판독 필요'&&r.receipts?.length&&r.receipts.every(item=>(item.kind==='kakao'||item.kind==='transit'||item.kind==='coach')&&item.reasons.length))
 })
 const confirmRequired=needsMission||bus||general||kakao||!!r.risk?.length
 const original=(i:number)=><a href={proof(i)} target="_blank" rel="noreferrer" key={i}><img alt={'증빙 '+(i+1)} src={proof(i)} loading="lazy"/></a>
 const action=(action:string,label:string,extra={},danger=false)=><button type="button"
  disabled={action==='approve'&&(fraudBlocked||held||incomplete||waitingPhoto||confirmRequired&&!riskConfirmed||lateParking&&!lateParkingConfirmed)||action==='reject'&&(!note.trim()||duplicate&&!validReviewNote(note))}
  className={'btn '+(danger?'soft':'main')} onClick={()=>{
   const amounts=action==='closePartial'&&unconfirmed?'\n수령 '+won(r.received||0)+'만 집계하고 미확인액 '+won(unconfirmed)+'은 다시 배정하지 않습니다.':''
   if(confirm(won(r.amount)+' · '+r.id+amounts+'\n'+label+' 처리할까요?'))run(action,{id:r.id,rev:r.rev,note,...extra},'처리했습니다.')
  }}>{label}</button>
 const s=r.state;
 return <article className={bus||parking?'box stack br-claim':'box stack'}><RecordHead r={r}/>{!r.parent&&<p className="small">{r.settlement?'택시 대표자 정산':r.byMail?'학생 사전 인증':'이전 방식의 신청'}</p>}
 <MatchTime r={r} now={now} practice={practice}/>
 {!practice&&r.restricted&&!r.parent&&<p className="fraud-alert">신청 제한 중 · 새 승인과 후원 연결을 중단했습니다. 기존 송금과 수령 확인은 계속할 수 있습니다.</p>}
 {s==='pending'&&!practice&&queue&&<SafetyReview record={r} queue={queue}/>}
 {s!=='pending'&&!practice&&queue&&<DecisionHistory record={r} hasRecordHead/>}
 {s==='pending'&&lateParking&&<div className="proof-check flagged">
  <strong>마감 후 주차비 신청 · 총회 참석 증빙 직접 확인</strong>
  <p>이 신청은 운영자가 총회 참석 여부를 직접 확인해야 합니다. 현장 인증 사진 또는 별도로 받은 대체 증빙을 확인한 뒤 승인해 주세요.</p>
 </div>}
 {s==='pending'&&needsMission&&!lateParking&&<TravelCheckin submitted={r.ktx?.at?mark(r.ktx.at):''}
  hold={held?r.ktx?.hold||'총회 현장 인증 상태를 확인하세요.':''} combined={(r.receipts?.length||0)>1} checked={riskConfirmed}/>}
 {s==='pending'&&(!kakao&&!bus&&!needsMission||warnings.length>0)&&<div className={'proof-check'+(warnings.length?' flagged':'')}>
  <strong>{warnings.length?'추가 확인이 필요한 신청':'영수증 검토'}</strong>
  {warnings.length?<><ul>{warnings.map(t=><li key={t}>{t}</li>)}</ul>
   <p className="small">비슷한 양식도 표시될 수 있습니다. 실제 결제 시각·금액과 {parking?'주차 장소를':'이동 구간을'} 비교해 주세요.</p>
   </>:<p className="small">자동으로 표시된 항목이 없습니다. 결제 완료 여부와 금액을 직접 확인하세요.</p>}
 </div>}
 {!!r.riskCheckedAt&&<span className="small">추가 확인 후 승인 · {mark(r.riskCheckedAt)}</span>}
 {!!r.parts?.length&&<>
 <div className="bank"><b>수령 {won(r.received||0)} / {won(r.amount)}</b>
 {unconfirmed>0&&<span>입금 미확인 {won(unconfirmed)} · 재배정 제외</span>}
 {s==='ready'&&<span>미배정 {won(r.remaining||0)}</span>}</div>
 {r.parts.map(p=><Review key={p.id+p.rev} r={p} run={run} now={now} desk={desk} practice={practice}/>)}
 {s==='ready'&&!r.frozen&&r.parts.every(p=>p.state==='done'||p.state==='unconfirmed')&&
  action('closePartial',unconfirmed?'추가 후원 없이 미확인 종료':'추가 후원 없이 수령액으로 마감',{},true)}
 </>}
 {s==='pending'&&<>
 {incomplete&&<p role="alert" className="error">증빙 수가 일치하지 않습니다. 새로고침 후 확인하세요.</p>}
 {r.receipts?.length&&r.receipts.length===r.proof?r.receipts.map((item,i)=>item.kind==='transit'||item.kind==='coach'
  ?<BusReview key={i} item={item} index={i} src={proof(i)} onReady={()=>photoReady(i)}/>
  :item.kind==='parking'?<ParkingReview key={i} amount={item.amount} src={proof(i)} onReady={()=>photoReady(i)} late={lateParking}/>
  :<section key={i} className="stack">
  {item.kind==='kakao'?<div className={'proof-check'+(item.reasons.length?' flagged':'')}>
   <h3>증빙 {i+1} · 카카오 T 택시 이용 상세</h3>
   <p>{item.direction==='inbound'?'오는 길 · 학교 도착 확인':'귀갓길 · 학교 출발 확인'} · 해당 방향 합계 {won(r[item.direction]||0)}</p>
   <b>{item.reasons.length?'수동 검토 필요':'판독 정보 일치 · 원본 확인 필요'}</b>
   {!!item.reasons.length&&<ul>{item.reasons.map(reason=><li key={reason}>{reason}</li>)}</ul>}
   <p className="small">다른 영수증이거나 운행·결제가 확인되지 않으면 반려해 주세요.</p>
  </div>:item.kind==='ktx'?<div className="proof-check">
   <h3>증빙 {i+1} · KTX {item.direction==='inbound'?'상경편':'귀가편'}</h3>
   <p>{item.date} {item.time} · {item.station}역 {item.direction==='inbound'?'도착':'출발'} · {won(item.amount)}</p>
   <p className="small">코레일 영수증의 열차 종류, 구간, 일시와 실결제액을 학생이 입력한 내용과 대조하세요. 현장 사진 승인 후에는 출발 전에도 승인할 수 있어요. 결제가 확인되지 않거나 취소·환불된 표는 반려해 주세요.</p>
  </div>:<div className="proof-check">
   <h3>증빙 {i+1} · {needsMission?'기타 철도 등':'일반 교통'}</h3>
   <p className="small">KTX, 시외·고속버스, 택시 또는 교내 주차비가 포함됐다면 반려하고 해당 항목으로 다시 신청하도록 안내해 주세요.</p>
  </div>}
  <div className="proofs">{original(i)}</div>
 </section>):<div className="proofs">{Array.from({length:r.proof||0},(_,i)=>original(i))}</div>}
 <p className="small">사진을 누르면 원본 크기로 열립니다. 검토가 끝나면 증빙을 삭제합니다.</p></>}
 {s!=='pending'&&!!r.proof&&action('cleanup','증빙 삭제 재시도')}
 {s==='pending'&&!practice&&!r.restricted&&!duplicate&&!!r.hasReceiptRef?.length&&(!checkNeeded||r.reviewToken)&&
  <details className="fraud-details" open={checkNeeded||undefined}>
   <summary>원본의 결제 승인번호 대조</summary>
   <p className="small">사진에 거래별 승인번호가 보이면 입력하세요. 신청자가 입력한 번호와 다르거나 이미 사용된 번호면 승인되지 않습니다. 카드번호·예약번호는 입력하지 마세요. 번호가 없으면 이용 일시·금액·구간을 직접 대조하세요.</p>
   {r.hasReceiptRef.map((present,i)=><label key={i} className="field">
    <span>증빙 {i+1} · {present?'학생 입력값과 대조':'중복 확인용 번호 추가'}</span>
    <input type="text" value={references[i]||''} autoComplete="off" spellCheck={false} maxLength={12} placeholder="영문·숫자 6~12자리 (선택)"
     onChange={e=>{const value=e.target.value;editRefs(prev=>{const next=[...prev];next[i]=value;return next});confirmRisk(false);confirmIndependent(false);confirmLateParking(false)}}/>
   </label>)}
   {invalidRefs&&<span className="small error">영문·숫자 6~12자 승인번호를 중복 없이 입력하세요.</span>}
  </details>}
 {s==='pending'&&checkNeeded&&!r.reviewToken&&<p className="error">결제 건을 별도로 구분할 수 없어 승인할 수 없습니다. 중복 여부를 확인하세요. 기존 승인 건에 번호가 없다면 재신청만으로 처리할 수 없으니 운영 문의로 안내하세요.</p>}
 {s==='pending'&&checkNeeded&&r.reviewToken&&!r.restricted&&!duplicate&&<IndependentReview reason={reason} change={setReason} confirmed={independent} check={confirmIndependent}/>}
 {s==='pending'&&<Field label={duplicate?'중복 반려 사유 · 5~150자':'반려 사유 (반려할 때만 필수)'}><input maxLength={duplicate?150:160} value={note} placeholder="신청자에게 보여줄 내용 · 개인정보 제외" onChange={e=>setNote(e.target.value)}/></Field>}
 {s==='pending'&&!practice&&queue&&<label className="agree"><input type="checkbox" checked={duplicate} onChange={e=>{markDuplicate(e.target.checked);confirmIndependent(false);confirmLateParking(false)}}/>
  <span>동일 결제 건으로 확인되어 중복 신청으로 반려합니다. 신청자에게 다른 학생의 정보는 공개하지 마세요.</span>
 </label>}
 {s==='pending'&&duplicate&&!validReviewNote(note)&&<span className="small error">이름, 계좌, 연락처, 승인번호, 링크 없이 5~150자로 사유를 적어 주세요.</span>}
 {s==='pending'&&lateParking&&!duplicate&&!r.restricted&&(!checkNeeded||r.reviewToken)&&<label className="agree proof-ack">
  <input type="checkbox" disabled={incomplete||waitingPhoto} checked={lateParkingConfirmed} onChange={e=>confirmLateParking(e.target.checked)}/>
  <span>현장 사진 또는 별도 증빙으로 신청자의 총회 참석을 직접 확인했습니다.</span>
 </label>}
 {s==='pending'&&confirmRequired&&!duplicate&&!r.restricted&&(!checkNeeded||r.reviewToken)&&<label className="agree proof-ack"><input type="checkbox" disabled={held||incomplete||waitingPhoto} checked={riskConfirmed} onChange={e=>confirmRisk(e.target.checked)}/>
  <span>{practice?'연습용 증빙의 금액과 추가 확인 항목을 검토했습니다.':lateParking?
   '교내 주차비 결제 내역에서 결제 시각(12월 28일 또는 폐회 후 29일 새벽)과 실부담액을 대조하고 취소·환불이나 중복 지원이 없음을 확인했습니다.':parking?
   '삼육대 교내 주차 증빙에서 행사일과 결제 시각, 할인 후 실부담액을 대조하고 취소·환불이나 중복 지원이 없음을 확인했습니다.':<>
   {rail&&'KTX 영수증의 이용 일시와 역을 신청 내역과 대조했습니다. '}
   {coach&&'시외·고속버스 승차권의 출발 일시와 구간을 신청 내역과 대조했습니다. '}
   {transit&&'교통카드 이용 일자·이동 방향과 환승 내역을 대조했습니다. '}
   {general&&'기타 교통 증빙에 KTX, 시외·고속버스, 택시 또는 교내 주차비가 없음을 확인했습니다. '}
   {kakao&&'카카오 T 이용 상세에서 행사일, 학교 위치와 이동 방향을 대조했습니다. '}
   원본의 결제 내역·실부담액과 추가 확인 항목을 검토했고 중복 지원이 아님을 확인했습니다.
  </>}</span></label>}
 {s==='pending'&&<div className="pair">{action('approve','승인',{riskConfirmed,...(reviewedRefs.some(Boolean)?{reviewedRefs}:{}),taxiOverlap:r.taxiOverlap,ktxAt:r.ktx?.at,generalConfirmed:(general||bus)&&riskConfirmed,...(bus?{busConfirmed:riskConfirmed}:{}),...(parking&&riskConfirmed?{parkingConfirmed:true}:{}),...(lateParking&&lateParkingConfirmed?{lateParkingConfirmed:true}:{}),...(checkNeeded?{fraudReview:{token:r.reviewToken,reason:reason.normalize('NFKC').trim(),independent}}:{})})}{action('reject',duplicate?'중복 반려':'반려',duplicate?{duplicate:true}:{},true)}</div>}
 {s==='ready'&&!r.frozen&&!r.parts?.length&&action('cancel','신청 취소',{},true)}
 {s==='offered'&&(!r.expiresAt||r.expiresAt>now)&&action('release','연결 해제',{},true)}
 {!practice&&canReleaseUnopened(r,now)&&<OperatorNote label="해제 사유" action="미열람 연결 해제"
   context={'연결 '+showCode(r.id)+' · '+won(r.amount)}
   description="학생 동의 후 30분 이상 계좌 미열람 상태입니다. 연결을 해제하면 계좌 정보를 삭제하고 이번 금액만 후원 대기로 돌립니다."
   onConfirm={note=>void run('releaseUnopened',{id:r.id,rev:r.rev,note,confirm:true},'미열람 연결을 해제했습니다.')}/>}
 {s==='overdue'&&<TransferRelease r={r} run={run} now={now}/>}
 {!r.parent&&<TransferHistory r={r} run={run}/>}
 {!practice&&['authorized','overdue','sent'].includes(s)&&<ReportForm r={r} run={run}/>}
 {!practice&&s==='done'&&r.parent&&r.canReviewReceipt&&<button type="button" className="btn soft" onClick={()=>{
   const message='연결 '+showCode(r.id)+' · '+won(r.amount)+'\n이 건만 수령 완료를 정정하고 후원 대기로 돌릴까요?\n\n'+
    '학생이 미입금을 재확인했지만 후원자의 송금 여부는 확인되지 않아 중복 입금될 수 있습니다. 기존 수령 기록을 보존하고 집계에서 제외합니다.\n'+
    '양측에 기존 연결의 송금 중단을 안내합니다. 새 후원자와 연결하려면 학생이 다시 계좌를 등록해야 합니다.'
   if(window.confirm(message))void run('reviewReceiptOnce',{id:r.id,rev:r.rev,confirm:true,release:true},'수령 확인을 정정하고 후원 대기로 돌렸습니다. 기존 연결에 추가 송금 중단을 안내했습니다.')
  }}>수령 정정 후 후원 대기로 전환</button>}
 {s==='hold'&&desk&&<><Note>신고가 접수되어 이 연결은 보류 중입니다. 양측 답변과 처리 결과를 신고 관리에서 확인하세요.</Note>
 <button className="btn soft" type="button" onClick={()=>desk(r.id)}>신고 관리 열기</button></>}
 {s==='unconfirmed'&&!r.parts?.length&&desk&&<><Note>수령 집계와 재배정에서 제외된 금액입니다. 뒤늦게 입금 제보가 오면 신고 관리에서 재검토하세요.</Note>
 <button className="btn soft" type="button" onClick={()=>desk(r.id)}>미확인 종료 내역 보기</button></>}
 {!practice&&queue&&<RestrictStudent record={r} run={run}/>}
 </article>
}
export function Administration({data:d,run,practiceAvailable}:{data:Dashboard;run:Run;practiceAvailable?:boolean}){
 const [tab,select]=useState('overview'),[filter,setFilter]=useState(''),[query,setQuery]=useState('')
 const [reviewPage,paginate]=useState(1)
 const remaining=archiveTasks(d)
 const missions=d.ktxQueue??[]
 const showMissions=d.config.date===ktxEvent||missions.length>0
 if(missions.length)remaining.push({show:true,label:'총회 현장 인증 사진 '+missions.length+'건 검토',tab:'missions'})
 const exceptions=d.enrollment.queue?.length||0
 const pending=d.queue.filter(r=>r.state==='pending').length
 const checks=totals(d.queue.map(ledger))
 const cases=d.disputes?.filter(c=>!c.closed).length||0
 const flagged=d.queue.filter(r=>r.risk?.length).length
 const tabs:[string,string,number?][]=[
  ['overview','운영 현황'],['review','신청·후원',pending],['disputes','신고 관리',cases],['settle','정산 관리',checks.unchecked],
  ['mail','회원 인증',d.enrollment.queue?.filter(r=>r.state==='pending').length],['taxi','택시 동행',d.taxi.alerts?.length],
  ['settings','행사 설정'],['end','마감 관리']
 ]
 if(showMissions)tabs.splice(2,0,['missions','총회 현장 인증',missions.length])
 const go=(key:string,value='',id='')=>{
  select(key);setFilter(value);setQuery(id);paginate(1)
  window.scrollTo(0,0)
 }
 const choose=(option:string)=>{setFilter(option);paginate(1)}
 const queue=new Map(d.queue.map(r=>[r.id,r]))
 const guarded=(r:RecordView)=>r.state==='pending'&&!!(r.safetyHold||r.reviewToken)
 const rows=d.queue.filter(r=>matchesId(r,query)&&(filter==='safety'?guarded(r):inReview(r,filter,d.serverNow)))
 const pages=Math.max(1,Math.ceil(rows.length/20)),current=Math.min(pages,reviewPage)
 return <>
 <div className={'tabs op-tabs'+(showMissions?' with-ktx':'')} role="group" aria-label="운영 관리 메뉴">{tabs.map(([k,v,n])=><button type="button" aria-pressed={tab===k} key={k} onClick={()=>go(k)}>{v}{!!n&&<span>{n}</span>}</button>)}</div>
 {tab==='overview'&&<OperationsHome data={d} go={go} run={run} practiceAvailable={practiceAvailable}/>}
 {tab==='disputes'&&<DisputeDesk key={filter} data={d} run={run} initial={filter} review={id=>go('review','',id)}/>}
 {tab==='settle'&&<Settlement key={filter} data={d} run={run} initial={filter} review={id=>go('review','',id)}/>}
 <div className="op-narrow">
 {tab==='missions'&&<KtxMissionReview queue={missions} run={run}/>}
 {tab==='settings'&&<><EventSettings key={d.config.rev} data={d} run={run}/>{d.proofStorage?.r2&&<CampusSettings/>}</>}
 {tab==='mail'&&<div className="stack"><MailManager data={d} run={run}/>{exceptions>0&&<EnrollmentReview data={d} run={run}/>}</div>}
 {tab==='taxi'&&<TaxiManager data={d} run={run}/>}
 {tab==='review'&&<section className="stack"><Matches data={d} filter={filter} select={choose}/>
 <RestrictionDesk data={d} run={run} review={id=>go('review','',id)}/>
 <div className="row"><h2>신청 {rows.length}건</h2><select aria-label="신청 상태" value={filter} onChange={e=>choose(e.target.value)}><option value="">전체 상태</option><option value="ongoing">진행 중인 신청</option><option value="finished">수령 마감</option><option value="safety">결제 대조 {d.queue.filter(guarded).length}건</option><option value="risk">추가 확인 {flagged}건</option><option value="cleanup">사진 삭제 재시도</option><option value="soon">동의 만료 임박</option><option value="late">30분 경과</option>{Object.entries(transferFilters).map(([k,v])=><option key={k} value={k}>{v}</option>)}{Object.entries(states).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>
 <input type="search" aria-label="신청 번호 검색" placeholder="신청·연결·택시 정산 번호 검색" value={query} onChange={e=>{setQuery(e.target.value);paginate(1)}}/>
 {!rows.length&&<div className="box stack">
   <p>{filter||query?'조건에 맞는 신청이 없습니다.':d.config.accepting?'아직 신청이 없습니다. 학생이 영수증을 제출하면 여기에 표시됩니다.':'교통비 신청 접수가 닫혀 있습니다.'}</p>
   {filter||query?<button type="button" className="btn soft" onClick={()=>go('review')}>전체 신청 보기</button>:!d.config.accepting&&<button type="button" className="btn soft" onClick={()=>go('settings')}>행사 설정으로 이동</button>}
 </div>}
 {rows.slice((current-1)*20,current*20).map(r=><Review key={r.id+r.rev+JSON.stringify([r.risk,r.ktx,r.lateParking,r.reviewToken,r.restricted,r.safetyHold])} r={r} run={run} now={d.serverNow} desk={id=>go('disputes','ref:'+id)} queue={d.admin?queue:undefined}/>)}
 {pages>1&&<div className="row"><button className="btn soft" type="button" disabled={current===1} onClick={()=>paginate(current-1)}>이전</button><span>{current} / {pages} 페이지</span><button className="btn soft" type="button" disabled={current===pages} onClick={()=>paginate(current+1)}>다음</button></div>}</section>}
 {tab==='end'&&<section className="box stack"><h2>마감 후 개인정보 삭제</h2><p>누적 수령 확인 {d.stats.done}건 · 총 {won(d.stats.total)}</p>
 <div className="total"><span>미대조 {checks.unchecked}건 · {won(checks.uncheckedAmount)}{checks.mismatch>0?' · 금액 불일치 '+checks.mismatch+'건':''}</span>
 <button className="link" type="button" onClick={()=>go('settle')}>정산 확인 및 엑셀 다운로드</button></div>
 {!!remaining.length&&<section className="op-blockers"><h3>삭제 전 남은 일</h3>{remaining.map(t=><button key={t.label} type="button" className="link" onClick={()=>go(t.tab,t.filter)}>{t.label} ›</button>)}</section>}
 <p>삭제하면 신고·답변·처리 이력과 신청별 정산 및 대조 이력도 지워집니다. 필요한 자료는 미리 내려받고 저장한 파일은 목적이 끝나면 직접 삭제하세요.</p>
 {checks.unconfirmed>0&&<Note>입금 미확인액 {won(checks.unconfirmed)}이 있습니다. 삭제하면 뒤늦은 입금 제보를 재검토할 수 없습니다. 제보와 정정이 끝났는지 확인하세요.</Note>}
 <Note>개인 조회키 연결, 메일 및 재학·졸업 인증 기록, 총회 현장 인증 기록, 동행 참여 내역, 응원 글, 증빙과 메모가 삭제되어 개인별 내역을 복구할 수 없습니다. 금액 집계는 남습니다. Firebase 계정은 Firebase 콘솔에서 별도로 삭제하세요.</Note>
 <form className="stack" onSubmit={e=>{e.preventDefault();const word=new FormData(e.currentTarget).get('confirm');if(confirm('개인별 기록과 대조 이력을 영구 삭제할까요?'))run('archive',{confirm:word},'개인별 정보를 삭제했습니다.')}}>
 <Field label="확인 문구"><input required name="confirm" placeholder="마감 후 삭제" pattern="마감 후 삭제"/></Field>
 <button className="btn danger soft" disabled={remaining.length>0}>개인별 정보 삭제</button></form></section>}
 </div>
 <Alerts data={d} run={run} showSettings={tab==='overview'||tab==='settings'}/>
 </>
}

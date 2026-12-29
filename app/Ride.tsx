'use client';
import {useEffect,useState,useCallback,useRef, type ReactNode} from 'react';
import {Camera,LogOut,CarTaxiFront,ChevronRight,Ticket,UserRound,Check,Menu,X,RefreshCw,ShieldCheck,House,Heart,Info,Route,LogIn,GraduationCap} from 'lucide-react';
import {FundingTotals,FundingBoard,FundingProgress,MyFunding} from './FundingBoard'
import {EmergencyCall} from './EmergencyCall'
import {UrgentNotice} from './UrgentNotice'
import {ReceiptInquiry} from './ReceiptInquiry'
import {AssemblyNotice} from './AssemblyNotice'
import {ktxEvent} from './ktx'
import {ktxPhotoMode,photoInviteDeadline,photoInviteTitle} from './ktx-checkin'
import {Inbox} from './Inbox'
import {TaxiWatches,useTaxiWatches,VacancyBanner} from './TaxiWatches'
import type {Vacancy} from './taxi-watch'
import {MatchMailSetting} from './MatchMail'
import {PayoutSetting} from './Payout'
import {hasLiveActivity,isAccessPage,readScope,refreshDelay,refreshGate,type ReadScope} from './refresh-policy'
import {ReportForm,MyDisputes,focusDispute} from './Dispute'
import {ledger} from './ledger'
import {OfferClock, ServerOffset} from './OfferClock'
import {Receipt,readKey,receiptHeaders} from './Receipt'
import {currentLogin,loginHeaders,rememberLogin,forgetLogin,revokeLogin} from './student-session'
import {Application} from './Application'
import {KtxCheckin} from './KtxCheckin'
import type {ApplicationGuard} from './ApplicationLeave'
import {Guide} from './Guide'
import {DonateForm,donationStatus} from './DonateForm'
import {usePaymentGuard} from './use-payment-guard'
import {ClaimAmounts} from './ClaimAmounts'
import {byStudentAction} from './claim-amounts'
import {TransferCard,OverdueShare,SentShare,LapsedGifts,PastConnections} from './Transfer'
import {reportedLate} from './transfer-policy'
import {exactCheckout,rememberLimit,transferQuote,type TransferQuote} from './transfer-amount'
import {eligibility,type FareDraft} from './application-flow'
import './mobile.css'
import './home.css'
import {alumniAccount,enrollmentFormat,phases,type Phase,empty,states,showCode,won,type RideNotice,type Dashboard,type RecordView} from './data';
import {Administration} from './Administration';
import {StudentRestriction} from './FraudDesk'
import {Taxi,MyTaxi} from './Taxi'
import {Share} from './Share'
import {Support,SupportAddress} from './Support'
import {ReadState} from './ReadState'
import {NotFound} from './NotFound'
import {actionProblem,readProblem,type ReadProblem} from './read-problem'
import {RouteLine} from './RouteLine'
import {MemberCount} from './MemberCount'
import {MailLink,Verify} from './Mail'
export type Run=(action:string,values?:Record<string,unknown>,message?:string,go?:string)=>Promise<any>;
type Screen={data:Dashboard,run:Run}
const personalRoute='apply/personal'
const nav=[['home','홈'],['verify','회원가입'],['login','로그인'],['apply','교통비 신청'],['give','후원하기'],['taxi','택시 동행'],['guide','이용 안내'],['me','마이페이지'],['admin','운영 관리']];
const shortcuts=[['home','홈',House],['apply','교통비 신청',Ticket],['taxi','택시 동행',CarTaxiFront],['give','후원하기',Heart]] as const
// Guests still need the private record screen for bank details and their receipt key.
const hasGuestRecords=(d:Dashboard)=>!d.mail.verified&&!!(d.mine.length||d.giving.length||d.lapsed?.length||d.inbox.length||d.disputes?.length||d.taxi.current||d.taxi.settlement)
function MobileNav({page,active,signed,guest,loading,onSelect}:{page:string;active:boolean;signed:boolean;guest:boolean;loading:boolean;onSelect:()=>void}){
 const last=signed||guest||loading?['me',signed?'마이페이지':guest?'비회원 내역':'내역',UserRound] as const:['login','로그인',LogIn] as const
 if(!signed&&last[0]==='login'&&page==='verify')page='login'
 return <nav className="mobile-nav" aria-label="빠른 이동">
  {[...shortcuts,last].map(([id,label,Icon])=><a key={id} href={'/#'+id} onClick={()=>{
   onSelect()
   if(id===page)window.scrollTo(0,0)
  }} aria-current={page===id?'page':undefined}>
   <span><Icon aria-hidden="true" size={21}/>{id==='me'&&active&&<i aria-label="진행 중인 내역 있음"/>}</span>
   {label}
  </a>)}
 </nav>
}
const active=['offered','authorized','overdue','sent','hold'];
export const formatDate=(v:string)=>v?new Date(v+'T00:00:00+09:00').toLocaleDateString('ko-KR',{month:'long',day:'numeric',year:'numeric',weekday:'long',timeZone:'Asia/Seoul'}):'추후 공지';
export const time=(v:number)=>new Date(v).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Seoul'});
const jump=(h:string)=>{location.hash=h;window.scrollTo(0,0)};
export function Field({label,children}:{label:string;children:ReactNode}){return <label className="field"><span>{label}</span>{children}</label>}
export function Agree({children}:{children:ReactNode}){return <label className="agree"><input type="checkbox" name="consent" required/><span>{children}</span></label>}
export function Note({children}:{children:ReactNode}){return <div className="note"><Info size={18}/><div>{children}</div></div>}
export function Result({children,link='home',label='홈으로'}:{children:ReactNode,link?:string,label?:string}){return <div className="box blank"><Route size={36}/><p>{children}</p><a className="btn soft" href={'#'+link}>{label}</a></div>}
function additionalClaim(d:Dashboard,access:ReturnType<typeof eligibility>){
 const {left,canSelf,canGroup,canInbound,canOutbound}=access
 if(access.lateParkingUntil)return ['#apply','교내 주차비 신청하기',time(access.lateParkingUntil)+'까지'] as const
 if(d.restriction||!d.config.accepting||!d.mine.length||alumniAccount(d)||(!canSelf&&!canGroup))return
 const label=!canSelf?'조별 택시비':canInbound&&canOutbound?'개인 교통비':canInbound?'오는 길':'귀갓길'
 // The ordinary #apply link from the taxi ticket defaults to the group form.
 const href=canSelf&&canGroup?'#'+personalRoute:'#apply'
 return [href,label+' 신청하기','남은 한도 '+won(left)] as const
}
function Home({data,offset}:{data:Dashboard;offset:number}){
 const c=data.config,t=data.stats,stage=c.stage as Phase
 const access=eligibility(data),extra=additionalClaim(data,access)
 const {pending,pendingLabel,blocked,reason}=donationStatus(data)
 const activeTrips=data.taxi.slots.filter(s=>s.state==='open'&&(s.opensAt||0)<=data.serverNow&&(s.closesAt||s.departure)>data.serverNow).length
 const [headline,ending]=({pre:['오는 길부터','집에 닿을 때까지'],event:['총회에 오는 길','교통비를 나눠요'],return:['같은 방향이라면','함께 돌아가요'],settle:['학생들의 귀갓길에','힘을 보태 주세요'],closed:['함께해 주셔서','감사합니다']} as const)[stage]
 const first=data.restriction?['#me','교통비 신청 제한 안내','사유를 확인하고 이의를 신청할 수 있어요'] as const
  :alumniAccount(data)?['#me','내 참여 내역','후원과 인증 상태를 확인해요'] as const
  :extra?extra
  :stage==='return'?['#taxi','택시 동행 찾기','같은 방향 2~4명이 함께 가요'] as const
  :access.complete||stage==='closed'||stage==='settle'?['#me','내 참여 내역','신청과 후원 상태를 확인해요'] as const
  :stage==='pre'&&!c.accepting&&data.mail.open&&data.enrollment.state!=='approved'?['#verify','학생 사전 인증','학교 메일과 수윙스가 필요해요'] as const
  :['#apply','교통비 신청하기','낸 교통비와 영수증을 등록해요'] as const
 const second=pending&&!reason?['#give','다른 학생 후원하기',pendingLabel] as const
  :stage==='closed'||(blocked||pending)&&first[0]==='#me'?['#guide','이용 안내','지원 기준과 문의처를 확인해요'] as const
  :blocked||pending?['#me','내 후원 확인',blocked==='hold'?'처리 중인 신고를 확인해요':blocked==='limit'?'수령 확인을 기다리고 있어요':'진행 중인 내역을 확인해요'] as const
  :['#give','교통비 후원하기','한도를 정하면 한 건과 연결돼요'] as const
 return <>
 <section className="home-top">
  <div><h1>{headline}<br/>{ending}</h1>
   <p>삼육대 학생의 왕복 교통비를 함께 나눠요. 회원가입 없이 누구나 후원할 수 있어요.</p></div>
  <div className="act-tiles">{[first,second].map(([href,label,hint],i)=>
   <a key={label} href={href} className={'act-tile '+(i?'':'is-main')}><b>{label}</b><span>{hint}</span></a>)}</div>
  <RouteLine key={stage} stage={stage}/>
  <MemberCount total={data.verifiedMembers}/>
 </section>
 <section className="box menu-list" aria-label="바로가기">
  <MailLink data={data}/>
  <a className="menu-row" href="#taxi"><CarTaxiFront aria-hidden="true"/><div><strong>{data.taxi.current?'내 택시 동행':'학교행·귀가행 택시 동행'}</strong><span>{data.taxi.current?data.taxi.current.destination+(data.taxi.current.direction==='inbound'?' 출발':' 도착')+' · '+data.taxi.current.team+'조':activeTrips?'모집 중인 회차 '+activeTrips+'개':data.taxi.slots.length?'역별 모집 시간 확인하기':'학교에 올 때도, 돌아갈 때도 2~4명이 함께해요'}</span></div><ChevronRight aria-hidden="true"/></a>
  <Share appKey={c.kakao}/>
  <Support contact={c.contact} mode="menu"/>
 </section>
 <section className="box"><div className="row"><h2>{c.name}</h2><div className="event-status"><span className={'tag '+(!c.accepting?'off':'')}>{access.lateParkingUntil?'일반 접수 마감':'학생 신청 '+(c.accepting?'접수 중':'닫힘')}</span><span className={'tag '+(!c.funding?'off':'')}>후원 연결 {c.funding?'진행 중':'닫힘'}</span></div></div>
 <p className="event-notice">{c.notice||(access.lateParkingUntil?'이 계정은 교내 주차비 1건을 추가 접수할 수 있어요.':c.accepting?'학교 메일과 수윙스로 재학 인증을 마치고 교통비를 신청하세요.':c.funding?'기존에 접수된 신청의 후원 연결만 진행 중입니다.':c.date?'현재 새 신청과 후원 연결은 받지 않습니다. 기존 건은 내역에서 확인하세요.':'행사를 준비하고 있어요. 일정과 접수 안내를 이곳에 공지합니다.')}</p>
 <dl className="event-facts">{[['총회 날짜',formatDate(c.date)],['장소',c.place||'추후 공지'],['1인 지원 한도',c.cap?won(c.cap):'추후 공지']].map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
 {(stage==='event'||stage==='return'||stage==='settle')&&c.date===ktxEvent&&!c.urgent&&
  <AssemblyNotice key={stage} stage={stage} offset={offset} photos={c.ktxMode===ktxPhotoMode}/>}
 </section>
 <section className="box stats"><div className="row"><h2>교통비 지원 현황</h2><a href="#funding" className="link">금액대별 현황 보기 <ChevronRight size={16}/></a></div>
 {data.fundingImpact?<FundingProgress impact={data.fundingImpact}/>:data.fundingTotals?<FundingTotals totals={data.fundingTotals}/>:<>
 <div className="fund-figures"><div className="fund-total"><span>전달된 교통비</span><b>{won(t.total)}</b></div>
  <dl className="fund-counts">{[['후원 가능',t.waiting],['연결 진행 중',t.progress],['수령 확인',t.done]].map(([key,n])=><div key={key}><dt>{key}</dt><dd>{n}건</dd></div>)}</dl></div>
 <p className="small">학생이 실제로 받았다고 확인한 금액만 집계해요. 분할 후원 한 건이 여러 상태에 표시될 수 있어요.</p>
 </>}
 </section>
 <section className="box menu-list"><h2>어떻게 참여하나요?</h2>
 <a className="menu-row" href="#apply"><div><h3>학생으로 신청하기</h3><p>재학 인증 후 오는 길과 귀갓길을 한 번에 또는 따로 신청하세요. 실제 결제한 금액과 개인정보를 가린 영수증이 필요해요.</p></div><ChevronRight aria-hidden="true"/></a>
 <a className="menu-row" href="#give"><div><h3>교통비 보태기</h3><p>후원 한도를 정하면 운영자가 확인한 신청 중 가장 오래 기다린 한 건과 연결됩니다.</p></div><ChevronRight aria-hidden="true"/></a>
 <a className="menu-row" href="#me"><div><h3>내역에서 확인하기</h3><p>연결과 송금 상태를 확인하세요. 입금이 되지 않았다면 바로 신고할 수 있어요.</p></div><ChevronRight aria-hidden="true"/></a>
 </section></>
}
export async function photo(file:File){
 if(file.size>14*1024*1024)throw Error('사진 한 장은 14MB 이하로 선택하세요.')
 const img=await createImageBitmap(file).catch(()=>{throw Error('사진을 열 수 없습니다. JPG 또는 PNG로 다시 선택하세요.')})
 const scale=Math.min(1,1600/Math.max(img.width,img.height)),cv=document.createElement('canvas');
 cv.width=Math.round(img.width*scale);cv.height=Math.round(img.height*scale)
 const ctx=cv.getContext('2d')!;ctx.fillStyle='white';ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(img,0,0,cv.width,cv.height);img.close()
 const data=cv.toDataURL('image/jpeg',.82)
 if(data.length>=2200000)throw Error('필요한 부분만 잘라 다시 첨부해 주세요.')
 return data
}

export function AlumniBadge({children}:{children:ReactNode}){return <span className="alumni-badge"><GraduationCap aria-hidden="true"/>{children}</span>}
export function RecordHead({r,personal=false,student=false}:{r:RecordView;personal?:boolean;student?:boolean}){
 const reviewing=r.parts?.some(p=>p.state==='hold')
 const status=r.autoClosed?'미확인 자동 마감':r.frozen?'송금 확인 필요':reviewing?'입금 확인 보류':
  student&&r.needsRematchPayout?'계좌 재등록 필요':r.state==='ready'&&r.parts?.length?'후원 진행 중':
  personal&&r.state==='authorized'?(student?'송금 알림 대기':r.transferExpiresAt||r.legacyTransfer?'송금 대기':'계좌 확인 전'):
  personal&&!student&&reportedLate(r)?'송금 확인 중':
  personal&&student&&r.state==='sent'?'입금 확인 필요':states[r.state]
 const fares=[r.inbound&&(r.settlement?'오는 길 택시비 실부담액 ':'오는 길 ')+won(r.inbound),r.outbound&&(r.parking?'교내 주차비 실부담액 ':r.settlement?'귀갓길 택시비 실부담액 ':'귀갓길 ')+won(r.outbound)].filter(Boolean)
 return <><div className="row"><span className={'tag '+r.state}>{status}</span><span className="small">{time(r.created)} 접수</span></div>
 {personal&&r.parent&&!student&&r.state==='authorized'&&!r.paused?null:
 personal&&r.parent?<div className="gift-value">
  <span className="small">이번 후원 금액</span><strong>{won(r.amount)}</strong>
  <span className="small">{r.fullAmount&&<>전체 신청액 {won(r.fullAmount)} · </>}연결 {showCode(r.id)}</span>
  <span className="small">신청 {showCode(r.parent)}</span>
 </div>:<div className="row"><h3 className="id">{showCode(r.id)}</h3><strong className="amount">{personal&&r.parts?.length?'신청액 ':''}{won(r.amount)}</strong></div>}
 {r.settlement&&<p className="small">조별 택시비 · {showCode(r.settlement)}</p>}
 {r.parent&&!personal&&<p className="small">신청 {showCode(r.parent)} · 전체 {won(r.fullAmount||r.amount)} 중 이번 후원 {won(r.amount)}</p>}
 {fares.length>0&&<div className="muted">{fares.join(' · ')}</div>}{r.note&&<p className="reason">처리 메모　{r.note}</p>}</>
}
type PaymentSafety={guard:ReturnType<typeof usePaymentGuard>,retry:()=>void;takeFirstOpen?:(share:RecordView)=>boolean}
export function Card({r,run,student,approved,practice=false,safety}:{r:RecordView,run:Run,student:boolean,approved:boolean,practice?:boolean,safety?:PaymentSafety}){
 const [replaceAccount,setReplaceAccount]=useState(false)
 const useRegistered=!!(r.confirmPayout&&!replaceAccount&&!practice&&student&&r.parent)
 const openDisputes=()=>focusDispute(r.id)
 const act=(action:string,options={},msg='처리했습니다.')=>run(action,{id:r.id,rev:r.rev,...options},msg);
 const press=(a:string,label:string,confirm:string,soft=false)=><button className={'btn '+(soft?'soft':'main')} onClick={()=>{if(window.confirm(confirm))act(a)}}>{label}</button>
 const s=r.state;
 const block=s==='authorized'&&!student&&!practice&&safety?.guard.blocked(r)
 if(block&&safety)return <article className="box stack" tabIndex={-1} id={'record-'+r.id}>
  <div className="row"><h3 className="id">{showCode(r.id)}</h3><strong className="amount">{won(r.amount)}</strong></div>
  <div className="payment-pause" role="status">
   <b>{block==='stop'?'이 후원의 상태가 바뀌었어요':block==='checking'?'송금 알림을 확인하고 있어요':'최신 송금 상태를 확인해 주세요'}</b>
   <p>다시 송금하지 마세요. 은행 앱에서 이체 내역을 먼저 확인해 주세요.</p>
   <button type="button" onClick={safety.retry}>최신 내역 불러오기</button>
  </div>
  {block==='verify'&&<>
   <p className="small">송금 알림의 처리 결과를 확인하지 못했어요. 은행 앱에서 이체 완료를 확인한 경우에만 알림을 다시 보내세요.</p>
   {press('send','이체 완료 알림만 다시 보내기','은행 앱에서 이체 완료 내역을 확인했나요? 추가 송금 없이 학생에게 알림만 다시 보냅니다.',true)}
   <ReportForm r={r} run={run}/>
  </>}
 </article>
 return <article className="box stack" tabIndex={-1} id={'record-'+r.id}><RecordHead r={r} personal={!practice} student={student}/>
 {r.alumni&&<AlumniBadge>{student?'삼육대 동문 인증 후원자':'동문 인증 표시 중'}</AlumniBadge>}
 {r.cheer&&<div className="cheer"><b><Heart size={17} fill="currentColor"/>{student?'후원자가 보낸 응원':'내가 보낸 응원'}</b><p>{r.cheer}</p></div>}
 {s==='pending'&&<p>{r.lateParking?'운영진이 총회 참석 여부와 주차비 결제 내역을 확인하고 있어요.':r.ktx?.hold||(student&&r.safetyHold?'운영자가 결제 내역과 신청 금액을 추가로 확인하고 있어요. 확인이 끝날 때까지 후원 연결을 보류합니다.':'운영자가 증빙을 확인하고 있어요.')}</p>}
 {s==='ready'&&!r.parts?.length&&!r.timeouts?.length&&!r.needsRematchPayout&&<p>{student&&r.restricted?'신청 제한으로 새 후원 연결을 멈췄어요.':practice||r.payoutRegistered&&!r.confirmPayout?'후원자를 기다리고 있어요.':'심사를 통과했어요. 즉시 후원을 받으려면 계좌 제공 동의가 필요해요.'}</p>}
 {student&&!practice&&!r.parent&&(s==='pending'||s==='ready')&&<PayoutSetting key={r.rev} r={r} run={run}/>}
 {student&&!practice&&!r.parent&&(s==='pending'||s==='ready')&&typeof r.matchMail==='boolean'&&
  <MatchMailSetting key={String(r.matchMail)+String(r.receiptMail)} id={r.id} enabled={r.matchMail} receiptMail={r.receiptMail} run={run}/>}
 {student&&!practice&&!r.parent&&<PastConnections r={r} run={run}/>}
 {!!r.parts?.length&&<>
 {practice?<div className="bank"><b>수령 {won(r.received||0)} / {won(r.amount)}</b>
 {r.parts.some(p=>p.state==='unconfirmed')&&<span>입금 미확인 {won(ledger(r).unconfirmed)} · 재배정 제외</span>}
 {s==='ready'&&<span>{r.parts.some(p=>p.state==='hold')?'문제 확인 중 · 추가 연결 중지':'새 후원 가능액 '+won(r.remaining||0)}</span>}</div>:<ClaimAmounts record={r}/>}
 {s==='ready'&&!practice&&!!r.parts?.length&&<p className="small">후원자별로 실제 입금된 금액을 확인해 주세요.{(r.canRegisterPayout||r.payoutRegistered)&&' 지금 등록하는 계좌는 이미 연결된 후원에는 적용되지 않아요.'}</p>}
 {(practice?r.parts:[...r.parts].sort(byStudentAction)).map(p=><Card key={p.id} r={p} run={run} student={student} approved={approved} practice={practice}/>)}</>}
 {s==='partial'&&<p>추가 후원을 종료하고 실제 수령한 금액만 집계했습니다.</p>}
 {s==='offered'&&<OfferClock expiresAt={r.expiresAt||0}>
 {r.paused?<Note>같은 신청에 확인할 문제가 있어 계좌 전달을 잠시 멈췄어요. 송금하지 마세요. 동의 기한이 지나면 이 연결은 해제됩니다.</Note>:student&&!approved?<Note>송금 정보를 전달하려면 먼저 <a className="link" href="#verify">재학 인증</a>을 마쳐 주세요.</Note>:student?<form className="stack" onSubmit={e=>{e.preventDefault(); const f=new FormData(e.currentTarget);act('accept',useRegistered?{useRegistered:true,consent:true}:{bank:f.get('bank'),holder:f.get('holder'),account:f.get('account'),consent:true},'송금 정보를 전달했습니다.')}}>
 {practice?<Note>연습 후원자　{r.sender}<br/>아래 가상 계좌만 사용합니다. 실제 송금은 하지 마세요.</Note>
 :<Note>후원자 표시명　{r.sender}<br/>후원자가 직접 적은 별명으로 {r.alumni?'이름은 확인되지 않았습니다. 운영자는 졸업 사실만 확인했습니다.':'신원이 확인되지 않았습니다.'} 계좌 정보가 상대방에게 보이므로 동의 여부를 신중히 선택해 주세요.</Note>}
 {r.confirmPayout&&!practice&&<button type="button" className="link" onClick={()=>setReplaceAccount(x=>!x)}>{useRegistered?'다른 계좌로 변경':'신청할 때 등록한 계좌 사용'}</button>}
 {useRegistered?<Note>신청할 때 등록한 계좌를 사용해요. 아래에서 동의한 후에만 이 후원자가 계좌를 확인할 수 있어요.</Note>:<>
 <div className="pair"><Field label="은행"><input name="bank" maxLength={24} required readOnly={practice} value={practice?'가상은행':undefined}/></Field><Field label="예금주"><input required name="holder" maxLength={32} readOnly={practice} value={practice?'연습학생':undefined}/></Field></div>
 <Field label={practice?'연습용 계좌번호':'본인 계좌번호'}><input name="account" inputMode="numeric" required autoComplete="off" pattern="[0-9]{7,20}" placeholder="숫자만 입력" readOnly={practice} value={practice?'0000000000':undefined}/></Field></>}
 <Agree key={String(useRegistered)}>{practice?'연습용 계좌 정보를 후원자 역할 화면에 표시하는 데 동의합니다.':'위 후원자 1명에게 교통비 1회 송금을 위해 은행·예금주·계좌번호를 제공하는 데 동의합니다. 후원자는 송금 즉시 또는 첫 열람 후 10분 중 더 이른 시점에 계좌정보를 삭제해야 합니다. 거부하면 이번 연결을 진행할 수 없습니다.'}</Agree>
 <button className="btn main">동의하고 송금 정보 전달</button></form>:<p>학생과 연결됐어요. 학생이 동의하면 이 화면에서 계좌를 확인할 수 있어요. 그때까지 송금하지 마세요.</p>}
 {press('release',student?'이번 연결 거절':'연결 취소','연결을 취소하고 신청을 후원 대기로 돌릴까요?',true)}
 </OfferClock>}
 {s==='authorized'&&!student&&<>
  {r.paused?<><Note>추가 확인 중이라 계좌 조회를 잠시 중지했습니다. {r.payoutUntil?'지금은 송금하지 마세요.':'이체를 멈추고 이미 이체가 끝난 경우에만 송금 사실을 알려 주세요.'}</Note>
   {!r.payoutUntil&&press('send','보냈어요','연결 '+showCode(r.id)+' · '+won(r.amount)+'\n은행 앱에서 이체를 완료했나요? 이 버튼은 송금 사실만 알립니다.')}</>:
 <TransferCard key={r.rev} r={r} run={run} practice={practice} refresh={safety?.retry} takeFirstOpen={safety?.takeFirstOpen}/>}</>}
 {!practice&&s==='authorized'&&!!r.payoutUntil&&!r.transferExpiresAt&&!r.paused&&
  <p className="small">{student?'이 후원자는 '+time(r.payoutUntil)+'까지 미리 등록한 계좌를 열어 볼 수 있어요.':
   time(r.payoutUntil)+'까지 계좌를 확인해 주세요.'}</p>}
 {!practice&&s==='authorized'&&!student&&!r.paused&&r.parent&&
  <div className="transfer-refs small"><span>연결 {showCode(r.id)}</span><span>신청 {showCode(r.parent)}</span></div>}
 {!practice&&(s==='authorized'||s==='sent')&&<p className="small">{s==='authorized'&&student&&!!r.transferExpiresAt&&'후원자의 송금 기한은 '+time(r.transferExpiresAt)+'까지예요. '}입금액이 다르거나 문제가 있으면 이체를 멈추고 아래에서 신고해 주세요.</p>}
 {s==='overdue'&&<OverdueShare r={r} run={run} student={student}/>}
 {(s==='sent'||s==='authorized')&&student&&<>
 {practice?<Note>연습 후원자　{r.sender}<br/>{s==='authorized'?'가상 송금 알림을 기다리고 있어요.':'가상 송금 알림을 받았어요. 예시 금액을 확인하고 수령을 표시하세요.'}</Note>
 :<Note>입금자 표시명　{r.sender}<br/>{r.payoutUntil?'후원자가 아직 계좌를 확인하지 않았어요.':s==='authorized'?'후원자가 아직 송금을 알리지 않았습니다. 은행 앱에서 전액 입금을 직접 확인한 다음에만 완료해 주세요.':'후원자가 송금을 완료했다고 알려왔어요. 은행 앱에서 실제 입금 내역을 확인한 후 수령을 확정해 주세요.'}</Note>}
 {!r.payoutUntil&&(!practice||s==='sent')&&press('receive','전액 받았어요',practice?won(r.amount)+'을 연습에서 수령한 것으로 표시할까요?':'은행 앱에서 '+won(r.amount)+' 전액 입금을 확인했나요? 이 후원 건의 수령을 확정합니다.')}</>}
 {!practice&&s==='sent'&&!!r.receiptDueAt&&<p className="small">송금 알림 후 48시간({time(r.receiptDueAt)})까지 수령 확인이나 신고가 없으면 미확인으로 마감해요. 이후에도 내역에서 입금 문제를 신고할 수 있어요.</p>}
 {s==='sent'&&!student&&<SentShare r={r} practice={practice}/>}
 {s==='hold'&&<><Note>이 연결은 신고가 접수돼 보류 중입니다. 다시 송금하지 말고 거래 내역을 확인한 뒤 답변해 주세요.</Note><button className="btn soft" type="button" onClick={openDisputes}>신고 확인 및 답변</button></>}
 {s==='unconfirmed'&&!r.parts?.length&&<>
   {r.autoClosed?<><Note>송금 알림 후 48시간 동안 수령 확인이 없어 미확인으로 마감했어요. 수령액에 포함하지 않고 이 금액을 다시 배정하지 않아요. 추가 송금은 하지 마세요.</Note>
    {student&&press('receive','전액 받았어요','은행 앱에서 이 후원 '+won(r.amount)+' 전액이 입금된 것을 확인했나요? 미확인 마감을 수령 완료로 정정합니다.')}
    <ReportForm r={r} run={run}/>
   </>:<Note>입금 여부를 확인하지 못해 이 금액은 수령액에 포함하지 않고 다시 배정하지 않아요. 추가 송금하지 마세요. 뒤늦게 입금이나 이체가 확인되면 운영진에게 신고 번호만 알려 주세요.</Note>}
   <button className="btn soft" type="button" onClick={openDisputes}>{r.autoClosed?'마감 내역 보기':'신고 번호와 처리 내역 보기'}</button>
 </>}
 {!r.frozen&&(s==='pending'||s==='ready'&&!r.parts?.length)&&press('cancel','신청 취소','이 신청을 취소할까요?',true)}
 {!practice&&(s==='sent'||s==='authorized'||s==='overdue')&&<ReportForm r={r} run={run}/>}
 {s==='done'&&<p className="success"><Check/>학생이 수령을 확인했습니다.</p>}
 {s==='rejected'&&<p>{'반려 사유를 확인하고 접수 기간 안에 다시 신청해 주세요.'}</p>}
 </article>
}
type RecordFocus=Pick<RideNotice,'ref'|'role'|'amount'>&{kind:RideNotice['kind']|'submitted'}
function focusPayout(id:string){
 const option=document.getElementById('record-'+id)?.querySelector<HTMLElement>('[data-payout-toggle],[data-payout-held]')
 if(!option)return false
 option.focus({preventScroll:true})
 option.scrollIntoView({block:'center'})
 return true
}
function History({data:d,run,focus,safety}:Screen&{focus?:RecordFocus;safety:PaymentSafety}){
 const signed=d.mail.verified,trip=d.taxi.current,settled=d.taxi.settlement
 const hasData=!!(d.inbox.length||d.mine.length||d.giving.length||d.lapsed?.length||d.disputes?.length||trip||settled)
 const initial=(alumniAccount(d)&&!d.mine.length)||d.giving.some(r=>active.includes(r.state))||d.mine.some(r=>r.state==='sent'||r.parts?.some(p=>p.state==='sent'))?'sponsor':trip?'taxi':d.mine.length?'apply':settled?'taxi':d.giving.length||d.lapsed?.length?'sponsor':'apply'
 const [tab,choose]=useState(initial)
 const target=focus?.role==='student'&&(!focus.ref.startsWith('P')||['expired','released','resolved','lapsed','late','lateClosed'].includes(focus.kind))?'apply':'sponsor'
 useEffect(()=>{
  if(!focus)return
  choose(target)
  const timer=setTimeout(()=>{
   if(['reported','reviewing','answered','resolved','released','unconfirmed','reopened'].includes(focus.kind)&&focusDispute(focus.ref))return
   if(focus.kind==='photoInvite'){
    const photo=document.getElementById('onsite-photo')
    if(photo){photo.focus({preventScroll:true});photo.scrollIntoView({block:'start'});return}
   }
   const card=document.getElementById('record-'+focus.ref)??document.getElementById('past-'+focus.ref)
   if(focus.kind==='payoutInvite'&&focusPayout(focus.ref))return
   const section=focus.kind==='submitted'&&focus.role==='student'?document.getElementById('my-applications'):null
   card?.focus({preventScroll:true});(section||card)?.scrollIntoView({block:'start'})
  },80)
  return()=>clearTimeout(timer)
 },[focus,target])
 const claims=d.mine.filter(r=>!['cancelled','rejected'].includes(r.state))
 const received=claims.reduce((n,r)=>n+ledger(r).received,0)
 const total=claims.reduce((n,r)=>n+r.amount,0)
 const incoming=d.mine.flatMap(r=>r.parts?.length?r.parts:active.includes(r.state)||r.state==='done'||r.state==='unconfirmed'?[r]:[])
 const past=d.mine.filter(r=>r.timeouts?.length&&!incoming.includes(r))
 const rematch=d.mine.find(r=>r.needsRematchPayout)
 const verified=d.enrollment.state==='approved'||d.enrollment.state==='alumni'
 const label=({approved:'재학 인증 완료',alumni:'삼육대 동문 인증 완료',pending:(d.enrollment.kind==='alumni'?'졸업':'재학')+' 증빙 검토 중',rejected:'증빙 보완 필요',none:d.mail.school?'수윙스 재학 인증 필요':'동문 인증 필요'})[d.enrollment.state]
 const list=(rows:RecordView[],student:boolean)=>rows.map(r=><Card key={r.id} r={r} run={run} safety={safety} student={student} approved={signed&&!!d.mail.school&&d.enrollment.state==='approved'}/>)
 const lapsed=!!d.lapsed?.length
 const missing=focus&&![...d.mine,...d.giving,...incoming,...d.lapsed||[],...d.mine.flatMap(r=>r.timeouts||[])].some(r=>r.id===focus.ref)
 const endedNotice=missing&&d.inbox.find(n=>n.ref===focus.ref&&['expired','released','resolved'].includes(n.kind))
 const awaitingRecord=missing&&focus.kind==='submitted'&&!endedNotice
 const access=eligibility(d),extra=additionalClaim(d,access)
 const ended=awaitingRecord?<Note>새 내역을 불러오지 못했어요. 다시 신청하기 전에 새로고침해 주세요.</Note>:missing&&<Note>{showCode(focus.ref)} · {won(endedNotice?endedNotice.amount:focus.amount)} 연결은 종료됐어요. {focus.role==='donor'?'이 건으로는 송금하지 마세요.':'교통비 신청에서 현재 잔액을 확인하세요.'}</Note>
 const {pending,pendingLabel,blocked,reason}=donationStatus(d)
 const pastGiftsOnly=!d.giving.length&&!lapsed&&d.inbox.some(n=>n.role==='donor')
 const giving=<section className="stack" id="my-giving" tabIndex={-1}>
  <div className="row"><h2>{signed?'내가 보낸 후원':'내 후원'}</h2>
   {pending>0&&<span className="tag" role="status">{pendingLabel}</span>}
  </div>
  {!awaitingRecord&&!reason&&<a className="btn main" href="#give"><Heart aria-hidden="true"/>{pending?'다른 학생 후원하기':'다시 후원하기'}</a>}
  {reason&&(pending>0||blocked==='hold')&&<Note>{reason}</Note>}
  <MyFunding data={d}/>
  {list(d.giving,false)}
  <LapsedGifts items={d.lapsed} run={run} canGive={!reason}/>
 </section>
 if(!signed)return <div className="stack">
  <MyDisputes data={d} run={run}/>
  {ended}
  {!ended&&pastGiftsOnly&&<p className="box">진행 중인 후원이 없습니다. 종료된 연결은 상단 알림함에서 확인할 수 있어요.</p>}
  {!awaitingRecord&&!reason&&pastGiftsOnly&&<a className="btn soft" href="#give">다시 후원하기</a>}
  {hasData&&<>
   <MyTaxi data={d} run={run}/>
   {d.mine.length>0&&<section className="stack"><h2>내 교통비 신청</h2>{list(d.mine,true)}</section>}
   {(d.giving.length>0||lapsed)&&giving}
  </>}
  <Receipt hasData={hasData}/>
  {d.mail.apiKey&&<section className="box stack join-account">
   <h2><UserRound size={20}/> 회원 계정</h2>
   <p>{d.mail.legacyKey?'이전에 학교 메일로 인증한 내역은 같은 계정으로 로그인해 주세요.':'로그인하면 다른 기기에서도 교통비 신청, 택시 동행, 후원 내역을 볼 수 있어요.'}</p>
   <div className="account-actions"><a className="btn main" href="#login">로그인</a><a className="btn soft" href="#verify">회원가입</a></div>
  </section>}
  {!hasData&&!awaitingRecord&&<section className="box stack"><p>후원은 가입 없이 참여할 수 있어요.</p><a href="#give" className="btn soft">후원하기</a></section>}
 </div>
 return <div className="stack account-page">
  <section className="account-summary">
   <div className="row"><div><span className="account-label"><ShieldCheck size={17}/>{d.mail.school?'학교 메일':'이메일'} 인증 완료</span><h2>{currentLogin()?.masked||'회원 계정'}</h2>{d.enrollment.state==='alumni'&&<AlumniBadge>삼육대 동문</AlumniBadge>}</div>
   <button className="account-exit" type="button" onClick={()=>run('studentLogout')}>로그아웃</button></div>
   {!alumniAccount(d)&&<div className="account-totals"><div><span>신청액</span><b>{won(total)}</b></div><div><span>수령 확인</span><b>{won(received)}</b></div></div>}
   <a href="#verify">{label}{!verified&&d.enrollment.state!=='pending'?' · 증빙 제출하기':''}<ChevronRight size={16}/></a>
  </section>
  {d.restriction&&<StudentRestriction key={d.restriction.rev} restriction={d.restriction} run={run}/>}
  {!access.lateParkingUntil&&!access.hasLateParking&&<KtxCheckin data={d} run={run}/>}
  <MyDisputes data={d} run={run}/>
  <div className="account-tabs" role="group" aria-label="내역 선택">
   {([['apply','교통비 신청',d.mine.length],['taxi','택시 동행',new Set([...(d.taxi.currents||[]),...(d.taxi.settlements||[])].map(t=>t.direction)).size||Number(!!(trip||settled))],['sponsor','후원 내역',incoming.length+d.giving.length]] as const).map(([id,title,n])=>
    <button key={id} type="button" aria-pressed={tab===id} onClick={()=>choose(id)}>{title}{n>0&&<span aria-hidden="true">{n}</span>}</button>)}
  </div>
  {tab===target&&ended}
  {tab!=='apply'&&rematch&&<button type="button" className="btn soft" onClick={()=>{
   choose('apply')
   requestAnimationFrame(()=>focusPayout(rematch.id))
  }}>새 후원자 연결을 위해 계좌 다시 등록하기<ChevronRight size={18} aria-hidden="true"/></button>}
  {tab==='apply'&&<section className="stack" id="my-applications">
   <div className="row"><h2>내 교통비 신청</h2>
    {!awaitingRecord&&d.mine.length>0&&access.approved&&<span className="small">{access.hasParking?'교내 주차비 신청 완료':access.complete&&access.left?'양쪽 모두 신청 완료':'남은 한도 '+won(access.left)}</span>}
   </div>
   {!awaitingRecord&&extra&&<>
    {access.lateParkingUntil&&<p className="small">{extra[2]} 교내 주차비 1건을 추가 접수할 수 있어요.</p>}
    <a className="btn main" href={extra[0]}><Ticket aria-hidden="true"/>{extra[1]}</a>
   </>}
   {d.mine.length?list(d.mine,true):!extra&&!awaitingRecord&&!d.restriction&&<Result link={d.config.accepting&&!alumniAccount(d)?'apply':'home'} label={d.config.accepting&&!alumniAccount(d)?'교통비 신청하기':'행사 안내 보기'}>아직 신청한 교통비가 없어요.</Result>}
  </section>}
  {tab==='taxi'&&(trip||settled?<MyTaxi data={d} run={run}/>:<Result link={alumniAccount(d)?'home':'taxi'} label={alumniAccount(d)?'행사 안내 보기':'택시 동행 찾기'}>참여 중이거나 출발이 확정된 택시가 없어요.</Result>)}
  {tab==='sponsor'&&<>
   <section className="stack"><h2>내게 연결된 후원</h2>
    {past.map(r=><PastConnections key={r.id} r={r} run={run}/>)}
    {incoming.length?list([...incoming].sort(byStudentAction),true):!past.length&&<p className="box">아직 연결된 후원이 없어요. 승인된 신청에 후원자가 연결되면 여기에 표시됩니다.</p>}
   </section>
   {d.giving.length||lapsed?giving:!awaitingRecord&&<section className="stack"><h2>내가 보낸 후원</h2>
    <Result link="give" label="후원하기">{pastGiftsOnly?'진행 중인 후원이 없습니다. 종료된 연결은 상단 알림함에서 확인할 수 있어요.':'이 계정으로 참여한 후원이 없어요.'}</Result>
   </section>}
  </>}
  <p className="small">로그인은 이 탭에서 최대 12시간 유지됩니다. 공용 기기에서는 사용 후 로그아웃하세요. 비회원으로 참여한 내역은 로그아웃한 뒤 해당 브라우저나 개인 조회키로 확인할 수 있어요.</p>
 </div>
}
// Also hide the reminder in an idle tab if the next network refresh is late.
function usePhotoDeadline(data:Dashboard,offset:number){
 const end=data.inbox.some(n=>n.kind==='photoInvite')?photoInviteDeadline(data.ktxMission):0
 const [,tick]=useState(0)
 useEffect(()=>{
  if(!end||!Number.isFinite(end))return
  const update=()=>tick(i=>i+1)
  const timer=window.setTimeout(update,Math.max(0,end-Date.now()-offset+10))
  document.addEventListener('visibilitychange',update)
  return()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',update)}
 },[end,offset])
 return Date.now()+offset<end?data.inbox:data.inbox.filter(n=>n.kind!=='photoInvite')
}
export default function Ride({consolePage=false,logout,practiceAvailable}:{consolePage?:boolean,logout?:string,practiceAvailable?:boolean}){
 const ownerConsole=consolePage&&logout==='/owner'
 const [d,set]=useState<Dashboard&{accessOnly?:boolean}>(empty), [route,view]=useState('home'),[menu,toggle]=useState(false),[waiting,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,fail]=useState(''),[notice,notify]=useState('');
 const page=route===personalRoute?'apply':route
 // Never display placeholder totals or enable forms when leaving an access-only screen.
 const loading=waiting||!!d.accessOnly&&!isAccessPage(page)
 const [readError,setReadError]=useState<ReadProblem>()
 const [paymentStale,setPaymentStale]=useState(false)
 const [focus,setFocus]=useState<RecordFocus>()
 // Only a successful, freshly submitted checkout may trigger an automatic
 // reveal. Do not persist the intent or carry it across navigation or login.
 const checkout=useRef<(TransferQuote & {until:number})|null>(null)
 const takeFirstOpen=useCallback((share:RecordView)=>{
  const once=checkout.current
  if(!once||once.id!==share.id)return false
  checkout.current=null
  return exactCheckout(once,share)&&Date.now()<once.until&&!document.hidden&&location.hash==='#me'
 },[])
 const menuButton=useRef<HTMLButtonElement>(null)
 const menuPanel=useRef<HTMLElement>(null)
 useEffect(()=>{
  if(!menu)return
  const outside=(e:Event)=>{
   if(e.target instanceof Node&&!menuButton.current?.contains(e.target)&&!menuPanel.current?.contains(e.target))toggle(false)
  }
  const escape=(e:KeyboardEvent)=>{
   if(e.key==='Escape'){toggle(false);menuButton.current?.focus()}
  }
  document.addEventListener('pointerdown',outside)
  document.addEventListener('focusin',outside)
  document.addEventListener('keydown',escape)
  return ()=>{
   document.removeEventListener('pointerdown',outside)
   document.removeEventListener('focusin',outside)
   document.removeEventListener('keydown',escape)
  }
 },[menu])
 const [draft,saveDraft]=useState<FareDraft>()
 const applicationGuard=useRef<ApplicationGuard|null>(null)
 const returnToForm=useRef('')
 const [offset,setOffset]=useState(0)
 const [notifications,setNotifications]=useState(false)
 const [reads]=useState(()=>refreshGate<'updated'|'expired'|'failed'|'cancelled'>())
 const refreshedRoute=useRef('')
 const lock=useRef(false),counter=useRef(0)
 const invalidate=useCallback(()=>{
  ++counter.current
  reads.cancel()
 },[reads])
 const leaveConsole=useCallback((expired:boolean)=>{
  invalidate();set(empty);setLoading(true);toggle(false)
  window.location.replace(expired?'/admin?expired=1':'/admin')
  return 'expired' as const
 },[invalidate])
 const signOutOwner=async()=>{
  if(lock.current)return
  lock.current=true;invalidate();setBusy(true);fail('');notify('')
  try{
   const res=await fetch('/owner',{method:'POST',headers:{'Content-Type':'application/json','X-Ride':'1'},
    body:JSON.stringify({action:'logout'}),cache:'no-store',redirect:'error'})
   if(!res.ok&&res.status!==401)throw Error()
   leaveConsole(false)
  }catch{
   fail('운영자 로그아웃을 확인하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.')
   lock.current=false;setBusy(false)
  }
 }
 const navigateAfterRead=useCallback((target:string)=>{
  // Hash navigation normally reloads the dashboard. This navigation already has a fresh snapshot.
  if(location.hash!=='#'+target)refreshedRoute.current=target
  jump(target)
 },[])
 const resetAccount=useCallback((message:string,expired:boolean,reloadHere=false)=>{
  invalidate()
  applicationGuard.current?.finish()
  checkout.current=null
  rememberLimit()
  forgetLogin();setFocus(undefined);saveDraft(undefined);returnToForm.current=''
  set(empty);setLoading(false);setReadError(undefined);toggle(false);fail('');notify(message)
  const target=expired?'login':'me'
  view(target)
  if(reloadHere)navigateAfterRead(target)
  else jump(target)
 },[invalidate,navigateAfterRead])
 const sync=useCallback((scope:ReadScope=false)=>reads.request(async (signal):Promise<'updated'|'expired'|'failed'|'cancelled'>=>{
  const i=++counter.current
  const login=consolePage?null:currentLogin()
  let status=0
  try{
   const headers:Record<string,string>=consolePage?{'x-ride-console':'1'}:login?loginHeaders(login):receiptHeaders(readKey())
   if(login){
    headers['x-ride-enrollment']=enrollmentFormat
    headers['x-ride-photo-invite']='1'
    headers['x-ride-inquiry']='1'
    headers['x-ride-donor-notice']='2'
   }
   if(!consolePage)headers['x-ride-receipt-notices']='1'
   if(scope&&!consolePage)headers['x-ride-summary']=scope==='access'?'access':'public'
   const res=await fetch('/api',{cache:'no-store',headers,signal})
   if(i!==counter.current)return 'cancelled'
   status=res.status
   if(ownerConsole&&res.status===401)return leaveConsole(true)
   if(login&&res.status===401){resetAccount('로그인이 만료되었습니다. 다시 로그인해 주세요.',true);return 'expired'}
   if(!res.ok)throw Error()
   const j=await res.json() as Dashboard&{accessOnly?:boolean}
   if(i!==counter.current)return 'cancelled'
   if(j.accessOnly&&(scope!=='access'||login||consolePage))throw Error()
   if(ownerConsole&&!j.admin)return leaveConsole(true)
   if(login&&!j.mail.verified){resetAccount('계정을 다시 확인해 주세요.',true);return 'expired'}
   setPaymentStale(false)
   setOffset(j.serverNow-Date.now());set(j.accessOnly?{...empty,...j}:j);setLoading(false);setReadError(undefined)
   return 'updated'
  }catch{
   if(i!==counter.current)return 'cancelled'
   setPaymentStale(true)
   setReadError(readProblem(status,navigator.onLine))
   return 'failed'
  }
 },scope),[consolePage,reads,resetAccount,ownerConsole,leaveConsole])
 const refreshPayment=useCallback(()=>{
  setPaymentStale(true)
  if(lock.current)return
  invalidate()
  void sync()
 },[invalidate,sync])
 const payments=usePaymentGuard(d.giving,paymentStale,refreshPayment)
 useEffect(()=>{
  const go=(event?:HashChangeEvent)=>{
   if(event&&applicationGuard.current?.handleHash())return
   if(!consolePage&&location.hash==='#admin'){location.replace('/admin');return}
   const screen=location.hash.slice(1)||'home'
   if(screen!=='me'){checkout.current=null;setFocus(undefined)}
   if(screen!=='login'&&screen!=='verify')returnToForm.current=''
   else if(event){
    const from=new URL(event.oldURL).hash.slice(1)
    if(from==='apply'||from===personalRoute)returnToForm.current=from
   }
   const fresh=!!event&&refreshedRoute.current===screen
   refreshedRoute.current=''
   view(consolePage?'admin':screen);toggle(false);window.scrollTo(0,0)
   if(!fresh&&!lock.current){fail('');setReadError(undefined);void sync(!consolePage&&readScope(screen))}
  }
  const restored=(e:PageTransitionEvent)=>{if(e.persisted&&(!consolePage||ownerConsole))location.reload()}
  const changed=(event:StorageEvent)=>{if(!consolePage&&!currentLogin()&&(!event.key||event.key==='samyook.receipt.v1'))location.reload()}
  go();window.addEventListener('hashchange',go);window.addEventListener('storage',changed);window.addEventListener('pageshow',restored)
  return ()=>{invalidate();window.removeEventListener('hashchange',go);window.removeEventListener('storage',changed);window.removeEventListener('pageshow',restored)}
 },[sync,consolePage,invalidate,ownerConsole])
 const [vacancy,reviewVacancy]=useState<Vacancy>()
 const watches=useTaxiWatches(d,offset,consolePage,room=>{
  const open=()=>{reviewVacancy(room);toggle(false);jump('taxi')}
  if(applicationGuard.current)applicationGuard.current.ask(open)
  else open()
 })
 useEffect(()=>{if(!d.mail.verified)reviewVacancy(undefined)},[d.mail.verified])
 const participating=hasLiveActivity(d)||!!watches?.items.length
 const gathering=d.taxi.currents?.find(t=>t.selfService&&!t.confirmed&&t.departure-d.serverNow<=900000&&t.departure-d.serverNow>=-1800000)
 const meetingOpen=!!gathering&&(page==='taxi'||page==='me')
 useEffect(()=>{
  let timer:number|undefined
  const tick=()=>{if(!lock.current)void sync(!consolePage&&readScope(page))}
  const schedule=()=>{
   window.clearInterval(timer)
   const delay=meetingOpen&&!loading&&!document.hidden?3500:refreshDelay({page,operator:consolePage,active:participating,notifications,hidden:document.hidden,loading})
   // Stagger background reads when a group arrives together. Manual refresh is immediate.
   if(delay)timer=window.setInterval(tick,consolePage?delay:delay+Math.floor(Math.random()*2000))
  }
  const resume=()=>{schedule();if(!document.hidden&&!lock.current)void sync(!consolePage&&isAccessPage(page)?'access':false)}
  schedule()
  document.addEventListener('visibilitychange',resume)
  return ()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',resume)}
 },[sync,page,consolePage,participating,notifications,loading,meetingOpen])
 useEffect(()=>{
  if(consolePage||!d.serverNow)return
  const rows=[...d.mine,...d.giving,...d.mine.flatMap(r=>r.parts||[])]
  const next=rows.reduce((t,r)=>{
   if(r.state==='authorized'&&r.transferExpiresAt)return Math.min(t,Math.max(r.transferExpiresAt,d.serverNow))
   if(r.payoutUntil&&r.payoutUntil>d.serverNow)return Math.min(t,r.payoutUntil)
   if(!r.expiresAt||r.state!=='offered')return t
   const warning=r.expiresAt-300000
   return Math.min(t,warning>d.serverNow?warning:r.expiresAt)
  },Infinity)
  if(!Number.isFinite(next))return
  const timer=setTimeout(()=>{if(!lock.current)sync()},Math.max(500,next-Date.now()-offset+150))
  return()=>clearTimeout(timer)
 },[d,offset,sync,consolePage])
 useEffect(()=>{
  if(!d.mail.verified||consolePage)return
  const login=currentLogin()
  const timer=setTimeout(()=>{resetAccount('로그인 시간이 만료되었습니다. 다시 로그인해 주세요.',true,true);sync()},Math.max(0,(login?.expiresAt||0)-Date.now()))
  return()=>clearTimeout(timer)
 },[d.mail.verified,consolePage,resetAccount,sync])
 useEffect(()=>{if(notice){const timer=setTimeout(()=>notify(''),5000);return()=>clearTimeout(timer)}},[notice])
 const run:Run=async(action,values={},message='저장했습니다.',go)=>{
 if(lock.current)return
 const row=typeof values.id==='string'&&typeof values.rev==='number'?{id:values.id,rev:values.rev}:undefined
 const prior=row&&payments.current(row)
 if(row&&(action==='send'||action==='reveal')&&(paymentStale||prior&&(action==='reveal'||prior!=='verify'))){
  refreshPayment();return
 }
 lock.current=true;invalidate();setBusy(true);fail('');notify('')
 try{
  const login=consolePage?null:currentLogin()
  if(action==='studentLogout'){
   resetAccount('로그아웃했습니다.',false,true)
   await sync()
   if(login)try{const res=await revokeLogin(login);if(!res.ok)throw Error()}catch{
     fail('이 탭에서 로그아웃했습니다. 서버에 연결할 수 없어 세션 종료를 확인하지 못했습니다.')
   }
   return
  }
  let headers:Record<string,string>=consolePage?{'x-ride-console':'1'}:{}
  if(!consolePage&&action!=='mailConfirm'){
   if(d.mail.verified&&!login){resetAccount('다시 로그인해 주세요.',true,true);await sync();return}
   try{headers=login?loginHeaders(login):receiptHeaders(readKey(action==='match',d.mail.legacyKey))}
   catch(e){fail((e as Error).message);return}
  }
  if(row&&action==='send')payments.publish(row,'checking')
  const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json','X-Ride':'1',...headers},body:JSON.stringify({...values,action})})
  const j=await res.json() as {error?:string;state?:string;id?:string;amount?:number;session?:string;expiresAt?:number;masked?:string;noticeToken?:string;cleanupPending?:boolean;immediate?:boolean}
  if(!res.ok){
   if(row&&action==='send'){setPaymentStale(true);payments.publish(row,'verify')}
   fail(j.error||'요청을 처리하지 못했습니다.');await sync();return
  }
  if(row&&['send','receive','report','releaseUnopened','answerTransfer'].includes(action))payments.publish(row,'stop')
  if(action==='mailConfirm'){
   if(!j.session||!j.expiresAt||!j.masked)throw Error()
   const issued={session:j.session,expiresAt:j.expiresAt,masked:j.masked,noticeToken:j.noticeToken}
   try{rememberLogin(issued)}catch(e){await revokeLogin(issued).catch(()=>{});fail((e as Error).message);return}
   invalidate();setFocus(undefined);saveDraft(undefined);set(empty);setLoading(true)
   if(returnToForm.current&&go==='me'&&values.kind!=='alumni')go=returnToForm.current
   returnToForm.current=''
  }
  if(action==='apply'){applicationGuard.current?.finish();saveDraft(undefined)}
  const quote=action==='match'&&j.id?transferQuote(j.id,j.amount,values.max):undefined
  if(action==='match'){
   checkout.current=null
   rememberLimit(quote)
   // The new card is focused on navigation. A floating toast obscures its amount on small screens.
   if(j.immediate===true)message=''
  }
  if(j.id&&(action==='apply'||action==='match')){
   setFocus({ref:j.id,role:action==='apply'?'student':'donor',kind:'submitted',amount:0})
  }
  const status=await sync()
  if(status==='expired'||status==='cancelled')return j
  if(quote&&quote.limit===quote.amount&&j.immediate===true&&values.instantOnly===true&&status==='updated'&&
     go==='me'&&location.hash==='#give'&&!document.hidden){
   checkout.current={...quote,until:Date.now()+10000}
  }
  if(action==='send'){
   if(status==='failed'){
    setLoading(true)
    fail('송금 사실을 알렸지만 최신 내역을 불러오지 못했어요. 다시 송금하지 말고 내역을 다시 불러와 주세요.')
    return j
   }
   message='송금 완료를 표시했어요. 학생의 수령 확인을 기다리고 있습니다.'
   requestAnimationFrame(()=>{
    const giving=document.getElementById('my-giving')
    giving?.focus({preventScroll:true});giving?.scrollIntoView({block:'start'})
   })
  }
  if(j.cleanupPending){
   const retry=['retryProofCleanup','cleanup','enrollClean'].includes(action)
   message=(retry?'':message+' ')+'아직 삭제되지 않은 사진이 있어 매시간 다시 시도합니다.'
  }
  notify(action==='enroll'&&j.state==='approved'?'재학 인증을 마쳤습니다.':action==='enroll'&&values.kind!=='alumni'&&j.state==='pending'?'글자를 읽기 어려워 운영자에게 검토를 요청했습니다.':message)
  if(go){
   if(status==='updated')navigateAfterRead(go)
   else jump(go)
  }
  return j
 }catch{
  if(action==='send'){
   setPaymentStale(true)
   if(row)payments.publish(row,'verify')
   setLoading(true)
   fail('송금 알림이 저장됐는지 확인할 수 없어요. 추가 이체는 하지 말고 은행 앱과 후원 내역을 확인해 주세요.')
   setReadError(readProblem(0,navigator.onLine))
  }else fail(actionProblem(action))
 }
 finally{lock.current=false;setBusy(false)}
 }
 const props={data:d,run},title=page==='funding'?'금액대별 현황':page==='verify'&&d.mail.verified?'재학·동문 인증':page==='me'&&!d.mail.verified?'비회원 내역':nav.find(([id])=>page===id)?.[1]||'홈'
 const inProgress=!!d.taxi.current||[...d.mine,...d.giving].some(r=>active.includes(r.state)||r.parts?.some(p=>active.includes(p.state)))
 const guest=hasGuestRecords(d)
 const missing=!consolePage&&/^[a-z]/i.test(page)&&page!=='funding'&&!nav.some(([id])=>id===page)
 const retry=()=>{if(!lock.current){setReadError(undefined);void sync(!consolePage&&isAccessPage(page)?'access':false)}}
 // Keep the existing form and any more important action warning on a background read failure.
 const warning=error||(!loading&&readError?readError.title+' '+readError.help:'')
 const studentsOnly=alumniAccount(d)&&(page==='apply'||page==='taxi'&&!d.taxi.current&&!d.taxi.settlement)
 const menuCall=!consolePage&&page!=='taxi'&&page!=='login'&&page!=='verify'
 const access=eligibility(d)
 const guided=page==='apply'&&!d.restriction&&!studentsOnly&&(!!d.config.accepting||!!access.lateParkingUntil)&&access.canSelf
 const notices=usePhotoDeadline(d,offset)
 const photoInvite=!consolePage&&!loading&&!guided&&d.mail.verified&&notices.find(n=>n.kind==='photoInvite'&&!n.read)
 // A targeted prompt can arrive on a live tab. Only link to an actionable
 // application in that same snapshot and suppress its older inline reminder.
 const registration=d.receiptInquiry?.kind==='payoutRegistration'?d.receiptInquiry:undefined
 const payoutTarget:RecordFocus|undefined=registration&&d.mail.verified&&d.mail.school&&d.config.funding===1&&
  d.enrollment.state==='approved'&&!d.restriction&&registration.amount>0&&d.mine.some(r=>
   r.id===registration.ref&&r.state==='ready'&&r.canRegisterPayout&&r.remaining===registration.amount)
  ?{kind:'payoutInvite',role:'student',ref:registration.ref,amount:registration.amount}:undefined
 const invite=!consolePage&&!loading&&d.mail.verified&&!guided&&d.inbox.find(n=>
  n.kind==='payoutInvite'&&n.ref!==payoutTarget?.ref&&n.role==='student'&&!n.read&&d.mine.some(r=>r.id===n.ref&&
    (n.rematch?page!=='me'&&r.needsRematchPayout:r.canRegisterPayout)))
 const reminder=!consolePage&&!loading&&!guided&&page!=='me'&&!photoInvite&&!invite&&d.inbox.find(n=>
  (n.kind==='receiptNudge'||n.kind==='receiptFinal')&&n.role==='student'&&!n.read&&d.mine.some(r=>
    r.id===n.ref&&r.state==='sent'||r.parts?.some(p=>p.id===n.ref&&p.state==='sent')))
 const openRecord=(n:RecordFocus)=>{
  const open=()=>{setFocus({...n});toggle(false);jump('me')}
  if(applicationGuard.current)applicationGuard.current.ask(open)
  else open()
 }
 const depositRef=d.receiptInquiry?.kind==='studentDeposit'&&d.mail.verified&&d.mail.school?d.receiptInquiry.ref:undefined
 const depositCase=depositRef?d.disputes?.find(c=>c.mine==='student'&&c.ref===depositRef&&(c.state==='open'||c.state==='review')):undefined
 const inquiryTarget:RecordFocus|undefined=payoutTarget??(depositCase?
  {kind:'reviewing',role:'student',ref:depositCase.ref,amount:depositCase.amount}:undefined)
 const inquiry=registration&&!payoutTarget?undefined:d.receiptInquiry
 const refresh=<button className="refresh" disabled={busy} onClick={()=>{if(!lock.current){fail('');retry()}}}><RefreshCw aria-hidden="true"/><span>새로고침</span></button>
 const heading=<div className="row heading"><h1>{title}</h1>{refresh}</div>
 const navLinks=nav.slice(1).filter(([k])=>k!=='me'&&k!=='verify'&&k!=='login'&&(k!=='admin'||consolePage&&d.admin)).map(([k,label])=><a key={k} href={k==='admin'?'/admin':'/#'+k} onClick={()=>toggle(false)} aria-current={page===k?'page':undefined}>{label}</a>)
 return <TaxiWatches.Provider value={watches}>
 <header className={consolePage?undefined:"public-header"}><div className="wrap bar"><a className="brand" href="/#home" onClick={()=>toggle(false)}><img src="/syu.png" alt="삼육대학교" width="40" height="40"/>삼육동행</a><span className="badge">비공식 · 자율 운영</span>
 <nav aria-label="주요 메뉴">{navLinks}</nav>
 {!consolePage&&!loading&&!d.mail.verified&&<a className="signin-link" href="/#login" onClick={()=>toggle(false)}>로그인</a>}
 {!consolePage&&(d.mail.verified||!!(d.mine.length||d.giving.length||d.inbox.length))&&<Inbox data={{...d,inbox:notices}} run={run} onNotifications={setNotifications} onOpenRecord={openRecord}/>}
 {ownerConsole?<button className="personal" type="button" disabled={busy} onClick={signOutOwner} aria-label="운영자 로그아웃"><LogOut aria-hidden="true"/>로그아웃</button>:!consolePage&&(d.mail.verified||guest)&&<a className="personal" href="/#me" onClick={()=>toggle(false)}><UserRound/>{guest?'비회원 내역':'마이페이지'}{inProgress&&<i/>}</a>}
 <button ref={menuButton} className={menuCall?'hamburger all-menu':'hamburger'} type="button" aria-label="전체 메뉴" aria-expanded={menu} aria-controls={menu?'public-menu':undefined} onClick={()=>toggle(!menu)}>{menu?<X/>:<Menu/>}</button>
 {menu&&<nav id="public-menu" ref={menuPanel} className="shown" aria-label="전체 메뉴">{navLinks}{menuCall&&<EmergencyCall/>}</nav>}
 </div></header>
 {!consolePage&&<MobileNav page={page==='funding'?'give':page} active={inProgress} signed={d.mail.verified} guest={guest} loading={loading} onSelect={()=>toggle(false)}/>}
 <main className="wrap">
 {!consolePage&&!loading&&<UrgentNotice config={d.config}/>}
 {!consolePage&&!loading&&d.mail.verified&&inquiry&&(d.mail.school||inquiry.kind==='donorDelay'||inquiry.kind==='donorTransfer')&&
  <ReceiptInquiry key={inquiry.id} inquiry={inquiry} contact={d.config.contact} busy={busy} run={run}
   onReview={inquiryTarget?()=>openRecord(inquiryTarget):undefined}/>}
 {reminder&&<aside className="payout payout-invite" aria-label="후원금 수령 확인 안내">
   <strong>{reminder.kind==='receiptFinal'?'마지막 수령 확인 안내':'후원금 입금을 확인해 주세요'}</strong>
   <p>은행 앱에서 연결별 입금액을 확인해 주세요. 금액이 다르거나 입금되지 않았다면 내역에서 신고할 수 있어요.</p>
   <div className="row">
    <button type="button" className="btn main" disabled={busy} onClick={()=>{void run('readNotices',{ids:[reminder.id]},'');openRecord(reminder)}}>후원 내역 보기</button>
    <button type="button" className="link" disabled={busy} onClick={()=>void run('readNotices',{ids:[reminder.id]},'')}>닫기</button>
   </div>
 </aside>}
 {photoInvite&&<aside className="payout payout-invite" aria-label="현장 사진 제출 안내">
   <strong><Camera size={20} aria-hidden="true"/>{photoInviteTitle}</strong>
   <p>마이페이지에서 촬영 미션을 확인하세요. 시간이 지났다면 현장에서 새 미션을 받고 5분 안에 사진을 제출해 주세요.</p>
   <div className="row">
    <button type="button" className="btn main" disabled={busy} onClick={()=>{void run('readNotices',{ids:[photoInvite.id]},'');openRecord(photoInvite)}}>현장 인증으로 이동</button>
    <button type="button" className="link" disabled={busy} onClick={()=>void run('readNotices',{ids:[photoInvite.id]},'')}>닫기</button>
   </div>
 </aside>}
 {invite&&<aside className="payout payout-invite" aria-label="기존 교통비 신청 안내">
   {invite.rematch?<><strong>새 후원자와 연결하려면 계좌를 다시 등록해 주세요</strong>
    <p>기존 신청은 그대로예요. 남은 {won(invite.amount)}을 후원받으려면 마이페이지에서 본인 계좌를 등록하고 계좌 제공에 동의해 주세요.</p>
   </>:invite.renewal?<><strong>남은 교통비를 후원받으려면 계좌를 다시 등록해 주세요</strong>
    <p>기존 신청과 후원 내역은 그대로예요. 마이페이지에서 ‘계좌 미리 등록’을 켜고 본인 계좌를 입력한 뒤 동의해 주세요.</p>
    <p>등록 후 최대 24시간 동안 남은 금액이 모두 연결될 때까지 인원 제한 없이 후원자가 바로 송금할 수 있어요. 계좌번호는 이 사이트에서만 입력하세요.</p>
   </>:<><strong>다시 신청하지 않고 계좌를 등록할 수 있어요</strong>
    <p>이미 접수한 교통비 신청은 그대로 유지돼요. 마이페이지에서 ‘계좌 미리 등록’을 켜고 동의하면, 승인 후 등록 기한 안에 연결되는 후원자가 바로 송금할 수 있어요. 등록은 선택이며 계좌번호는 사이트 안에서만 입력하세요.</p>
   </>}
   <div className="row">
    <button type="button" className="btn main" disabled={busy} onClick={()=>{void run('readNotices',{ids:[invite.id]},'');openRecord(invite)}}>내 신청에서 계좌 등록하기</button>
    <button type="button" className="link" disabled={busy} onClick={()=>void run('readNotices',{ids:[invite.id]},'')}>닫기</button>
   </div>
 </aside>}
 {!consolePage&&!loading&&!meetingOpen&&gathering&&<a href="#taxi" className="menu-row" aria-live="polite"><CarTaxiFront aria-hidden="true"/><div><strong>{gathering.destination} {gathering.direction==='inbound'?'출발':'도착'} · {gathering.team}조</strong><span>{gathering.departure<=d.serverNow?'조원과 만나셨나요?':gathering.departure-d.serverNow<=300000?'출발까지 5분 이내예요.':'이제 집결지에 모일 시간이에요.'} 내 동행 확인하기</span></div><ChevronRight aria-hidden="true"/></a>}
 {(warning||notice)&&<div role="alert" className={'toast '+(warning?'alert':'')}>{warning||notice}<button onClick={()=>{fail('');notify('');if(!loading)setReadError(undefined)}} aria-label="닫기"><X/></button></div>}
 {!loading&&!busy&&!readError&&(page==='taxi'||page==='home'||page==='me')&&<VacancyBanner/>}
 {missing?<NotFound/>:loading?<ReadState page={page} problem={readError} busy={busy} retry={retry} contact={d.config.contact}/>:title==='홈'?<Home data={d} offset={offset}/>:<div className={'inner '+(page==='admin'?'wide':'')}>
 {!guided&&heading}
 <fieldset disabled={busy}>{page==='verify'||page==='login'?<Verify {...props} login={page==='login'}/>:page==='guide'?<Guide c={d.config}/>:page==='admin'?(d.admin&&consolePage?<Administration {...props} practiceAvailable={practiceAvailable}/>:<Result>운영자 계정으로만 접근할 수 있습니다.</Result>):studentsOnly?<Result link="give" label="후원하기">교통비 신청과 택시 동행은 재학생만 이용할 수 있어요. 동문 계정으로는 후원에 참여할 수 있습니다.</Result>:page==='apply'&&d.restriction?
 <Result link="me" label="제한 사유와 이의 신청 보기">현재 교통비 신청이 제한됐어요. 마이페이지에서 제한 사유를 확인하거나 이의를 신청할 수 있어요.</Result>:page==='apply'?<ServerOffset.Provider value={offset}>
  <div className="stack">{!guided&&!access.hasLateParking&&(!d.config.accepting||!access.canGroup)&&<KtxCheckin {...props}/>}<Application {...props} guard={applicationGuard} draft={draft} save={saveDraft} preferPersonal={route===personalRoute}
   refresh={refresh} legacyIntro={guided?heading:undefined}/></div></ServerOffset.Provider>:page==='give'?
 <div className="stack"><DonateForm key={d.matchVersion} {...props}/><FundingBoard data={d}/></div>:
 page==='funding'?<div className="stack"><FundingBoard data={d}/><a className="btn main" href="#give">후원하기</a></div>:
 page==='taxi'?<Taxi {...props} requested={vacancy} consumed={()=>reviewVacancy(undefined)}/>:<ServerOffset.Provider value={offset}><SupportAddress.Provider value={d.config.contact}><History {...props} focus={focus} safety={{guard:payments,retry:refreshPayment,takeFirstOpen}}/></SupportAddress.Provider></ServerOffset.Provider>}</fieldset>
 {page==='me'&&<div style={{marginTop:16}}><Support contact={d.config.contact}/></div>}
 {busy&&<div className="working" role="status">처리 중입니다…</div>}</div>}
 </main>
 <footer><div className="wrap row"><div><b>삼육동행</b><p>학생·동문·시민이 자율 운영하는 비공식 서비스입니다.</p><p className="credit"><a href="https://www.syu.ac.kr/about-sahmyook/symbols-ui/logo-ui/" target="_blank" rel="noreferrer">마크</a> · <a href="https://www.syu.ac.kr/about-sahmyook/symbols-ui/character/" target="_blank" rel="noreferrer">수야·수호</a> © 삼육대학교</p></div><div className="links"><Support contact={d.config.contact} mode="link"/><a href="/#guide">이용 및 개인정보 안내</a>{consolePage&&d.admin&&<a href="/admin">운영 관리</a>}{ownerConsole?<button type="button" onClick={signOutOwner} disabled={busy}>운영자 로그아웃</button>:consolePage&&logout&&<a href={logout} target="_top">운영자 로그아웃</a>}</div></div></footer>
 </TaxiWatches.Provider>
}

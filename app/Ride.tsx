'use client';
import {useEffect,useState,useCallback,useRef, type ReactNode} from 'react';
import {LogOut,CarTaxiFront,ChevronRight,Ticket,UserRound,Check,Menu,X,RefreshCw,ShieldCheck,House,Heart,Info,Route,LogIn,GraduationCap,ReceiptText,CircleAlert,CircleCheck} from 'lucide-react';
import {FundingBoard} from './FundingBoard'
import {EmergencyCall} from './EmergencyCall'
import {FinalResult} from './FinalResult'
import {NoticeBar} from './NoticeBar'
import {noPromise} from './policy'
import {noticesFor,reportFor} from './public-feed'
import {Inbox} from './Inbox'
import {hasLiveActivity,isPublicSummaryPage,refreshDelay,refreshGate} from './refresh-policy'
import {ReportForm,MyDisputes,focusDispute} from './Dispute'
import {OfferClock, ServerOffset} from './OfferClock'
import {ReceiptKey,ReceiptRestore,readKey,receiptHeaders} from './Receipt'
import {currentLogin,loginHeaders,rememberLogin,forgetLogin,revokeLogin} from './student-session'
import {Application} from './Application'
import {DonateForm,DonateGuide,GivingLink,donationStatus} from './DonateForm'
import {pendingReceiptLimit} from './donation-policy'
import {onPaymentStop,stopPayment} from './payment-visibility'
import {eligibility,type FareDraft} from './application-flow'
import {maxPhotoMB} from './receipt-files'
import './mobile.css'
import './home.css'
import './states.css'
import {alumniAccount,enrollmentFormat,phases,type Phase,empty,states,showCode,won, type Config,type RideNotice,type Dashboard,type RecordView} from './data';
import {Administration} from './Administration';
import {Taxi,MyTaxi} from './Taxi'
import {RecordSummary,StatusText,TodoList} from './RecordParts'
import {recordStatus,todos,type Todo} from './record-status'
import {Share} from './Share'
import {Support} from './Support'
import {RouteLine} from './RouteLine'
import {Guide} from './Guide'
import {closedIntake,dDay,koreaDay,longDate,shortDate,untilMidnight} from './event-status'
import {askOperators,homeGuide,openTrips,statsView} from './home-guide'
import {MailLink,Verify} from './Mail'
import {ActButton,BusyButton,DoingNow,progressOf,type Doing} from './Busy'
import {HomeSkeleton,PageSkeleton} from './Skeleton'
import {NotFound} from './NotFound'
import {isReadProblem,missingPage,problemText,readProblem,sessionEnded,unknownResult,type ReadProblem} from './read-problem'
export type Run=(action:string,values?:Record<string,unknown>,message?:string,go?:string,failed?:(status:number,message:string)=>void)=>Promise<any>;
type Screen={data:Dashboard,run:Run}
const personalRoute='apply/personal'
const nav=[['home','홈'],['verify','회원가입'],['login','로그인'],['apply','교통비 신청'],['give','후원하기'],['taxi','택시 동행'],['guide','이용 안내'],['me','마이페이지'],['admin','운영 관리']];
const shortcuts=[['home','홈',House],['apply','교통비 신청',Ticket],['taxi','택시 동행',CarTaxiFront],['give','후원하기',Heart]] as const
// Guests still need the private record screen for bank details and their receipt key.
const hasGuestRecords=(d:Dashboard)=>!d.mail.verified&&!!(d.mine.length||d.giving.length||d.inbox.length||d.disputes?.length||d.taxi.current||d.taxi.settlement)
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
const active=['offered','authorized','sent','hold'];
export const formatDate=longDate;
export const time=(v:number)=>new Date(v).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Seoul'});
const sentAlready='이미 송금했다면 다시 송금하지 말고 은행 거래 내역과 현재 후원 상태를 확인해 주세요.'
const jump=(h:string)=>{location.hash=h;window.scrollTo(0,0)};
export function Field({label,children}:{label:string;children:ReactNode}){return <label className="field"><span>{label}</span>{children}</label>}
export function Agree({children}:{children:ReactNode}){return <label className="agree"><input type="checkbox" name="consent" required/><span>{children}</span></label>}
export function Note({children}:{children:ReactNode}){return <div className="note"><Info size={18}/><div>{children}</div></div>}
export function Result({title,children,link='home',label='홈으로'}:{title?:string,children:ReactNode,link?:string,label?:string}){return <div className="box blank"><Route size={36} aria-hidden="true"/>{title&&<h2>{title}</h2>}<p>{children}</p><a className="btn soft" href={'#'+link}>{label}</a></div>}
function additionalClaim(d:Dashboard,access:ReturnType<typeof eligibility>){
 const {left,canSelf,canGroup,canInbound,canOutbound}=access
 if(!d.config.accepting||!d.mine.length||alumniAccount(d)||(!canSelf&&!canGroup))return
 const label=!canSelf?'조별 택시비':canInbound&&canOutbound?'개인 교통비':canInbound?'오는 길':'귀갓길'
 // The ordinary #apply link from the taxi ticket defaults to the group form.
 const href=canSelf&&canGroup?'#'+personalRoute:'#apply'
 return [href,label+' 신청하기','남은 한도 '+won(left)] as const
}
const Figure=({n,unit}:{n:number;unit:string})=><>{n.toLocaleString('ko-KR')}<small>{unit}</small></>
function EventDay({date,offset}:{date:string;offset:number}){
 const [today,check]=useState(()=>koreaDay(Date.now()+offset))
 useEffect(()=>{
  let timer:number
  const update=()=>{
   const now=Date.now()+offset
   check(koreaDay(now));window.clearTimeout(timer)
   timer=window.setTimeout(update,untilMidnight(now)+500)
  }
  update()
  document.addEventListener('visibilitychange',update)
  return ()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',update)}
 },[offset])
 const label=dDay(date,today)
 return label?<span className="tag d-day">{label}</span>:null
}
function Home({data,offset}:{data:Dashboard;offset:number}){
 const c=data.config,t=data.stats,stage=c.stage as Phase
 const shut=closedIntake(data),access=eligibility(data),trips=openTrips(data)
 const {headline,lead,actions}=homeGuide(data,shut,{
  alumni:alumniAccount(data),access,extra:additionalClaim(data,access),
  donation:{...donationStatus(data),limit:pendingReceiptLimit}
 })
 const view=statsView(data,shut),report=reportFor(data)
 return <>
 <section className="home-top">
  <div><p className="home-event"><span>{shortDate(c.date)} {c.name}</span>{stage==='closed'||stage==='settle'?<span className="tag d-day">{report?'정산 완료':stage==='settle'?'후원·정산 진행 중':'행사 종료'}</span>:<EventDay date={c.date} offset={offset}/>}</p><h1>{headline[0]}<br/>{headline[1]}</h1>
   <p>교통비 부담으로 학생총회 참여를 망설이지 않도록 <br/>학생과 동문, 시민이 함께합니다.</p></div>
  <div className="home-act">{lead&&<p>{lead}</p>}
   <div className="act-tiles">{actions.map(([href,label,hint],i)=>href===askOperators
    ?<Support key={label} contact={c.contact} mode="tile"/>
    :<a key={label} href={href} className={'act-tile '+(i?'':'is-main')}><b>{label}</b><span>{hint}</span></a>)}</div></div>
  <RouteLine stage={stage}/>
 </section>
 {report&&<FinalResult report={report} date={c.date}/>}
 <section className="box"><div className="row"><h2>{c.name}</h2><div className="event-status"><span className={'tag '+(!c.accepting?'off':'')}>{c.accepting?'학생 신청 접수 중':{before:'학생 신청 시작 전',ended:'학생 신청 마감',unknown:'현재 신청 불가'}[shut]}</span><span className={'tag '+(!c.funding?'off':'')}>{c.funding?'후원 연결 진행 중':{before:'후원 시작 전',ended:'후원 마감',unknown:'현재 후원 불가'}[shut]}</span></div></div>
 <p className="event-notice">{c.accepting?'학교 이메일과 수윙스로 재학 인증을 마친 뒤 교통비를 신청해 주세요.':c.funding?'지금은 이미 접수된 신청의 후원 연결만 진행하고 있어요.':c.date?'지금은 새 교통비 신청과 후원을 받지 않아요. 기존 신청은 내역에서 확인해 주세요.':'행사를 준비하고 있어요. 일정과 신청 안내를 이곳에서 알려 드려요.'}</p>
 <dl className="event-facts">{[['총회 날짜',formatDate(c.date)],['장소',c.place||'추후 공지'],['1인 최대 신청 한도',c.cap?won(c.cap):'추후 공지']].map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
 <p className="cap-note"><Info aria-hidden="true"/>{noPromise}</p>
 </section>
 <section className="box menu-list" aria-label="바로가기">
  <MailLink data={data}/>
  {!data.mail.verified&&!hasGuestRecords(data)&&<a className="menu-row" href="#me"><ReceiptText aria-hidden="true"/><div><strong>비회원 후원 내역 찾기</strong><span>이미 참여하셨다면 후원 내역을 확인해 보세요</span></div><ChevronRight aria-hidden="true"/></a>}
  <a className="menu-row" href="#taxi"><CarTaxiFront aria-hidden="true"/><div><strong>{data.taxi.current?'내 택시 동행':'귀갓길 택시 동행'}</strong><span>{data.taxi.current?data.taxi.current.destination+' · '+data.taxi.current.team+'조':trips?'모집 중인 회차 '+trips+'개':data.taxi.slots.length?'지역별 모집 시간 확인하기':stage==='closed'?'이용 안내와 참여 내역을 확인해요':'같은 역까지 2~4명이 함께 가요'}</span></div><ChevronRight aria-hidden="true"/></a>
  <Share config={c}/>
  <Support contact={c.contact} mode="menu"/>
 </section>
 {!report&&<section className="box stats"><div className="row"><h2>{view==='result'?'교통비 지원 결과':'교통비 지원 현황'}</h2><a href="#funding" className="link">금액대별 현황 보기 <ChevronRight size={16}/></a></div>
 {view==='missing'?<p className="fund-soon">지원 현황을 불러오지 못했어요. 잠시 후 새로고침해 주세요.</p>
 :view==='soon'?<p className="fund-soon">학생총회 교통비 신청과 후원 연결이 시작되면 이곳에서 지원 현황을 확인할 수 있어요.</p>
 :<><div className="fund-figures"><div className="fund-total"><span>{view==='result'||stage==='settle'?'전달 완료 교통비':'전달된 교통비'}</span><b><Figure n={t.total} unit="원"/></b></div>
  <dl className="fund-counts">{([['후원 대기 중',t.waiting],['후원 연결 중',t.progress],['수령 확인 완료',t.done]] as const).slice(view==='result'?2:0).map(([key,n])=><div key={key}><dt>{key}</dt><dd><Figure n={n} unit="건"/></dd></div>)}</dl></div>
 {view==='result'&&<p className="fund-soon">학생들의 발걸음에 함께해 주신 모든 분께 감사드립니다.</p>}
 {!!c.funding&&!t.waiting&&<p className="fund-soon">후원 접수는 열려 있지만 지금은 후원을 기다리는 신청이 없어요.</p>}
 <p className="small">{stage==='settle'&&'현재까지 '}학생이 실제로 받았다고 확인한 금액만 집계해요. 분할 후원 한 건이 여러 상태에 표시될 수 있어요.</p></>}
 </section>}
 {stage!=='closed'&&<HowTo/>}</>
}
function HowTo(){
 return <section className="box menu-list"><h2>어떻게 참여하나요?</h2>
 <a className="menu-row" href="#apply"><div><h3>학생으로 신청하기</h3><p>재학 인증 후 오는 길과 귀갓길을 한 번에 또는 따로 신청해 주세요. 실제로 낸 금액과 개인정보를 가린 영수증이 필요해요.</p></div><ChevronRight aria-hidden="true"/></a>
 <a className="menu-row" href="#give"><div><h3>교통비 보태기</h3><p>회원가입 없이 누구나 후원할 수 있어요. 후원 한도를 정하면 운영진이 확인한 신청 중 가장 오래 기다린 한 건과 연결돼요.</p></div><ChevronRight aria-hidden="true"/></a>
 <a className="menu-row" href="#me"><div><h3>내역에서 확인하기</h3><p>연결과 송금 상태를 확인해 주세요. 입금이 되지 않았다면 바로 신고할 수 있어요.</p></div><ChevronRight aria-hidden="true"/></a>
 </section>
}
export async function photo(file:File){
 // `cause` lets the receipt form explain the problem in its own words.
 if(file.size>maxPhotoMB*1024*1024)throw Error('사진 한 장은 '+maxPhotoMB+'MB 이하로 선택해 주세요.',{cause:'large'})
 const img=await createImageBitmap(file).catch(()=>{throw Error('사진을 열지 못했어요. JPG 또는 PNG 사진으로 다시 선택해 주세요.',{cause:file.size?'open':'empty'})})
 const scale=Math.min(1,1600/Math.max(img.width,img.height)),cv=document.createElement('canvas');
 cv.width=Math.round(img.width*scale);cv.height=Math.round(img.height*scale)
 const ctx=cv.getContext('2d')!;ctx.fillStyle='white';ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(img,0,0,cv.width,cv.height);img.close()
 const data=cv.toDataURL('image/jpeg',.82)
 if(data.length>=2200000)throw Error('사진 용량이 커서 올리지 못했어요. 필요한 부분만 잘라 다시 첨부해 주세요.',{cause:'result'})
 return data
}

export function AlumniBadge({children}:{children:ReactNode}){return <span className="alumni-badge"><GraduationCap aria-hidden="true"/>{children}</span>}
/** Operator view of a claim. Participants see RecordSummary. */
export function RecordHead({r}:{r:RecordView}){
 const reviewing=r.parts?.some(p=>p.state==='hold')
 const fares=[r.inbound&&'오는 길 '+won(r.inbound),r.outbound&&(r.settlement?'택시비 실부담액 ':'귀갓길 ')+won(r.outbound)].filter(Boolean)
 return <><div className="row"><span className={'tag '+r.state}>{reviewing?'입금 확인 보류':r.state==='ready'&&r.parts?.length?'후원 진행 중':states[r.state]}</span><span className="small">{time(r.created)} 접수</span></div>
 <div className="row"><h3 className="id">{showCode(r.id)}</h3><strong className="amount">{won(r.amount)}</strong></div>
 {r.settlement&&<p className="small">조별 택시비 · {showCode(r.settlement)}</p>}
 {r.parent&&<p className="small">신청 {showCode(r.parent)} · 전체 {won(r.fullAmount||r.amount)} 중 이번 후원 {won(r.amount)}</p>}
 {fares.length>0&&<div className="muted">{fares.join(' · ')}</div>}{r.note&&<p className="reason">처리 메모　{r.note}</p>}</>
}
export function Card({r,run,student,approved,practice=false,nested=false}:{r:RecordView,run:Run,student:boolean,approved:boolean,practice?:boolean,nested?:boolean}){
 const openDisputes=()=>focusDispute(r.id)
 const act=(action:string,options={},msg='처리했어요.')=>run(action,{id:r.id,rev:r.rev,...options},msg);
 const press=(a:string,label:string,confirm:string,soft=false)=><ActButton action={a} record={r.id} className={'btn '+(soft?'soft':'main')} onClick={async()=>{
  if(!window.confirm(confirm))return
  const saved=await act(a)
  if(a==='send')setUnsent(!saved)
 }}>{label}</ActButton>
 const s=r.state;
 const [stopped,setStopped]=useState<number>(),[opened,setOpened]=useState(false),[unsent,setUnsent]=useState(false)
 useEffect(()=>{
  if(s==='authorized'&&!student&&!practice)return onPaymentStop(r.id,r.rev,()=>setStopped(r.rev))
 },[r.id,r.rev,s,student,practice])
 const head=<RecordSummary r={r} student={student} approved={approved||practice} nested={nested}/>
 if(s==='authorized'&&!student&&stopped===r.rev)return <article className="box stack">
   {head}<Note>다른 탭에서 이 연결을 처리했어요. 다시 송금하지 말고 최신 내역을 확인해 주세요.</Note>
 </article>
 return <article className="box stack" tabIndex={-1} id={'record-'+r.id}>{head}
 {(!practice||!['authorized','sent'].includes(s))&&<StatusText status={recordStatus(r,{student,approved:approved||practice})}/>}
 {r.alumni&&<AlumniBadge>{student?'삼육대 동문 인증 후원자':'동문 인증 표시 중'}</AlumniBadge>}
 {r.cheer&&<div className="cheer"><b><Heart size={17} fill="currentColor"/>{student?'후원자가 보낸 응원':'내가 보낸 응원'}</b><p>{r.cheer}</p></div>}
 {r.parts?.map(p=><Card key={p.id} r={p} run={run} student={student} approved={approved} practice={practice} nested/>)}
 {s==='offered'&&<OfferClock expiresAt={r.expiresAt||0}>
 {r.paused?<Note>계좌를 전달하거나 송금하지 마세요. 동의 기한이 지나면 이 연결은 해제됩니다.</Note>:student&&!approved?<Note>송금 정보를 전달하려면 먼저 <a className="link" href="#verify">재학 인증</a>을 마쳐 주세요.</Note>:student?<form className="stack" onSubmit={e=>{e.preventDefault(); const f=new FormData(e.currentTarget);act('accept',{bank:f.get('bank'),holder:f.get('holder'),account:f.get('account'),consent:true},'송금 정보를 전달했어요.')}}>
 {practice?<Note>연습 후원자　{r.sender}<br/>아래 가상 계좌만 사용합니다. 실제 송금은 하지 마세요.</Note>
 :<Note>후원자 표시명　{r.sender}<br/>후원자가 직접 적은 별명으로 {r.alumni?'이름은 확인되지 않았습니다. 운영진은 졸업 사실만 확인했습니다.':'신원이 확인되지 않았습니다.'} 계좌 정보가 상대방에게 보이므로 동의 여부를 신중히 선택해 주세요.</Note>}
 <div className="pair"><Field label="은행"><input name="bank" maxLength={24} required readOnly={practice} value={practice?'가상은행':undefined}/></Field><Field label="예금주"><input required name="holder" maxLength={32} readOnly={practice} value={practice?'연습학생':undefined}/></Field></div>
 <Field label={practice?'연습용 계좌번호':'본인 계좌번호'}><input name="account" inputMode="numeric" required autoComplete="off" pattern="[0-9]{7,20}" placeholder="숫자만 입력" readOnly={practice} value={practice?'0000000000':undefined}/></Field>
 <Agree>{practice?'연습용 계좌 정보를 후원자 역할 화면에 표시하는 데 동의합니다.':'위 후원자 1명에게 교통비 1회 송금을 위해 은행·예금주·계좌번호를 송금 처리 시까지 제공하는 데 동의합니다. 거부하면 이번 연결을 진행할 수 없습니다.'}</Agree>
 <ActButton action="accept" record={r.id} className="btn main">동의하고 송금 정보 전달</ActButton></form>:null}
 {press('release',student?'이번 연결 거절':'연결 취소','연결을 취소하고 신청을 후원 대기 상태로 되돌릴까요?',true)}
 </OfferClock>}
 {s==='authorized'&&!student&&<>
 {r.paused?<Note>이미 송금을 마친 경우에만 아래에서 송금 사실을 알려 주세요.</Note>:<>
 <Payment r={r} run={run} opened={opened} onOpen={()=>setOpened(true)}/>
 {!practice&&<p className="small">새로 동의한 연결은 계좌를 처음 열어 본 시각을 기록해요. 운영진이 미열람 여부를 확인할 때 사용해요.</p>}
 {practice?<Note>연습용 정보만 확인한 뒤 ‘보냈어요’를 누르세요. 실제로 송금하지 마세요.</Note>
 :<Note><strong>은행 앱에서 받는 분과 송금 금액을 확인한 후 본인에게 배정된 금액만 한 번 송금해 주세요.</strong><br/>실제 송금을 완료한 후 ‘보냈어요’를 눌러 주세요. 이 버튼은 송금 사실만 알리며 자동으로 이체되지 않아요. 이미 송금했다면 다시 송금하지 마세요. 송금 정보를 다른 목적으로 사용하거나 보관하는 것은 금지됩니다.</Note>}</>}
 {unsent&&<Note>송금 사실을 알리지 못했어요. {sentAlready}</Note>}
 {press('send','보냈어요',practice?'가상 송금 알림을 표시할까요? 실제 이체는 하지 마세요.':'연결 '+showCode(r.id)+' · '+won(r.amount)+'\n은행 앱에서 이체를 완료했나요? 이 버튼은 송금 사실만 알립니다.',!opened)}</>}
 {(s==='sent'||s==='authorized')&&student&&<>
 {practice?<Note>연습 후원자　{r.sender}<br/>{s==='authorized'?'가상 송금 알림을 기다리고 있어요.':'가상 송금 알림을 받았어요. 예시 금액을 확인하고 수령을 표시해 주세요.'}</Note>
 :<Note>입금자 표시명　<strong>{r.sender}</strong><br/>{s==='authorized'?<>후원자가 아직 송금을 알리지 않았어요. 은행 앱에서 <strong>{won(r.amount)}</strong> 전액 입금을 직접 확인한 경우에만 수령을 확정해 주세요.</>
  :<>은행 앱에서 실제 입금 내역과 <strong>{won(r.amount)}</strong> 전액을 확인한 후 수령을 확정해 주세요. 입금이 확인되지 않았다면 확정하지 말고 아래 ‘송금·수령 문제 신고’를 이용해 주세요.</>}</Note>}
 {(!practice||s==='sent')&&press('receive','전액 받았어요',practice?won(r.amount)+'을 연습에서 수령한 것으로 표시할까요?':won(r.amount)+' 입금을 확인했나요? 수령을 확정하면 지원이 종료됩니다.',s==='authorized')}</>}
 {practice&&s==='sent'&&!student&&<p>학생 역할에서 가상 수령을 확인해 주세요.</p>}
 {s==='hold'&&<><Note>다시 송금하지 말고 거래 내역을 확인한 뒤 답변해 주세요.</Note><button className="btn soft" type="button" onClick={openDisputes}>신고 확인 및 답변</button></>}
 {s==='unconfirmed'&&!r.parts?.length&&<>
   <Note>이 금액은 수령액에 포함하지 않고 다시 배정하지 않아요. 추가 송금하지 마세요. 뒤늦게 입금이나 이체가 확인되면 운영진에게 신고 번호만 알려 주세요.</Note>
   <button className="btn soft" type="button" onClick={openDisputes}>신고 번호와 처리 내역 보기</button>
 </>}
 {(s==='pending'||s==='ready'&&!r.parts?.length)&&press('cancel','신청 취소','이 신청을 취소할까요?',true)}
 {!practice&&(s==='sent'||s==='authorized')&&<div className="rs-report"><p className="small">학생 동의 후에는 자동 해제되지 않아요. 응답이 없거나 송금·수령에 문제가 있으면 이체를 멈추고 신고해 주세요.</p><ReportForm r={r} run={run}/></div>}
 </article>
}
function Payment({r,run,opened,onOpen}:{r:RecordView,run:Run,opened:boolean,onOpen:()=>void}){
 const [pay,setPay]=useState<{bank:string,account:string,holder:string}>()
 useEffect(()=>{if(!pay)return;const timer=setTimeout(()=>setPay(undefined),60000);return()=>clearTimeout(timer)},[pay])
 if(!pay)return <ActButton action="reveal" record={r.id} className={'btn '+(opened?'soft':'main')} onClick={async()=>{const j=await run('reveal',{id:r.id,rev:r.rev},'');if(j?.account){setPay(j);onOpen()}}}>송금 정보 {opened?'다시 ':''}보기</ActButton>
 return <div className="pay-info" role="group" aria-label="송금 정보"><dl>
  <div><dt>은행명</dt><dd>{pay.bank}</dd></div>
  <div className="is-key"><dt>계좌번호</dt><dd>{pay.account}</dd></div>
  <div><dt>예금주</dt><dd>{pay.holder}</dd></div>
  <div className="pay-sum"><dt>송금할 금액</dt><dd>{won(r.amount)}</dd></div></dl>
  <div className="row"><span className="small">1분이 지나면 자동으로 가려져요.</span><button className="link" onClick={()=>setPay(undefined)}>계좌 숨기기</button></div></div>
}
type RecordFocus=Pick<RideNotice,'ref'|'role'|'amount'>&{kind:RideNotice['kind']|'submitted'}
function History({data:d,run,focus,stale,reload,reading}:Screen&{focus?:RecordFocus;stale:boolean;reload:()=>void;reading:boolean}){
 const signed=d.mail.verified,trip=d.taxi.current,settled=d.taxi.settlement
 const hasData=!!(d.inbox.length||d.mine.length||d.giving.length||d.disputes?.length||trip||settled)
 const initial=(alumniAccount(d)&&!d.mine.length)||d.giving.some(r=>active.includes(r.state))?'sponsor':trip?'taxi':d.mine.length?'apply':settled?'taxi':d.giving.length?'sponsor':'apply'
 const [tab,choose]=useState(initial)
 const target=focus?.role==='student'&&(!focus.ref.startsWith('P')||['expired','released','resolved'].includes(focus.kind))?'apply':'sponsor'
 useEffect(()=>{
  if(!focus)return
  choose(target)
  const timer=setTimeout(()=>{
   if(['reported','reviewing','answered','resolved','released','unconfirmed','reopened'].includes(focus.kind)&&focusDispute(focus.ref))return
   const card=document.getElementById('record-'+focus.ref)
   const section=focus.kind==='submitted'&&focus.role==='student'?document.getElementById('my-applications'):null
   card?.focus({preventScroll:true});(section||card)?.scrollIntoView({block:'start'})
  },80)
  return()=>clearTimeout(timer)
 },[focus,target])
 const show=(id:string)=>setTimeout(()=>{
  const el=document.getElementById(id)
  el?.focus({preventScroll:true});el?.scrollIntoView({block:'start'})
 },80)
 const openTodo=(item:Todo)=>{
  if(item.where==='report'){focusDispute(item.ref);return}
  choose(item.where);show(item.where==='taxi'?'my-taxi':'record-'+item.ref)
 }
 const todo=todos(d)
 const oldNotice=stale&&<div className="rs-stale" role="status"><p>최신 상태를 확인하지 못했어요. 아래 내용은 이전에 불러온 내역일 수 있어요. 송금이나 수령 확인 전에 다시 불러와 주세요.</p><BusyButton busy={reading} text="불러오는 중…" className="btn white" type="button" onClick={reload}>다시 불러오기</BusyButton></div>
 const claims=d.mine.filter(r=>!['cancelled','rejected'].includes(r.state))
 const received=claims.reduce((n,r)=>n+(r.received||0),0)
 const total=claims.reduce((n,r)=>n+r.amount,0)
 const incoming=d.mine.flatMap(r=>r.parts?.length?r.parts:active.includes(r.state)||r.state==='done'||r.state==='unconfirmed'?[r]:[])
 const verified=d.enrollment.state==='approved'||d.enrollment.state==='alumni'
 const label=({approved:'재학 인증 완료',alumni:'삼육대 동문 인증 완료',pending:(d.enrollment.kind==='alumni'?'졸업':'재학')+' 증빙 검토 중',rejected:'증빙 보완 필요',none:d.mail.school?'수윙스 재학 인증 필요':'동문 인증 필요'})[d.enrollment.state]
 const list=(rows:RecordView[],student:boolean)=>rows.map(r=><Card key={r.id} r={r} run={run} student={student} approved={signed&&!!d.mail.school&&d.enrollment.state==='approved'}/>)
 const missing=focus&&![...d.mine,...d.giving,...incoming].some(r=>r.id===focus.ref)
 const endedNotice=missing&&d.inbox.find(n=>n.ref===focus.ref&&['expired','released','resolved'].includes(n.kind))
 const awaitingRecord=missing&&focus.kind==='submitted'&&!endedNotice
 const access=eligibility(d),extra=additionalClaim(d,access)
 const ended=awaitingRecord?<Note>새 내역을 불러오지 못했어요. 다시 신청하기 전에 새로고침해 주세요.</Note>:missing&&<Note>{showCode(focus.ref)} · {won(endedNotice?endedNotice.amount:focus.amount)} 연결은 종료됐어요. {focus.role==='donor'?'이 건으로는 송금하지 마세요.':'교통비 신청에서 현재 잔액을 확인해 주세요.'}</Note>
 const {pending,blocked,reason}=donationStatus(d)
 const pastGiftsOnly=!d.giving.length&&d.inbox.some(n=>n.role==='donor')
 const giving=<section className="stack" id="my-giving" tabIndex={-1}>
  <div className="row"><h2>{signed?'내가 보낸 후원':'내 후원'}</h2>
   {pending>0&&<span className="tag" role="status">수령 확인 대기 {pending}건 · 최대 {pendingReceiptLimit}건</span>}
  </div>
  {!awaitingRecord&&!reason&&<a className="btn main" href="#give"><Heart aria-hidden="true"/>{pending?'다른 학생 후원하기':'다시 후원하기'}</a>}
  {reason&&(pending>0||blocked==='hold')&&<Note>{reason}</Note>}
  {list(d.giving,false)}
  <a className="rs-help" href={d.giving.some(r=>r.state==='sent')?'#guide/stuck':'#guide/transfer'}>{d.giving.some(r=>r.state==='sent')?'송금 후 상태가 바뀌지 않을 때':'송금 방법과 주의사항 보기'}<ChevronRight size={16} aria-hidden="true"/></a>
 </section>
 if(!signed)return <div className="stack">
  {oldNotice}
  {todo.length>1&&<TodoList items={todo} open={openTodo}/>}
  <MyDisputes data={d} run={run}/>
  {!hasData&&!awaitingRecord?<ReceiptRestore hasData={false} first/>:<>
   <div className="row"><h2>비회원 참여 내역</h2>{d.giving.length>0&&<button className="link" type="button" onClick={()=>show('guest-key')}>조회키 보관하기</button>}</div>
   {ended}
   {!ended&&pastGiftsOnly&&<p className="box">진행 중인 후원이 없어요. 종료된 연결은 상단 알림함에서 확인할 수 있어요.</p>}
   {!awaitingRecord&&!reason&&pastGiftsOnly&&<a className="btn soft" href="#give">다시 후원하기</a>}
   <MyTaxi data={d} run={run}/>
   {d.mine.length>0&&<section className="stack"><h2>내 교통비 신청</h2>{list(d.mine,true)}</section>}
   {d.giving.length>0&&giving}
   <ReceiptKey/><ReceiptRestore hasData/>
  </>}
  {d.mail.apiKey&&<section className="box stack join-account">
   <h2><UserRound size={20}/> 회원 계정</h2>
   <p>{d.mail.legacyKey?'이전에 학교 이메일로 인증한 내역은 같은 계정으로 로그인해 주세요.':'로그인하면 다른 기기에서도 교통비 신청, 택시 동행, 후원 내역을 볼 수 있어요.'}</p>
   <div className="account-actions"><a className="btn main" href="#login">로그인</a><a className="btn soft" href="#verify">회원가입</a></div>
  </section>}
  {!hasData&&!awaitingRecord&&d.config.stage!=='closed'&&<section className="box guest-find"><p><b>아직 후원하지 않으셨나요?</b>후원은 회원가입 없이 참여할 수 있어요.</p><a href="#give" className="btn soft">{d.config.funding?'교통비 후원하기':'후원 방법 보기'}</a></section>}
 </div>
 return <div className="stack account-page">
  <section className="account-summary">
   <div className="row"><div><span className="account-label"><ShieldCheck size={17}/>{d.mail.school?'학교 이메일':'이메일'} 인증 완료</span><h2>{currentLogin()?.masked||'회원 계정'}</h2>{d.enrollment.state==='alumni'&&<AlumniBadge>삼육대 동문</AlumniBadge>}</div>
   <ActButton action="studentLogout" className="account-exit" type="button" onClick={()=>run('studentLogout')}>로그아웃</ActButton></div>
   {!alumniAccount(d)&&<div className="account-totals"><div><span>신청 금액 합계</span><b>{won(total)}</b></div><div><span>수령 확인 금액</span><b>{won(received)}</b></div></div>}
   <a href="#verify" className={d.enrollment.state==='rejected'||d.enrollment.state==='none'?'is-needed':undefined}>{label}{!verified&&d.enrollment.state!=='pending'?' · 증빙 제출하기':''}<ChevronRight size={16}/></a>
  </section>
  {oldNotice}
  <TodoList items={todo} open={openTodo}/>
  <MyDisputes data={d} run={run}/>
  <div className="account-tabs" role="group" aria-label="내역 선택">
   {([['apply','교통비 신청',d.mine.length],['taxi','택시 동행',trip||settled?1:0],['sponsor','후원 내역',incoming.length+d.giving.length]] as const).map(([id,title,n])=>
    <button key={id} type="button" aria-pressed={tab===id} onClick={()=>choose(id)}>{title}{n>0&&<span aria-hidden="true">{n}</span>}</button>)}
  </div>
  {tab===target&&ended}
  {tab==='apply'&&<section className="stack" id="my-applications">
   <div className="row"><h2>내 교통비 신청</h2>
    {!awaitingRecord&&d.mine.length>0&&access.approved&&<span className="small">{access.complete&&access.left?'양쪽 모두 신청 완료':'남은 한도 '+won(access.left)}</span>}
   </div>
   {!awaitingRecord&&extra&&<a className="btn main" href={extra[0]}><Ticket aria-hidden="true"/>{extra[1]}</a>}
   {d.mine.length?list(d.mine,true):!awaitingRecord&&<Result link={alumniAccount(d)?'home':'apply'} label={alumniAccount(d)?'행사 안내 보기':d.config.accepting?'교통비 신청하기':'신청 기준 보기'} title="아직 신청한 교통비가 없어요">{alumniAccount(d)?'동문 계정으로는 후원에 참여할 수 있어요.':d.config.accepting?'신청하면 이곳에서 검토와 후원 진행 상황을 확인할 수 있어요.':'지금은 교통비 신청을 받지 않아요. 신청 기준을 미리 확인해 주세요.'}</Result>}
  </section>}
  {tab==='taxi'&&(trip||settled?<MyTaxi data={d} run={run}/>:<Result link={alumniAccount(d)?'home':'taxi'} label={alumniAccount(d)?'행사 안내 보기':openTrips(d)?'택시 동행 찾기':'택시 동행 안내 보기'} title="지금 참여 중인 택시 동행이 없어요">동행을 신청하면 이곳에서 집결 장소와 일행을 확인할 수 있어요.</Result>)}
  {tab==='sponsor'&&<>
   <section className="stack"><h2>내게 연결된 후원</h2>{incoming.length?list(incoming,true):<p className="box">아직 연결된 후원이 없어요. 승인된 신청에 후원자가 연결되면 여기에서 확인할 수 있어요.</p>}</section>
   {d.giving.length?giving:!awaitingRecord&&<section className="stack"><h2>내가 보낸 후원</h2>
    <Result link="give" label={d.config.funding?'교통비 후원하기':'후원 방법 보기'} title={pastGiftsOnly?'진행 중인 후원이 없어요':'아직 후원한 내역이 없어요'}>{pastGiftsOnly?'종료된 연결은 상단 알림함에서 확인할 수 있어요.':'비회원으로 후원했다면 로그아웃한 뒤 비회원 내역에서 확인해 주세요.'}</Result>
   </section>}
  </>}
  <p className="small">로그인은 이 탭에서 최대 12시간 유지돼요. 공용 기기에서는 사용 후 로그아웃해 주세요. 비회원으로 참여한 내역은 로그아웃한 뒤 해당 브라우저나 개인 조회키로 확인할 수 있어요. <a className="link" href="#guide/privacy">개인정보 보관 기준 보기</a></p>
 </div>
}
/** Shown only after a read has failed. An unfinished action keeps its own warning. */
function LoadFailed({error,trouble,reading,reload}:{error:string;trouble?:ReadProblem;reading:boolean;reload:()=>void}){
 const own=!isReadProblem(error)
 return <section className="box blank load-failed"><CircleAlert size={32} aria-hidden="true"/>
  <div role="alert"><h2>{own?'현재 내역을 다시 확인해 주세요.':trouble?.title}</h2><p>{own?error:trouble?.help}</p></div>
  <BusyButton busy={reading} text="불러오는 중…" type="button" className="btn main" onClick={reload}>다시 불러오기</BusyButton>
  <p className="small">문제가 계속되면 운영진에게 문의해 주세요.</p><Support contact="" unread mode="link"/>
 </section>
}
export default function Ride({consolePage=false,logout,practiceAvailable}:{consolePage?:boolean,logout?:string,practiceAvailable?:boolean}){
 const ownerConsole=consolePage&&logout==='/owner'
 const [d,set]=useState(empty), [route,view]=useState('home'),[menu,toggle]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,fail]=useState(''),[notice,notify]=useState('');
 const page=route===personalRoute?'apply':route.startsWith('guide/')?'guide':route
 const [stale,setStale]=useState(false)
 const [doing,setDoing]=useState<Doing>(null),[reading,setReading]=useState(false)
 const [trouble,setTrouble]=useState<ReadProblem>(),[ended,setEnded]=useState('')
 const readFailed=useRef(false),again=useRef<()=>void>(()=>{}),content=useRef<HTMLElement>(null)
 const [focus,setFocus]=useState<RecordFocus>()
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
  forgetLogin();setFocus(undefined);saveDraft(undefined);returnToForm.current=''
  // The screen for the next reader is unknown until it is read again, so show neither empty records nor a closed login.
  set(empty);setStale(false);setLoading(true);toggle(false);fail('');setEnded(expired?message:'');notify(expired?'':message)
  const target=expired?'login':'me',here=location.hash==='#'+target
  view(target)
  if(reloadHere)navigateAfterRead(target)
  else jump(target)
  // Without a change of address nothing else would read the public information.
  if(here&&!reloadHere)setTimeout(()=>again.current(),0)
 },[invalidate,navigateAfterRead])
 const sync=useCallback((publicSummary=false)=>reads.request(async (signal):Promise<'updated'|'expired'|'failed'|'cancelled'>=>{
  const i=++counter.current
  const login=consolePage?null:currentLogin()
  let status=0
  try{
   const headers:Record<string,string>=consolePage?{'x-ride-console':'1'}:login?loginHeaders(login):receiptHeaders(readKey())
   if(login)headers['x-ride-enrollment']=enrollmentFormat
   if(publicSummary&&!consolePage)headers['x-ride-summary']='public'
   const res=await fetch('/api',{cache:'no-store',headers,signal})
   if(i!==counter.current)return 'cancelled'
   if(ownerConsole&&res.status===401)return leaveConsole(true)
   if(login&&res.status===401){resetAccount(sessionEnded,true);return 'expired'}
   if(!res.ok)status=res.status
   if(!res.ok)throw Error()
   const j=await res.json().catch(e=>{if(!signal.aborted)status=res.status;throw e}) as Dashboard
   if(i!==counter.current)return 'cancelled'
   if(ownerConsole&&!j.admin)return leaveConsole(true)
   if(login&&!j.mail.verified){resetAccount('계정을 다시 확인해 주세요.',true);return 'expired'}
   setOffset(j.serverNow-Date.now());set(j);setLoading(false);setStale(false)
   readFailed.current=false;setTrouble(undefined)
   fail(old=>isReadProblem(old)?'':old)
   return 'updated'
  }catch{
   if(i!==counter.current)return 'cancelled'
   const problem=readProblem(status,navigator.onLine!==false)
   readFailed.current=true;setStale(true);setTrouble(problem)
   // A warning about a transfer matters more than the failed refresh after it.
   fail(old=>old&&!isReadProblem(old)?old:problemText(problem))
   return 'failed'
  }
 },publicSummary),[consolePage,reads,resetAccount,ownerConsole,leaveConsole])
 useEffect(()=>{
  const go=(event?:HashChangeEvent)=>{
   if(!consolePage&&location.hash==='#admin'){location.replace('/admin');return}
   const screen=location.hash.slice(1)||'home'
   if(screen!=='me')setFocus(undefined)
   if(screen!=='login'&&screen!=='verify')setEnded('')
   if(screen!=='login'&&screen!=='verify')returnToForm.current=''
   else if(event){
    const from=new URL(event.oldURL).hash.slice(1)
    if(from==='apply'||from===personalRoute)returnToForm.current=from
   }
   const fresh=!!event&&refreshedRoute.current===screen
   refreshedRoute.current=''
   view(consolePage?'admin':screen);toggle(false);window.scrollTo(0,0)
   // The link that was pressed may be gone. Continue from the new screen instead of the top of the document.
   if(event)setTimeout(()=>{if(document.activeElement===document.body)content.current?.focus({preventScroll:true})},0)
   if(!fresh&&!lock.current){fail('');void sync(!consolePage&&isPublicSummaryPage(screen))}
  }
  const restored=(e:PageTransitionEvent)=>{if(e.persisted&&(!consolePage||ownerConsole))location.reload()}
  const changed=(event:StorageEvent)=>{if(!consolePage&&!currentLogin()&&(!event.key||event.key==='samyook.receipt.v1'))location.reload()}
  const read=()=>{if(!lock.current)void sync(!consolePage&&isPublicSummaryPage(location.hash.slice(1)||'home'))}
  again.current=read
  // Only a read is repeated when the connection returns, and only after one failed. Actions are never sent again.
  const online=()=>{if(!consolePage&&readFailed.current&&!document.hidden)read()}
  window.addEventListener('online',online)
  go();window.addEventListener('hashchange',go);window.addEventListener('storage',changed);window.addEventListener('pageshow',restored)
  return ()=>{invalidate();window.removeEventListener('online',online);window.removeEventListener('hashchange',go);window.removeEventListener('storage',changed);window.removeEventListener('pageshow',restored)}
 },[sync,consolePage,invalidate,ownerConsole])
 // The first screen drawn is always home. Uncover it only when home is the screen that was asked for.
 useEffect(()=>{if(page!=='home'||!location.hash||location.hash==='#home')delete document.documentElement.dataset.deep},[page])
 const participating=hasLiveActivity(d)
 useEffect(()=>{
  let timer:number|undefined
  const tick=()=>{if(!lock.current)void sync(!consolePage&&isPublicSummaryPage(page))}
  const schedule=()=>{
   window.clearInterval(timer)
   const delay=refreshDelay({page,operator:consolePage,active:participating,notifications,hidden:document.hidden,loading})
   if(delay)timer=window.setInterval(tick,delay)
  }
  const resume=()=>{schedule();if(!document.hidden&&!lock.current)void sync()}
  schedule()
  document.addEventListener('visibilitychange',resume)
  return ()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',resume)}
 },[sync,page,consolePage,participating,notifications,loading])
 useEffect(()=>{
  if(consolePage||!d.serverNow)return
  const rows=[...d.mine,...d.giving,...d.mine.flatMap(r=>r.parts||[])]
  const next=rows.reduce((t,r)=>{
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
  const timer=setTimeout(()=>{resetAccount(sessionEnded,true,true);sync()},Math.max(0,(login?.expiresAt||0)-Date.now()))
  return()=>clearTimeout(timer)
 },[d.mail.verified,consolePage,resetAccount,sync])
 useEffect(()=>{if(notice){const timer=setTimeout(()=>notify(''),5000);return()=>clearTimeout(timer)}},[notice])
 const reload=async()=>{
  if(lock.current||reading)return
  setReading(true)
  try{await sync()}finally{setReading(false)}
 }
 const run:Run=async(action,values={},message='저장했어요.',go,failed)=>{
 if(lock.current)return;lock.current=true;invalidate();setBusy(true);setDoing({action,id:typeof values.id==='string'?values.id:undefined})
 const pressed=document.activeElement
 fail('');notify('')
 try{
  const login=consolePage?null:currentLogin()
  if(action==='studentLogout'){
   resetAccount('로그아웃했어요.',false,true)
   await sync()
   if(login)try{const res=await revokeLogin(login);if(!res.ok)throw Error()}catch{
     fail('이 탭에서 로그아웃했어요. 다만 서버에서 로그인이 종료됐는지는 확인하지 못했어요.')
   }
   return
  }
  let headers:Record<string,string>=consolePage?{'x-ride-console':'1'}:{}
  if(!consolePage&&action!=='mailConfirm'){
   if(d.mail.verified&&!login){resetAccount('다시 로그인해 주세요.',true,true);await sync();return}
   try{headers=login?loginHeaders(login):receiptHeaders(readKey(action==='match',d.mail.legacyKey))}
   catch(e){fail((e as Error).message);return}
  }
  const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json','X-Ride':'1',...headers},body:JSON.stringify({...values,action})})
  const j=await res.json() as {error?:string;state?:string;id?:string;session?:string;expiresAt?:number;masked?:string;cleanupPending?:boolean}
  if(!res.ok){fail((j.error||'처리 중 문제가 발생했어요. 현재 내역을 확인해 주세요.')+(action==='send'?' '+sentAlready:''));failed?.(res.status,j.error||'');await sync();return}
  if(['send','receive','report','releaseUnopened'].includes(action)&&typeof values.id==='string'&&typeof values.rev==='number'){
   stopPayment(values.id,values.rev)
  }
  if(action==='mailConfirm'){
   if(!j.session||!j.expiresAt||!j.masked)throw Error()
   const issued={session:j.session,expiresAt:j.expiresAt,masked:j.masked}
   try{rememberLogin(issued)}catch(e){await revokeLogin(issued).catch(()=>{});fail((e as Error).message);return}
   invalidate();setFocus(undefined);saveDraft(undefined);setEnded('');set(empty);setLoading(true)
   if(returnToForm.current&&go==='me'&&values.kind!=='alumni')go=returnToForm.current
   returnToForm.current=''
  }
  if(action==='apply')saveDraft(undefined)
  if(j.id&&(action==='apply'||action==='match')){
   setFocus({ref:j.id,role:action==='apply'?'student':'donor',kind:'submitted',amount:0})
  }
  const status=await sync()
  if(status==='expired'||status==='cancelled')return j
  if(action==='send'){
   if(status==='failed'){
    setLoading(true)
    fail('송금 사실을 알렸지만 최신 내역을 불러오지 못했어요. 다시 송금하지 말고 내역을 다시 불러와 주세요.')
    return j
   }
   message='학생에게 송금 사실을 알렸어요. 이 건에는 다시 송금하지 마세요.'
   requestAnimationFrame(()=>{
    const giving=document.getElementById('my-giving')
    giving?.focus({preventScroll:true});giving?.scrollIntoView({block:'start'})
   })
  }
  if(j.cleanupPending){
   const retry=['retryProofCleanup','cleanup','enrollClean'].includes(action)
   message=(retry?'':message+' ')+'아직 삭제되지 않은 사진이 있어 매시간 다시 시도합니다.'
  }
  notify(action==='enroll'&&j.state==='approved'?'재학 인증을 마쳤어요.':action==='enroll'&&values.kind!=='alumni'&&j.state==='pending'?'글자를 읽기 어려워 운영진에게 검토를 요청했어요.':message)
  if(go){
   if(status==='updated')navigateAfterRead(go)
   else jump(go)
  }
  return j
 }catch{
  // Nothing is known until the records are read again, so a returning connection may read them.
  readFailed.current=true
  failed?.(0,'')
  if(action==='send'){
   setLoading(true)
   fail('송금 알림이 저장됐는지 확인하지 못했어요. '+sentAlready)
  }else{setStale(true);fail(unknownResult)}
 }
 finally{
  lock.current=false;setBusy(false);setDoing(null)
  // Disabling the form drops the keyboard focus. Give it back unless something else has taken it.
  setTimeout(()=>{if(pressed instanceof HTMLButtonElement&&pressed.isConnected&&document.activeElement===document.body)pressed.focus({preventScroll:true})},0)
 }
 }
 const props={data:d,run},title=page==='funding'?'금액대별 현황':page==='verify'&&d.mail.verified?'재학·동문 인증':page==='me'&&!d.mail.verified?'비회원 내역':nav.find(([id])=>page===id)?.[1]||'홈'
 const inProgress=!!d.taxi.current||[...d.mine,...d.giving].some(r=>active.includes(r.state)||r.parts?.some(p=>active.includes(p.state)))
 const guest=hasGuestRecords(d)
 const missing=!consolePage&&missingPage(page)
 // The guide and the not-found screen need nothing from the server, so they are never held back.
 const waiting=loading&&!missing&&page!=='guide',loadFailed=waiting&&!!error&&!consolePage
 // Only read after the address is known, which never happens on the server.
 const signedTab=waiting&&page!=='home'&&!!currentLogin()
 const heading=waiting&&page==='me'&&signedTab?'마이페이지':title
 const quiet=!consolePage&&!!progressOf(doing)
 const studentsOnly=alumniAccount(d)&&(page==='apply'||page==='taxi'&&!d.taxi.current&&!d.taxi.settlement)
 const menuCall=!consolePage&&page!=='taxi'&&page!=='login'&&page!=='verify'
 const navLinks=nav.slice(1).filter(([k])=>k!=='me'&&k!=='verify'&&k!=='login'&&(k!=='admin'||consolePage&&d.admin)).map(([k,label])=><a key={k} href={k==='admin'?'/admin':'/#'+k} onClick={()=>toggle(false)} aria-current={page===k?'page':undefined}>{label}</a>)
 return <DoingNow.Provider value={doing}>
 {!consolePage&&<a className="skip-link" href="#main" onClick={e=>{e.preventDefault();content.current?.focus({preventScroll:true});content.current?.scrollIntoView({block:'start'})}}>본문 바로가기</a>}
 <header className={consolePage?undefined:"public-header"}><div className="wrap bar"><a className="brand" href="/#home" onClick={()=>toggle(false)}><img src="/syu.png" alt="삼육대학교" width="40" height="40"/>삼육동행</a><span className="badge">비공식 · 자율 운영</span>
 <nav aria-label="주요 메뉴">{navLinks}</nav>
 {!consolePage&&loading&&<span className="signin-link signin-wait" aria-hidden="true">로그인</span>}
 {!consolePage&&!loading&&!d.mail.verified&&<a className="signin-link" href="/#login" onClick={()=>toggle(false)}>로그인</a>}
 {!consolePage&&(d.mail.verified||!!(d.mine.length||d.giving.length||d.inbox.length))&&<Inbox {...props} onNotifications={setNotifications} onOpenRecord={n=>{setFocus({...n});toggle(false);jump('me')}}/>}
 {ownerConsole?<button className="personal" type="button" disabled={busy} onClick={signOutOwner} aria-label="운영자 로그아웃"><LogOut aria-hidden="true"/>로그아웃</button>:!consolePage&&(d.mail.verified||guest)&&<a className="personal" href="/#me" onClick={()=>toggle(false)}><UserRound/>{guest?'비회원 내역':'마이페이지'}{inProgress&&<i/>}</a>}
 <button ref={menuButton} className={menuCall?'hamburger all-menu':'hamburger'} type="button" aria-label="전체 메뉴" aria-expanded={menu} onClick={()=>toggle(!menu)}>{menu?<X/>:<Menu/>}</button>
 {menu&&<nav ref={menuPanel} className="shown" aria-label="전체 메뉴">{navLinks}{menuCall&&<EmergencyCall/>}</nav>}
 </div></header>
 {!consolePage&&<MobileNav page={page==='funding'?'give':page} active={inProgress} signed={d.mail.verified} guest={guest} loading={loading} onSelect={()=>toggle(false)}/>}
 <main className="wrap" ref={content} tabIndex={-1}>
 {!consolePage&&<p className="sr-only" role="status">{waiting&&!loadFailed?'행사 정보를 불러오고 있어요.':''}</p>}
 {!consolePage&&!loading&&<NoticeBar notices={noticesFor(d.config,missing?'':title==='홈'?'home':page)}/>}
 {(error||notice)&&!loadFailed&&<div role={error?'alert':'status'} className={'toast '+(!error?'is-ok':error===unknownResult||isReadProblem(error)?'is-warn':'alert')}>{error?<CircleAlert aria-hidden="true"/>:<CircleCheck aria-hidden="true"/>}<span>{error||notice}</span><button type="button" onClick={()=>{fail('');notify('')}} aria-label="닫기"><X/></button></div>}
 {missing?<div className="inner"><NotFound/></div>:loadFailed?<LoadFailed error={error} trouble={trouble} reading={reading} reload={reload}/>:waiting&&!consolePage?(page==='home'||title==='홈'?<HomeSkeleton><HowTo/></HomeSkeleton>:<div className="inner"><div className="row heading is-wait"><h1>{heading}</h1></div><PageSkeleton page={page} signed={signedTab}/></div>):waiting?<div className="blank"><p>행사 정보를 불러오고 있어요.</p><button className="link" disabled={busy} onClick={()=>{if(!lock.current)sync()}}>다시 불러오기</button></div>:title==='홈'?<Home data={d} offset={offset}/>:<div className={'inner '+(page==='admin'?'wide':'')}>
 <div className="row heading"><h1>{title}</h1><button className="refresh" type="button" disabled={busy} aria-busy={reading||undefined} onClick={()=>{if(!lock.current&&!reading){fail('');void reload()}}}><RefreshCw aria-hidden="true"/><span>{reading?'불러오는 중…':'새로고침'}</span></button></div>
 {ended&&(page==='login'||page==='verify')&&<p className="ended-note" role="alert"><CircleAlert size={20} aria-hidden="true"/>{ended}</p>}
 <fieldset disabled={busy}>{page==='verify'||page==='login'?<Verify {...props} login={page==='login'}/>:page==='guide'?<Guide key={route} c={d.config} waiting={loading} topic={route.slice(6)}/>:page==='admin'?(d.admin&&consolePage?<Administration {...props} practiceAvailable={practiceAvailable}/>:<Result>운영자 계정으로만 접근할 수 있습니다.</Result>):studentsOnly?<Result link="give" label="후원하기" title="현재 이 기능을 이용할 수 없어요">교통비 신청과 택시 동행은 재학생만 이용할 수 있어요. 동문 계정으로는 후원에 참여할 수 있어요.</Result>:page==='apply'?<Application {...props} draft={draft} save={saveDraft} preferPersonal={route===personalRoute}/>:page==='give'?
 <div className="stack"><DonateForm key={d.matchVersion} {...props}/>{!donationStatus(d).blocked&&<GivingLink signed={d.mail.verified} known={d.giving.length>0}/>}<DonateGuide/><FundingBoard data={d}/></div>:
 page==='funding'?<div className="stack"><FundingBoard data={d}/><a className={'btn '+(d.config.funding?'main':'soft')} href="#give">{d.config.funding?'교통비 후원하기':'후원 방법 보기'}</a></div>:
 page==='taxi'?<Taxi {...props}/>:<ServerOffset.Provider value={offset}><History {...props} focus={focus} stale={stale} reload={()=>void reload()} reading={reading}/></ServerOffset.Provider>}</fieldset>
 {page==='me'&&<div style={{marginTop:16}}><Support contact={d.config.contact}/></div>}
 {busy&&<div className={'working'+(quiet?' is-quiet':'')} role="status">{quiet?progressOf(doing):'처리하고 있어요…'}</div>}</div>}
 </main>
 <footer><div className="wrap row"><div><b>삼육동행</b><p>학생·동문·시민이 자율 운영하는 비공식 서비스입니다.</p><p className="credit"><a href="https://www.syu.ac.kr/about-sahmyook/symbols-ui/logo-ui/" target="_blank" rel="noreferrer">마크</a> · <a href="https://www.syu.ac.kr/about-sahmyook/symbols-ui/character/" target="_blank" rel="noreferrer">수야·수호</a> © 삼육대학교</p></div><div className="links"><Support contact={d.config.contact} unread={loading} mode="link"/><a href="/#guide">이용 및 개인정보 안내</a>{consolePage&&d.admin&&<a href="/admin">운영 관리</a>}{ownerConsole?<button type="button" onClick={signOutOwner} disabled={busy}>운영자 로그아웃</button>:consolePage&&logout&&<a href={logout} target="_top">운영자 로그아웃</a>}</div></div></footer>
 </DoingNow.Provider>
}

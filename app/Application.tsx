'use client'

import {useMemo,useRef,useState,type FormEvent,type ReactNode,type RefObject} from 'react'
import {ArrowRight,Check,ChevronRight,ShieldCheck,Ticket} from 'lucide-react'
import {Agree,Result,formatDate,type Run} from './Ride'
import {MailLink} from './Mail'
import {Scan,TaxiResult,useReceiptScan} from './Scan'
import {ClaimConsent,FareInput,railWarning,ReceiptReferences,sendClaim} from './ClaimFields'
import {useClaimMail} from './MatchMail'
import {GuidedApplication} from './GuidedApplication'
import {KtxCheckin} from './KtxCheckin'
import {ReceiptPhotos} from './ReceiptPhotos'
import {ApplicationLeave,type ApplicationGuard} from './ApplicationLeave'
import type {ReceiptPic} from './receipt-files'
import {ktxEvent} from './ktx'
import {ktxPhotoMode} from './ktx-checkin'
import {availableFares,eligibility,fareBasis,fareHistory,formatFare,parseFare,type FareDraft,type Fares} from './application-flow'
import {showCode,won,type Dashboard,type TaxiSettlement} from './data'
import './application.css'

type Props={refresh?:ReactNode;legacyIntro?:ReactNode;data:Dashboard;run:Run;draft?:FareDraft;save:(draft:FareDraft)=>void;practiceReceipt?:()=>Promise<File>;preferPersonal?:boolean;guard?:RefObject<ApplicationGuard|null>}
export type OpenProps=Props&{access:ReturnType<typeof eligibility>;claimMail:ReturnType<typeof useClaimMail>}
const emptyFares={inbound:'',outbound:''}

function BeforeOpen({data:d}:{data:Dashboard}){
 const c=d.config
 return <div className="stack apply-before">
  <section className="box stack">
   <div className="row"><h2>{c.name}</h2><span className="tag off">접수 닫힘</span></div>
   <p>{c.date?formatDate(c.date):'일정은 추후 공지해요.'}{c.place&&' · '+c.place}{c.cap>0&&' · 1인 최대 '+won(c.cap)}</p>
   <div className="fare-prep"><Ticket aria-hidden="true"/><div>
    <strong>지금은 새 신청을 받지 않아요</strong>
    <p>접수 기간에 오는 길과 귀갓길을 한 번에 또는 따로 신청할 수 있어요. 개인정보를 가린 영수증을 준비하세요. 개인·조별 택시비는 카카오 T ‘택시 이용 상세’ 캡처만 받아요.</p>
    {c.date===ktxEvent&&<p>{c.ktxMode===ktxPhotoMode?'개인·조별 택시비만 신청하면 현장 인증이 필요 없어요. 다른 교통수단은 총회에서 한 번 인증해 주세요.':'현재 총회 현장 인증과 택시 외 교통비 신청은 중지되어 있어요.'}</p>}
   </div></div>
   <a className="btn soft" href="#guide">신청 기준 보기<ChevronRight/></a>
  </section>
  <MailLink data={d}/>
 </div>
}
export function Application(p:Props){
 const {data:d}=p
 const access=eligibility(d)
 const {complete,approved,left,canInbound,canOutbound}=access
 if(access.hasParking)return <Result link="me" label="내 신청 확인">교내 주차비를 신청했어요. 개인 교통비나 조별 택시비를 함께 신청할 수 없어요.</Result>
 if(complete)return <Result link="me" label="내 신청 확인">{left?'오는 길과 귀갓길 모두 신청을 마쳤어요.':'개인 교통비와 조별 택시비를 합한 지원 한도를 모두 사용했어요.'}</Result>
 if((!d.config.accepting&&!access.lateParkingUntil)||!left)return <BeforeOpen data={d}/>
 if(!approved)return <div className="stack">
  <section className="box stack">
   <h2>먼저 재학 인증을 마쳐 주세요</h2>
   <p>교통비는 학교 이메일 인증 후 수윙스에서 재학 상태를 확인한 학생만 신청할 수 있어요.</p>
  </section>
  <MailLink data={d}/>
  {!d.mail.verified&&d.mail.open&&d.mail.apiKey&&<a className="btn soft" href="#login">이미 가입했어요 · 로그인</a>}
 </div>
 // A change of eligible directions invalidates the old proof and consent.
 return <OpenApplication key={access.lateParkingUntil??Number(canInbound)+'-'+Number(canOutbound)} {...p} access={access}/>
}
function OpenApplication(p:Omit<OpenProps,'claimMail'>){
 const {data:d,access:{canSelf,canGroup,pendingBills}}=p
 const claimMail=useClaimMail(!p.practiceReceipt&&!!d.mail.matchMail)
 const [choice,choose]=useState<'taxi'|'personal'>(canGroup&&!p.preferPersonal?'taxi':'personal')
 const group=canGroup&&(!canSelf||choice==='taxi')
 const [selected,selectBill]=useState(()=>pendingBills.length===1?pendingBills[0].id:'')
 const bill=group?(pendingBills.length===1?pendingBills[0]:pendingBills.find(item=>item.id===selected)):undefined
 const [ordinary,setOrdinary]=useState(false)
 const guided=!group&&!p.practiceReceipt&&!ordinary
 const [locked,lock]=useState(false)
 const [hasPhoto,mark]=useState(false)
 function change(next:'taxi'|'personal'){
  if((next==='taxi')===group||locked)return
  if(hasPhoto&&!window.confirm('신청 유형을 바꾸면 사진은 다시 첨부해야 해요. 입력한 금액은 이 화면으로 돌아올 때까지 유지돼요. 바꿀까요?'))return
  mark(false);choose(next)
 }
 function back(){
  if(locked||hasPhoto&&!window.confirm('교통수단을 다시 선택하면 영수증을 다시 첨부해야 해요. 돌아갈까요?'))return
  mark(false);setOrdinary(false);window.scrollTo(0,0)
 }
 function changeBill(id:string){
  if(locked||bill?.id===id)return
  if(hasPhoto&&!window.confirm('동행을 바꾸면 영수증을 다시 첨부해야 해요. 각 방향에 입력한 금액은 유지돼요. 바꿀까요?'))return
  mark(false);selectBill(id)
 }
 return <div className="stack">
  {!guided&&p.legacyIntro}
  {canGroup&&canSelf&&<div className="tabs dual" role="group" aria-label="신청 유형">
   <button type="button" disabled={locked} aria-pressed={!group} onClick={()=>change('personal')}>개인 교통비</button>
   <button type="button" disabled={locked} aria-pressed={group} onClick={()=>change('taxi')}>조별 택시비</button>
  </div>}
  {guided?<GuidedApplication key={d.config.date} {...p} claimMail={claimMail} mark={mark} lock={lock} onOrdinary={()=>{setOrdinary(true);window.scrollTo(0,0)}}/>:<>
   {!group&&ordinary&&<button type="button" className="link" disabled={locked} onClick={back}>교통수단 다시 선택</button>}
   {group&&pendingBills.length>1&&<section className="box stack">
    <h2>어느 동행의 택시비인가요?</h2>
    <p>방향별로 한 번씩 신청할 수 있어요. 개인 교통비와 같은 한도를 사용해요.</p>
    <div className="tabs dual" role="group" aria-label="신청할 동행">
     {pendingBills.map(item=><button type="button" key={item.id} disabled={locked} aria-pressed={bill?.id===item.id} onClick={()=>changeBill(item.id)}>
      {item.direction==='inbound'?item.destination+' → 학교':'학교 → '+item.destination}
     </button>)}
    </div>
   </section>}
   {(!group||bill)&&<ClaimForm key={bill?.id??'personal'} {...p} claimMail={claimMail} bill={bill} mark={mark} lock={lock}/>}
  </>}
 </div>
}

function ClaimForm({data:d,run,draft,save,bill,mark,lock,practiceReceipt,access,guard,claimMail}:OpenProps&{bill?:TaxiSettlement;mark:(hasPhoto:boolean)=>void;lock:(busy:boolean)=>void}){
 const c=d.config,group=!!bill
 const {left,used}=access
 const canInbound=bill?bill.direction==='inbound':access.canInbound,canOutbound=bill?!canInbound:access.canOutbound
 const both=canInbound&&canOutbound
 const basis=fareBasis(c)
 const saved=draft?.basis===basis?draft:undefined
 const previous=bill?saved?.taxi?.[bill.id]:saved?.personal
 const fares=availableFares(previous,canInbound,canOutbound)
 const [history]=useState(()=>({inbound:fareHistory(),outbound:fareHistory()}))
 const [restored,showRestored]=useState(!!(fares.inbound||fares.outbound))
 const [pics,setPics]=useState<ReceiptPic[]>([]),[processing,process]=useState(false)
 const hasAmount=!!(fares.inbound||fares.outbound)
 const hasReceipt=processing||pics.length>0
 const photos=useMemo(()=>pics.map(pic=>pic.src),[pics])
 const [photoRev,changePhoto]=useState(0)
 const [split,setSplit]=useState(emptyFares)
 const [attempt,tried]=useState(false),[consentError,showConsentError]=useState(false)
 const proof=useRef<HTMLDivElement>(null)
 const inbound=parseFare(fares.inbound),outbound=parseFare(fares.outbound)
 const valid=inbound!==null&&outbound!==null
 const sum=valid?inbound+outbound:0,amount=Math.min(left,sum)
 const ktxEnabled=!group&&!practiceReceipt&&c.date===ktxEvent&&c.ktxMode===ktxPhotoMode
 const first={
  inbound:split.inbound.trim()?parseFare(split.inbound)??undefined:undefined,
  outbound:split.outbound.trim()?parseFare(split.outbound)??undefined:undefined,
 }
 const report=useReceiptScan(pics,inbound||0,outbound||0,c.date,ktxEnabled,!!practiceReceipt,first)
 const {busy:reading,suggestion}=report
 const railNotice=railWarning(d,ktxEnabled,report)
 const totals={inbound:inbound||0,outbound:outbound||0}
 const firstDirection=pics[0]?.taxi?.direction??pics[0]?.ktx?.direction
 const direction=!canInbound?'outbound':!canOutbound?'inbound':
  outbound&&(!inbound||firstDirection==='inbound')?'outbound':'inbound'
 const source=inbound&&!fares.outbound?'inbound':outbound&&!fares.inbound?'outbound':null
 function edit(next:Fares){
  showRestored(false)
  save({...saved,basis,...(bill?{taxi:{...saved?.taxi,[bill.id]:next}}:{personal:next})})
 }
 function updatePhotos(next:ReceiptPic[]){
  if(next.length!==pics.length||next.some((p,i)=>p.src!==pics[i].src||p.taxi?.direction!==pics[i].taxi?.direction))setSplit(emptyFares)
  mark(!!next.length);setPics(next);changePhoto(v=>v+1)
  if(practiceReceipt&&canOutbound&&next.length&&!fares.inbound&&!fares.outbound)edit({inbound:'',outbound:'12,300'})
 }
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(reading||processing)return
  tried(true)
  const form=e.currentTarget
  const missing=inbound===null?'inbound':outbound===null?'outbound':!amount?canInbound?'inbound':'outbound':!pics.length||report.problem?'proof':!new FormData(form).has('consent')?'consent':''
  showConsentError(missing==='consent')
  if(missing||inbound===null||outbound===null){
   const el=missing==='proof'?proof.current?.querySelector<HTMLElement>('.ktx-ticket :invalid')??proof.current:form.elements.namedItem(missing) as HTMLElement|null
   el?.focus({preventScroll:true});el?.scrollIntoView({block:'center'})
   return
  }
  sendClaim({d,run,settlement:bill?.id,inbound,outbound,report,photos,used,railNotice,practiceReceipt:!!practiceReceipt,claimMail,form})
 }
 function field(key:keyof Fares,label:string){
  return <label className="fare-entry"><span>{label}</span>
   <span><FareInput name={key} label={label} before={fares[key]} changes={history[key]} update={value=>edit({...fares,[key]:value})}/><b>원</b></span>
  </label>
 }
 const identity=group?'출발 확정 · 조 대표':'재학 인증 완료'
 return <>
  {ktxEnabled&&(!pics.length||report.needsCheckin)&&<KtxCheckin data={d} run={run}/>}
  <form className="box claim-form" noValidate onSubmit={submit}>
  {!practiceReceipt&&(hasAmount||hasReceipt)&&<ApplicationLeave guard={guard} hasReceipt={hasReceipt} hasAmount={hasAmount}/>}
  <div className="fare-event">
   <h2>{c.name}</h2>
   <p>{formatDate(c.date)}{c.place&&' · '+c.place}</p>
   <span><ShieldCheck size={17} aria-hidden="true"/>{identity}</span>
  </div>
  <div className="fare-amounts">
   <div className="row"><h3>{group?'공동 택시비':'내가 낸 교통비'}<span className="fare-required">필수</span></h3><span>남은 한도 {won(left)}</span></div>
   <p>{bill?(canInbound?bill.destination+' → 삼육대학교':'삼육대학교 → '+bill.destination)+' · 정산 번호 '+showCode(bill.id)
    :practiceReceipt?'예시 영수증에 적힌 귀갓길 택시비를 확인하세요.'
    :both?'오는 길과 귀갓길은 각각 한 번씩 신청할 수 있어요. 나중에 신청할 쪽은 비워 두세요.'
    :canInbound?'귀갓길은 이미 신청했어요. 오는 길에 쓴 교통비만 입력하세요.'
    :'오는 길은 이미 신청했어요. 귀갓길에 쓴 교통비만 입력하세요.'}</p>
   {group&&<p>동승자에게 받은 돈을 빼고 직접 부담한 금액만 입력하세요. 같은 택시비를 개인 교통비로 중복 신청할 수 없어요.</p>}
   {restored&&<div className="fare-restored">이 탭에서 작성하던 금액이에요.<button type="button" onClick={()=>edit(emptyFares)}>금액 지우기</button></div>}
   <div className={'fare-fields'+(both?'':' single')}>
    {canInbound&&field('inbound',group?'오는 길 택시비 실부담액':'오는 길')}{canOutbound&&field('outbound',group?'귀갓길 택시비 실부담액':'귀갓길')}
   </div>
   {both&&source&&<button className="fare-copy" type="button" onClick={()=>edit({inbound:fares[source],outbound:fares[source]})}>
    <ArrowRight size={16}/>{source==='inbound'?'귀갓길도':'오는 길도'} {won(Number(parseFare(fares[source])))} 입력
   </button>}
   {!valid?<p className="error" role="alert">각 금액은 0~1,000,000원 사이의 정수로 입력해 주세요.</p>:
    attempt&&!sum&&<p className="error" role="alert">실제로 낸 교통비를 입력해 주세요.</p>}
   <div className="fare-total" aria-live="polite"><div>신청 금액{sum>left&&<small>합계 {won(sum)} 중 한도 적용</small>}</div><strong>{won(amount)}</strong></div>
   {!practiceReceipt&&<p className="fare-limit-note">후원 상황에 따라 일부 또는 전부를 받지 못할 수 있어요.</p>}
   {both&&!practiceReceipt&&sum>0&&(!inbound||!outbound)&&<p className="small">
    {amount===left?'이번 신청으로 한도를 모두 사용하면 다른 방향은 추가로 신청할 수 없어요.'
     :'신청 후 '+(inbound?'귀갓길':'오는 길')+'에 쓸 수 있는 한도는 '+won(left-amount)+'이에요.'}
   </p>}
  </div>
  <div className="fare-proof" ref={proof} tabIndex={-1}>
   <ReceiptPhotos photos={pics} group={group} busy={processing} onBusy={busy=>{process(busy);lock(busy)}} onChange={updatePhotos} practiceReceipt={practiceReceipt}
    both={both} direction={direction} totals={totals} eventDate={c.date} ktxEnabled={ktxEnabled} result={(dir,i)=><TaxiResult report={report} index={i}
     amount={totals[dir]-report.railPaid[dir]} rail={report.railPaid[dir]}
     apply={n=>edit({...fares,[dir]:formatFare(String(n))})}/>}/>
   {!!report.shared.length&&<div className="fare-split">
    <strong>영수증별 금액</strong>
    <p className="small">합계 중 첫 번째 사진에 해당하는 금액을 입력하세요. 해당 방향에 낸 금액이 없으면 0을 입력하세요.</p>
    {report.shared.map(dir=>{
     const n=first[dir]
     return <label key={dir} className="fare-entry">
      <span>영수증 1 · {dir==='inbound'?'오는 길':'귀갓길'}</span>
      <span><input name={'split-'+dir} type="text" autoComplete="off" inputMode="numeric" value={split[dir]} maxLength={16}
       aria-invalid={!!split[dir]&&(n===undefined||n>totals[dir])}
       onChange={e=>setSplit({...split,[dir]:e.target.value})}/><b>원</b></span>
      <small aria-live="polite">영수증 2 · {n===undefined||n>totals[dir]?'합계에서 자동 계산':won(totals[dir]-n)}</small>
     </label>
    })}
   </div>}
   {!practiceReceipt&&<ReceiptReferences key={photoRev} report={report}/>}
   {report.amountMismatch&&<p className="small">사진에서 읽은 금액과 다른 영수증이 있어요. 실부담액이 맞으면 그대로 제출하세요. 운영진이 확인해요.</p>}
   {!practiceReceipt&&<details className="fare-help"><summary>교통비 신청 기준과 조별 택시비 안내</summary>
    <p>영수증에서 확인할 수 있는 금액 중 직접 부담한 교통비만 신청해 주세요.</p>
    <p>공동 택시비는 출발을 확정한 조 대표가 방향별로 한 번씩 신청해요. 개인 교통비와 한도를 함께 써요.</p>
   </details>}
   {attempt&&!pics.length&&!processing&&<p className="error" role="alert">개인정보를 가린 영수증을 첨부해 주세요.</p>}
   {attempt&&!!amount&&report.problem&&!report.wrongMode&&<p role="alert" className="error">{report.problem}</p>}
   <Scan report={report}/>
   {suggestion>0&&!reading&&!processing&&!fares.inbound&&!fares.outbound&&<div className="fare-suggest">
    <strong>영수증에서 {won(suggestion)}을 읽었어요</strong>
    <p>실제로 낸 금액과 같을 때만 선택하세요.</p>
    <div>{canInbound&&<button type="button" onClick={()=>edit({...fares,inbound:formatFare(String(suggestion))})}>오는 길에 입력</button>}
     {canOutbound&&<button type="button" onClick={()=>edit({...fares,outbound:formatFare(String(suggestion))})}>{group?'택시비로 입력':'귀갓길에 입력'}</button>}</div>
   </div>}
  </div>
  <div className="fare-submit">
   {access.canParking&&!practiceReceipt&&<p className="small">이 교통비를 신청하면 교내 주차비는 신청할 수 없어요.</p>}
   {ktxEnabled&&report.needsCheckin&&!d.ktxCheckinAt&&!railNotice&&<p className="small">먼저 신청할 수 있어요. 현장 사진과 영수증이 승인될 때까지 함께 신청한 교통비 전액이 보류돼요.</p>}
   {railNotice&&<p className="error" role="alert">{railNotice} 이 상태로 신청하면 후원 연결이 보류돼요.</p>}
   {practiceReceipt?<Agree key={c.rev}>예시 영수증과 금액을 연습용 신청 내역에 저장하는 데 동의합니다.</Agree>
    :<ClaimConsent key={c.rev+'-'+used+'-'+photoRev} taxi={report.taxi}/>}
   {consentError&&<p className="error fare-consent-error" role="alert">제출하려면 필수 항목에 동의해 주세요.</p>}
   {claimMail.field}
   <button type="submit" disabled={processing||reading||report.needsCheckin&&!ktxEnabled} className="btn main">
    {processing?'사진 처리 중…':reading?'영수증 확인 중…':amount>0?<><Check size={19}/>{won(amount)} {report.manual?'검토 요청하기':'신청하기'}</>:'교통비 신청하기'}
   </button>
  </div>
 </form>
 </>
}

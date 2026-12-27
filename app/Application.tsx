'use client'

import {useMemo,useRef,useState,type FormEvent,type RefObject} from 'react'
import {ArrowRight,Check,ChevronRight,ShieldCheck,Ticket} from 'lucide-react'
import {Agree,Result,formatDate,type Run} from './Ride'
import {MailLink} from './Mail'
import {Scan,TaxiResult,useReceiptScan} from './Scan'
import {ReceiptPhotos} from './ReceiptPhotos'
import {ApplicationLeave,type ApplicationGuard} from './ApplicationLeave'
import type {ReceiptPic} from './receipt-files'
import {ktxEvent} from './ktx'
import {ktxHold,ktxTimeConflict,ktxWindow} from './ktx-checkin'
import {availableFares,eligibility,fareBasis,fareHistory,formatFare,parseFare,typedFare,type FareDraft,type Fares} from './application-flow'
import {privacy,showCode,won,type Dashboard} from './data'
import './application.css'

type Props={data:Dashboard;run:Run;draft?:FareDraft;save:(draft:FareDraft)=>void;practiceReceipt?:()=>Promise<File>;preferPersonal?:boolean;guard?:RefObject<ApplicationGuard|null>}
type OpenProps=Props&{access:ReturnType<typeof eligibility>}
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
    {c.date===ktxEvent&&<p>{c.ktxPolicy?.trim()?'KTX는 영수증과 총회 당일 현장 위치 확인이 필요해요. 신청 전에 위치를 먼저 확인해도 돼요.':'현재 KTX 신청과 현장 위치 인증은 중지되어 있어요.'}</p>}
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
 if(complete)return <Result link="me" label="내 신청 확인">{left?'오는 길과 귀갓길 모두 신청을 마쳤어요.':'개인 교통비와 조별 택시비를 합한 지원 한도를 모두 사용했어요.'}</Result>
 if(!d.config.accepting||!left)return <BeforeOpen data={d}/>
 if(!approved)return <div className="stack">
  <section className="box stack">
   <h2>먼저 재학 인증을 마쳐 주세요</h2>
   <p>교통비는 학교 이메일 인증 후 수윙스에서 재학 상태를 확인한 학생만 신청할 수 있어요.</p>
  </section>
  <MailLink data={d}/>
  {!d.mail.verified&&d.mail.open&&d.mail.apiKey&&<a className="btn soft" href="#login">이미 가입했어요 · 로그인</a>}
 </div>
 // A change of eligible directions invalidates the old proof and consent.
 return <OpenApplication key={Number(canInbound)+'-'+Number(canOutbound)} {...p} access={access}/>
}
function OpenApplication(p:OpenProps){
 const {data:d,access:{canSelf,canGroup}}=p
 const [choice,choose]=useState<'taxi'|'personal'>(canGroup&&!p.preferPersonal?'taxi':'personal')
 const group=canGroup&&(!canSelf||choice==='taxi')
 const [locked,lock]=useState(false)
 const [hasPhoto,mark]=useState(false)
 function change(next:'taxi'|'personal'){
  if((next==='taxi')===group||locked)return
  if(hasPhoto&&!window.confirm('신청 유형을 바꾸면 사진은 다시 첨부해야 해요. 입력한 금액은 이 화면으로 돌아올 때까지 유지돼요. 바꿀까요?'))return
  mark(false);choose(next)
 }
 return <div className="stack">
  {canGroup&&canSelf&&<div className="tabs dual" role="group" aria-label="신청 유형">
   <button type="button" disabled={locked} aria-pressed={!group} onClick={()=>change('personal')}>개인 교통비</button>
   <button type="button" disabled={locked} aria-pressed={group} onClick={()=>change('taxi')}>조별 택시비</button>
  </div>}
  <ClaimForm key={group?d.taxi.settlement!.id:'personal'} {...p} group={group} mark={mark} lock={lock}/>
 </div>
}

function ClaimForm({data:d,run,draft,save,group,mark,lock,practiceReceipt,access,guard}:OpenProps&{group:boolean;mark:(hasPhoto:boolean)=>void;lock:(busy:boolean)=>void}){
 const c=d.config,bill=d.taxi.settlement
 const {left,used}=access
 const canInbound=!group&&access.canInbound,canOutbound=group||access.canOutbound
 const both=canInbound&&canOutbound
 const basis=fareBasis(c)
 const saved=draft?.basis===basis?draft:undefined
 const previous=group?(saved?.taxi?.id===bill!.id?saved?.taxi?.fares:undefined):saved?.personal
 const fares=availableFares(previous,canInbound,canOutbound)
 const [history]=useState(()=>({inbound:fareHistory(),outbound:fareHistory()}))
 const [restored,showRestored]=useState(!!(fares.inbound||fares.outbound))
 const [pics,setPics]=useState<ReceiptPic[]>([]),[processing,process]=useState(false)
 const hasAmount=!!(fares.inbound||fares.outbound)
 const hasReceipt=processing||pics.length>0
 const photos=useMemo(()=>pics.map(pic=>pic.src),[pics])
 const [photoRev,changePhoto]=useState(0)
 const [attempt,tried]=useState(false),[consentError,showConsentError]=useState(false)
 const proof=useRef<HTMLDivElement>(null)
 const inbound=parseFare(fares.inbound),outbound=parseFare(fares.outbound)
 const valid=inbound!==null&&outbound!==null
 const sum=valid?inbound+outbound:0,amount=Math.min(left,sum)
 const ktxEnabled=!group&&!practiceReceipt&&c.date===ktxEvent&&!!c.ktxPolicy?.trim()
 const report=useReceiptScan(pics,inbound||0,outbound||0,c.date,ktxEnabled)
 const {busy:reading,scan,receipts,suggestion}=report
 // Filing is available independently of the location check. Flag timing
 // conflicts now so the student can correct the ticket before review.
 const railNotice=!ktxEnabled||!report.ktx?'':d.ktxCheckinAt?ktxTimeConflict(report.tickets,d.ktxCheckinAt):
  d.serverNow>=ktxWindow.end?ktxHold([],null,d.serverNow):''
 const totals={inbound:inbound||0,outbound:outbound||0}
 const firstDirection=pics[0]?.taxi?.direction??pics[0]?.ktx?.direction
 const direction=!canInbound?'outbound':!canOutbound?'inbound':
  outbound&&(!inbound||firstDirection==='inbound')?'outbound':'inbound'
 const source=inbound&&!fares.outbound?'inbound':outbound&&!fares.inbound?'outbound':null
 function edit(next:Fares){
  showRestored(false)
  save({...saved,basis,...(group?{taxi:{id:bill!.id,fares:next}}:{personal:next})})
 }
 function updatePhotos(next:ReceiptPic[]){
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
  if(missing){
   const el=missing==='proof'?proof.current?.querySelector<HTMLElement>('.ktx-ticket :invalid')??proof.current:form.elements.namedItem(missing) as HTMLElement|null
   el?.focus({preventScroll:true});el?.scrollIntoView({block:'center'})
   return
  }
  const label=group?'조별 택시비':inbound&&outbound?'왕복 교통비':inbound?'오는 길 교통비':'귀갓길 교통비'
  const message=railNotice?'신청을 접수했어요. '+railNotice:
   report.ktx?'신청을 접수했어요. 현장 위치 확인과 영수증 검토가 끝나면 후원 대기로 넘어가요.':
   report.manual?'신청을 접수했어요. 운영진이 택시 이용 내역을 직접 확인합니다.':label+' 신청을 접수했습니다.'
  run('apply',{inbound,outbound,settlement:group?bill!.id:'',scan,photos,...(practiceReceipt?{}:{receipts}),configRev:c.rev,expectedUsed:used,consent:true},message,'me')
 }
 function field(key:keyof Fares,label:string){
  const changes=history[key],before=fares[key]
  const restore=(forward:boolean)=>edit({...fares,[key]:changes.restore(before,forward)})
  return <label className="fare-entry"><span>{label}</span>
   <span><input name={key} type="text" inputMode="numeric" autoComplete="off" maxLength={16}
    value={fares[key]} placeholder="0" aria-label={label+' (원)'} aria-invalid={parseFare(fares[key])===null}
    onBlur={changes.stop}
    onKeyDown={e=>{
     if(e.nativeEvent.isComposing||e.altKey||!(e.ctrlKey||e.metaKey))return
     const shortcut=e.key.toLowerCase()
     if(shortcut!=='z'&&shortcut!=='y')return
     e.preventDefault()
     restore(shortcut==='y'||e.shiftKey)
    }}
    onChange={e=>{
     const el=e.currentTarget,native=e.nativeEvent as InputEvent
     if(native.inputType==='historyUndo'||native.inputType==='historyRedo'){restore(native.inputType==='historyRedo');return}
     if(native.isComposing){edit({...fares,[key]:el.value});return}
     const strict=/^insertFrom(Paste|Drop)/.test(native.inputType)||!!native.data?.includes(',')
     const typed=typedFare(el.value,el.selectionStart??el.value.length,strict,native.inputType==='deleteContentForward',before)
     changes.record(before,typed.value,native.inputType==='insertText'&&el.value===before+native.data)
     if(el.value!==typed.value){
      el.value=typed.value
      el.setSelectionRange(typed.caret,typed.caret)
     }
     edit({...fares,[key]:typed.value})
    }}/><b>원</b></span>
  </label>
 }
 const identity=group?'출발 확정 · 조 대표':'재학 인증 완료'
 return <form className="box claim-form" noValidate onSubmit={submit}>
  {!practiceReceipt&&(hasAmount||hasReceipt)&&<ApplicationLeave guard={guard} hasReceipt={hasReceipt} hasAmount={hasAmount}/>}
  <div className="fare-event">
   <h2>{c.name}</h2>
   <p>{formatDate(c.date)}{c.place&&' · '+c.place}</p>
   <span><ShieldCheck size={17} aria-hidden="true"/>{identity}</span>
  </div>
  <div className="fare-amounts">
   <div className="row"><h3>{group?'공동 택시비':'내가 낸 교통비'}<span className="fare-required">필수</span></h3><span>남은 한도 {won(left)}</span></div>
   <p>{group?bill!.destination+' · 정산 번호 '+showCode(bill!.id)
    :practiceReceipt?'예시 영수증에 적힌 귀갓길 택시비를 확인하세요.'
    :both?'오는 길과 귀갓길은 각각 한 번씩 신청할 수 있어요. 나중에 신청할 쪽은 비워 두세요.'
    :canInbound?'귀갓길은 이미 신청했어요. 오는 길에 쓴 교통비만 입력하세요.'
    :'오는 길은 이미 신청했어요. 귀갓길에 쓴 교통비만 입력하세요.'}</p>
   {restored&&<div className="fare-restored">이 탭에서 작성하던 금액이에요.<button type="button" onClick={()=>edit(emptyFares)}>금액 지우기</button></div>}
   <div className={'fare-fields'+(both?'':' single')}>
    {canInbound&&field('inbound','오는 길')}{canOutbound&&field('outbound',group?'택시비 실부담액':'귀갓길')}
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
   {!practiceReceipt&&<details className="fare-help"><summary>교통비 신청 기준과 조별 택시비 안내</summary>
    <p>영수증에서 확인할 수 있는 금액 중 직접 부담한 교통비만 신청해 주세요.</p>
    <p>공동 택시비는 조 대표가 따로 신청해요. 개인 교통비와 한도를 함께 써요.</p>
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
   {ktxEnabled&&report.ktx&&<p className="small">KTX와 함께 제출한 교통비는 한 건으로 심사해요. 현장 인증과 열차 이용 확인 전에는 전액이 보류돼요. 다른 방향은 따로 신청할 수 있어요.</p>}
   {railNotice&&<p className="error" role="alert">{railNotice} 이 상태로 신청하면 후원 연결이 보류돼요.</p>}
   {practiceReceipt?<Agree key={c.rev}>예시 영수증과 금액을 연습용 신청 내역에 저장하는 데 동의합니다.</Agree>
    :<><details><summary>개인정보 수집 및 처리 안내</summary><p>{privacy}</p>
     {ktxEnabled&&report.ktx&&<><strong>KTX 위치정보 이용약관</strong><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{c.ktxPolicy}</p></>}
    </details>
    <Agree key={c.rev+'-'+used+'-'+photoRev}>{report.taxi&&<><b>개인정보를 가린 카카오 T ‘택시 이용 상세’를 첨부했고 운영진의 사진 검토에 동의합니다.</b><br/></>}개인정보 처리와 계정에 신청 내역을 저장하는 데 동의합니다. 본인 실부담액만 신청하며 후원 연결이 보장되지 않음을 확인했습니다.</Agree></>}
   {consentError&&<p className="error fare-consent-error" role="alert">제출하려면 필수 항목에 동의해 주세요.</p>}
   <button type="submit" disabled={processing||reading||report.ktx&&!ktxEnabled} className="btn main">
    {processing?'사진 처리 중…':reading?'영수증 확인 중…':amount>0?<><Check size={19}/>{won(amount)} {report.manual?'검토 요청하기':'신청하기'}</>:'교통비 신청하기'}
   </button>
  </div>
 </form>
}

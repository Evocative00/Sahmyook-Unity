'use client'

import {useEffect,useMemo,useRef,useState,type FormEvent} from 'react'
import {ArrowRight,Check,ChevronRight,CircleAlert,Info,ShieldCheck} from 'lucide-react'
import {Agree,Result,formatDate,type Run} from './Ride'
import {BusyButton} from './Busy'
import {closedIntake} from './event-status'
import {hasActivity} from './home-guide'
import {MailLink} from './Mail'
import {Scan,type ScanReport} from './Scan'
import {ReceiptPhotos,type ReceiptPic} from './ReceiptPhotos'
import {usedReceiptHelp} from './faq'
import {availableFares,eligibility,formatFare,parseFare,submitProblem,typedFare,type FareDraft,type Fares,type SubmitProblem} from './application-flow'
import {showCode,won,type Dashboard} from './data'
import {fareCriteria} from './policy'
import {PrivacyText} from './PrivacyText'
import './application.css'

type Props={data:Dashboard;run:Run;draft?:FareDraft;save:(draft:FareDraft)=>void;practiceReceipt?:()=>Promise<File>;preferPersonal?:boolean}
type OpenProps=Props&{access:ReturnType<typeof eligibility>}
const emptyFares={inbound:'',outbound:''}

function FareTerms(){
 return <div className="fare-terms"><Info aria-hidden="true"/><div>
  <strong>신청 전 확인해 주세요</strong>
  <ul>
   <li>실제로 부담한 교통비를 기준으로 신청할 수 있어요.</li>
   <li>신청 내용은 운영진의 검토를 거쳐 후원자와 연결돼요.</li>
   <li><b>후원 상황에 따라 신청 금액의 전부 또는 일부를 지원받지 못할 수 있어요.</b></li>
  </ul>
 </div></div>
}
const statusText=(d:Dashboard)=>d.config.accepting?'신청 접수 중':{before:'신청 시작 전',ended:'신청 마감',unknown:'현재 신청을 받지 않음'}[closedIntake(d)]
function FareRules({data:d}:{data:Dashboard}){
 return <dl className="fact-list">{fareCriteria(d.config,statusText(d)).map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
}
function BeforeOpen({data:d}:{data:Dashboard}){
 const c=d.config,intake=closedIntake(d)
 // On the day itself, before the first claim, a visitor needs to know what to prepare rather than where old claims are.
 const later=!c.accepting&&(intake==='ended'||c.stage==='settle'||intake!=='before'&&(hasActivity(d)||d.mine.length>0))
 return <div className="stack apply-before">
  <section className="box stack">
   <div className="row"><h2>{c.name}</h2><span className="tag off">{c.accepting?'현재 신청 불가':{before:'신청 시작 전',ended:'신청 마감',unknown:'접수 기간 외'}[intake]}</span></div>
   <p>{c.date?formatDate(c.date):'일정은 추후 공지해요.'}{c.place&&' · '+c.place}</p>
   <div>
    <h3>{c.accepting?'지금은 새 교통비 신청을 받지 않아요':intake==='ended'?'교통비 신청이 마감됐어요':'현재는 교통비 신청 기간이 아니에요'}</h3>
    <p>{later?'이미 신청한 교통비는 내역에서 확인할 수 있어요. 증빙 보완과 수령 확인도 내역에서 이어서 진행해 주세요.':'신청 기간에는 오는 길과 귀갓길을 한 번에 또는 따로 신청할 수 있어요. 개인정보를 가린 영수증을 준비해 주세요.'}</p>
   </div>
   {later&&<a className="btn main" href="#me">신청 내역 확인하기</a>}
   <h3>교통비 신청 기준</h3>
   <FareRules data={d}/>
   <FareTerms/>
   <a className="btn soft" href="#guide/fare">상세 신청 기준 보기<ChevronRight/></a>
  </section>
  <MailLink data={d}/>
 </div>
}
export function Application(p:Props){
 const {data:d}=p
 const access=eligibility(d)
 const {complete,approved,left,canInbound,canOutbound}=access
 if(complete)return <Result link="me" label="내 신청 확인">{left?'오는 길과 귀갓길 모두 신청을 마쳤어요.':'개인 교통비와 조별 택시비를 합한 신청 한도를 모두 사용했어요.'}</Result>
 if(!d.config.accepting||!left)return <BeforeOpen data={d}/>
 if(!approved)return <div className="stack">
  <section className="box stack">
   <h2>먼저 재학 인증을 마쳐 주세요</h2>
   <p>교통비는 학교 이메일 인증 후 수윙스에서 재학 상태를 확인한 학생만 신청할 수 있어요.</p>
   <h3>교통비 신청 기준</h3>
   <FareRules data={d}/>
   <FareTerms/>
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

const leaveText='작성 중인 내용이 있어요. 페이지를 나가면 입력한 내용이 사라질 수 있습니다.'
/** Amounts survive a visit to another page of the app, photos do not. So a link only asks when photos are attached,
 while closing or reloading the tab asks for both. Opening the file picker or another app triggers neither. */
function useLeaveGuard(photos:boolean,content:boolean){
 useEffect(()=>{
  if(!content)return
  let calling=0
  const click=(e:MouseEvent)=>{
   const a=(e.target as Element|null)?.closest?.('a')
   if(!a||e.button||e.ctrlKey||e.metaKey||e.shiftKey)return
   // A phone or mail link leaves the page open. It must never be held up by a question.
   if(!/^https?:$/.test(a.protocol)){calling=Date.now();return}
   if(!photos||a.target==='_blank'||a.origin!==location.origin||a.pathname!==location.pathname||a.hash===location.hash)return
   if(!window.confirm(leaveText)){e.preventDefault();e.stopPropagation()}
  }
  const unload=(e:BeforeUnloadEvent)=>{if(Date.now()-calling>1500)e.preventDefault()}
  window.addEventListener('click',click,true);window.addEventListener('beforeunload',unload)
  return ()=>{window.removeEventListener('click',click,true);window.removeEventListener('beforeunload',unload)}
 },[photos,content])
}

function ClaimForm({data:d,run,draft,save,group,mark,lock,practiceReceipt,access}:OpenProps&{group:boolean;mark:(hasPhoto:boolean)=>void;lock:(busy:boolean)=>void}){
 const c=d.config,bill=d.taxi.settlement
 const {left,used}=access
 const canInbound=!group&&access.canInbound,canOutbound=group||access.canOutbound
 const both=canInbound&&canOutbound
 const saved=draft?.rev===c.rev?draft:undefined
 const previous=group?(saved?.taxi?.id===bill!.id?saved?.taxi?.fares:undefined):saved?.personal
 const fares=availableFares(previous,canInbound,canOutbound)
 const [restored,showRestored]=useState(!!(fares.inbound||fares.outbound))
 const [pics,setPics]=useState<ReceiptPic[]>([]),[processing,process]=useState(false)
 const photos=useMemo(()=>pics.map(p=>p.src),[pics])
 const [sending,send]=useState(false),[problem,explain]=useState<SubmitProblem|null>(null)
 const [scan,setScan]=useState<ScanReport[]>([]),[reading,setReading]=useState(false),[suggestion,suggest]=useState(0)
 const [attempt,tried]=useState(false),[consentError,showConsentError]=useState(false)
 const proof=useRef<HTMLDivElement>(null),trouble=useRef<HTMLDivElement>(null),inFlight=useRef(false)
 const inbound=parseFare(fares.inbound),outbound=parseFare(fares.outbound)
 const valid=inbound!==null&&outbound!==null
 const sum=valid?inbound+outbound:0,amount=Math.min(left,sum)
 const source=inbound&&!fares.outbound?'inbound':outbound&&!fares.inbound?'outbound':null
 useLeaveGuard(!practiceReceipt&&pics.length>0,!practiceReceipt&&(pics.length>0||sum>0))
 // The whole form is disabled while sending, which drops the focus. Bring it to the explanation afterwards.
 useEffect(()=>{if(problem&&!sending){trouble.current?.focus({preventScroll:true});trouble.current?.scrollIntoView({block:'center'})}},[problem,sending])
 function edit(next:Fares){
  showRestored(false);explain(null)
  save({...saved,rev:c.rev,...(group?{taxi:{id:bill!.id,fares:next}}:{personal:next})})
 }
 function updatePhotos(next:ReceiptPic[]){
  explain(null)
  mark(!!next.length);setPics(next);setReading(!!next.length);setScan([]);suggest(0)
  if(practiceReceipt&&canOutbound&&next.length&&!fares.inbound&&!fares.outbound)edit({inbound:'',outbound:'12300'})
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(reading||processing||inFlight.current)return
  tried(true)
  const form=e.currentTarget
  const missing=inbound===null?'inbound':outbound===null?'outbound':!amount?canInbound?'inbound':'outbound':!pics.length?'proof':!new FormData(form).has('consent')?'consent':''
  showConsentError(missing==='consent')
  if(missing){
   const el=missing==='proof'?proof.current:form.elements.namedItem(missing) as HTMLElement|null
   el?.focus({preventScroll:true});el?.scrollIntoView({block:'center'})
   return
  }
  const label=group?'조별 택시비':inbound&&outbound?'왕복 교통비':inbound?'오는 길 교통비':'귀갓길 교통비'
  explain(null)
  if(!practiceReceipt&&navigator.onLine===false){explain(submitProblem(-1));return}
  // A second click can arrive before the disabled button is drawn.
  inFlight.current=true;send(true)
  try{
   await run('apply',{inbound,outbound,settlement:group?bill!.id:'',scan,photos,configRev:c.rev,expectedUsed:used,consent:true},label+' 신청을 접수했어요.','me',
    (status,message)=>explain(submitProblem(status,message)))
  }finally{inFlight.current=false;send(false)}
 }
 const noFare=attempt&&valid&&!sum
 function field(key:keyof Fares,label:string){
  const wrong=parseFare(fares[key])===null,id='fare-'+key+'-error'
  return <div className="fare-entry"><label><span>{label}</span>
   <span><input name={key} type="text" inputMode="numeric" autoComplete="off" maxLength={16}
    value={formatFare(fares[key])} placeholder="금액 입력" aria-label={label+' (원)'} aria-invalid={wrong||noFare}
    aria-describedby={wrong?id:noFare?'fare-missing':undefined}
    onChange={e=>{
     const el=e.target,native=e.nativeEvent as InputEvent
     if(native.isComposing){edit({...fares,[key]:el.value});return}
     const typed=typedFare(el.value,el.selectionStart??el.value.length,/^insertFrom(Paste|Drop)/.test(native.inputType||''))
     if(el.value!==typed.value){el.value=typed.value;el.setSelectionRange(typed.caret,typed.caret)}
     edit({...fares,[key]:typed.value})
    }}/><b>원</b></span>
  </label>
   {wrong&&<p className="error" role="alert" id={id}>1,000,000원 이하의 금액을 숫자로만 입력해 주세요.</p>}
  </div>
 }
 const trips=group||practiceReceipt?'':inbound&&outbound?'오는 길과 귀갓길에 쓴 교통비를 확인할 수 있는 영수증을 모두 첨부해 주세요.'
  :inbound?'오는 길에 쓴 교통비의 영수증을 첨부해 주세요.':outbound?'귀갓길에 쓴 교통비의 영수증을 첨부해 주세요.':''
 const identity=group?'출발 확정 · 조 대표':'재학 인증 완료'
 return <form className="box claim-form" noValidate onSubmit={submit}>
  <div className="fare-event">
   <h2>{c.name}</h2>
   <p>{formatDate(c.date)}{c.place&&' · '+c.place}</p>
   <span><ShieldCheck size={17} aria-hidden="true"/>{identity}</span>
  </div>
  {!practiceReceipt&&<><FareTerms/><details><summary>교통비 신청 기준 보기</summary><FareRules data={d}/></details></>}
  <div className="fare-amounts">
   <div className="row"><h3>{group?'공동 택시비':'내가 낸 교통비'}<span className="need">필수</span></h3><span>남은 한도 {won(left)}</span></div>
   <p>{group?bill!.destination+' · 정산 번호 '+showCode(bill!.id)
    :practiceReceipt?'예시 영수증에 적힌 귀갓길 택시비를 확인해 주세요.'
    :both?'오는 길과 귀갓길은 각각 한 번씩 신청할 수 있어요. 한꺼번에 신청하거나, 한쪽만 입력하고 나중에 신청할 쪽은 비워 두세요.'
    :canInbound?'귀갓길은 이미 신청했어요. 오는 길에 쓴 교통비만 입력해 주세요.'
    :'오는 길은 이미 신청했어요. 귀갓길에 쓴 교통비만 입력해 주세요.'}</p>
   {!practiceReceipt&&<p className="small">공동 택시비는 조 대표가 따로 신청해요. 개인 교통비와 한도를 함께 써요.</p>}
   {restored&&<div className="fare-restored">이 탭에서 작성하던 금액이에요.<button type="button" onClick={()=>edit(emptyFares)}>금액 지우기</button></div>}
   <div className={'fare-fields'+(both?'':' single')}>
    {canInbound&&field('inbound','오는 길')}{canOutbound&&field('outbound',group?'택시비 실부담액':'귀갓길')}
   </div>
   {both&&source&&<button className="fare-copy" type="button" onClick={()=>edit({inbound:fares[source],outbound:fares[source]})}>
    <ArrowRight size={16}/>{source==='inbound'?'귀갓길도':'오는 길도'} {won(Number(parseFare(fares[source])))} 입력
   </button>}
   {noFare&&<p className="error" role="alert" id="fare-missing">실제로 낸 교통비를 입력해 주세요.{both&&' 오는 길과 귀갓길 중 한쪽만 입력해도 돼요.'}</p>}
   <div className="fare-total" aria-live="polite"><div>신청 가능 금액{sum>left&&<small>합계 {won(sum)} 중 한도 적용</small>}</div><strong>{won(amount)}</strong></div>
   {both&&!practiceReceipt&&sum>0&&(!inbound||!outbound)&&<p className="small">
    {amount===left?'이번 신청으로 한도를 모두 사용하면 다른 방향은 추가로 신청할 수 없어요.'
     :'신청 후 '+(inbound?'귀갓길':'오는 길')+'에 쓸 수 있는 한도는 '+won(left-amount)+'이에요.'}
   </p>}
  </div>
  <div className="fare-proof" ref={proof} tabIndex={-1}>
   <ReceiptPhotos photos={pics} group={group} busy={processing} onBusy={busy=>{process(busy);lock(busy)}} onChange={updatePhotos} practiceReceipt={practiceReceipt}
    trips={trips} errorId={attempt&&!pics.length?'fare-proof-error':undefined}/>
   {attempt&&!pics.length&&!processing&&<p className="error" role="alert" id="fare-proof-error">개인정보를 가린 영수증을 첨부해 주세요.</p>}
   <Scan photos={photos} amount={sum} onChange={(list,pending,n)=>{setScan(list);setReading(pending);suggest(n)}}/>
   {suggestion>0&&!reading&&!processing&&!fares.inbound&&!fares.outbound&&<div className="fare-suggest">
    <strong>영수증에서 {won(suggestion)}을 읽었어요</strong>
    <p>실제로 낸 금액과 같을 때만 선택해 주세요.</p>
    <div>{canInbound&&<button type="button" onClick={()=>edit({...fares,inbound:String(suggestion)})}>오는 길에 입력</button>}
     {canOutbound&&<button type="button" onClick={()=>edit({...fares,outbound:String(suggestion)})}>{group?'택시비로 입력':'귀갓길에 입력'}</button>}</div>
   </div>}
  </div>
  <div className="fare-submit">
   {!practiceReceipt&&amount>0&&<section className="fare-summary" aria-label="신청 내용 확인"><h3>신청 내용을 확인해 주세요</h3><dl>
    {!!inbound&&<div><dt>오는 길</dt><dd>{won(inbound)}</dd></div>}
    {!!outbound&&<div><dt>{group?'택시비 실부담액':'귀갓길'}</dt><dd>{won(outbound)}</dd></div>}
    <div><dt>첨부한 영수증</dt><dd>{pics.length?pics.length+'장':'아직 없어요'}</dd></div>
    <div><dt>신청할 금액{sum>left&&' (한도 적용)'}</dt><dd>{won(amount)}</dd></div>
   </dl></section>}
   {practiceReceipt?<Agree key={c.rev}>예시 영수증과 금액을 연습용 신청 내역에 저장하는 데 동의합니다.</Agree>
    :<><details><summary>개인정보 수집 및 처리 안내</summary><PrivacyText/></details>
    <Agree key={c.rev+'-'+used}>개인정보 처리와 계정에 신청 내역을 저장하는 데 동의합니다. 본인 실부담액만 신청하며 후원 연결이 보장되지 않음을 확인했습니다.</Agree>
    <p className="fare-final">교통비 신청이 승인되더라도 후원 상황에 따라 지원 금액이 달라지거나 지원받지 못할 수 있습니다.</p></>}
   {consentError&&<p className="error fare-consent-error" role="alert">제출하려면 필수 항목에 동의해 주세요.</p>}
   {problem&&!sending&&<div className="fare-problem" ref={trouble} tabIndex={-1} role="group" aria-label="신청 오류 안내">
    <CircleAlert size={19} aria-hidden="true"/><div><strong>{problem.title}</strong><p>{problem.help}</p>
     {problem.duplicate&&<details><summary>왜 이런 안내가 나오나요?</summary>{usedReceiptHelp.split('\n').map(p=><p key={p}>{p}</p>)}</details>}
     {problem.records&&!practiceReceipt&&<a className="btn white" href="#me">신청 내역 확인하기</a>}</div>
   </div>}
   <BusyButton busy={sending} text="신청 중…" type="submit" disabled={processing||reading||sending} className="btn main">
    {processing?'사진 처리 중…':reading?'영수증 확인 중…':amount>0?<><Check size={19}/>{won(amount)} 신청하기</>:'교통비 신청하기'}
   </BusyButton>
  </div>
 </form>
}

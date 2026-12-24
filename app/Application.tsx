'use client'

import {useRef,useState,type FormEvent} from 'react'
import {ArrowRight,Check,ChevronRight,Info,ShieldCheck} from 'lucide-react'
import {Agree,Result,formatDate,type Run} from './Ride'
import {closedIntake} from './event-status'
import {MailLink} from './Mail'
import {Scan,type ScanReport} from './Scan'
import {ReceiptPhotos} from './ReceiptPhotos'
import {availableFares,eligibility,parseFare,type FareDraft,type Fares} from './application-flow'
import {privacy,showCode,won,type Dashboard} from './data'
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
function BeforeOpen({data:d}:{data:Dashboard}){
 const c=d.config
 return <div className="stack apply-before">
  <section className="box stack">
   <div className="row"><h2>{c.name}</h2><span className="tag off">{c.accepting?'현재 신청 불가':{before:'신청 시작 전',ended:'신청 마감',unknown:'접수 기간 외'}[closedIntake(d)]}</span></div>
   <p>{c.date?formatDate(c.date):'일정은 추후 공지해요.'}{c.place&&' · '+c.place}{c.cap>0&&' · 1인 최대 신청 한도 '+won(c.cap)}</p>
   <div>
    <h3>{c.accepting?'지금은 새 교통비 신청을 받지 않아요':'현재는 교통비 신청 기간이 아니에요'}</h3>
    <p>신청 기간에는 오는 길과 귀갓길을 한 번에 또는 따로 신청할 수 있어요. 개인정보를 가린 영수증을 준비해 주세요.</p>
   </div>
   <FareTerms/>
   <a className="btn soft" href="#guide">신청 기준 보기<ChevronRight/></a>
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

function ClaimForm({data:d,run,draft,save,group,mark,lock,practiceReceipt,access}:OpenProps&{group:boolean;mark:(hasPhoto:boolean)=>void;lock:(busy:boolean)=>void}){
 const c=d.config,bill=d.taxi.settlement
 const {left,used}=access
 const canInbound=!group&&access.canInbound,canOutbound=group||access.canOutbound
 const both=canInbound&&canOutbound
 const saved=draft?.rev===c.rev?draft:undefined
 const previous=group?(saved?.taxi?.id===bill!.id?saved?.taxi?.fares:undefined):saved?.personal
 const fares=availableFares(previous,canInbound,canOutbound)
 const [restored,showRestored]=useState(!!(fares.inbound||fares.outbound))
 const [pics,setPics]=useState<string[]>([]),[processing,process]=useState(false)
 const [scan,setScan]=useState<ScanReport[]>([]),[reading,setReading]=useState(false),[suggestion,suggest]=useState(0)
 const [attempt,tried]=useState(false),[consentError,showConsentError]=useState(false)
 const proof=useRef<HTMLDivElement>(null)
 const inbound=parseFare(fares.inbound),outbound=parseFare(fares.outbound)
 const valid=inbound!==null&&outbound!==null
 const sum=valid?inbound+outbound:0,amount=Math.min(left,sum)
 const source=inbound&&!fares.outbound?'inbound':outbound&&!fares.inbound?'outbound':null
 function edit(next:Fares){
  showRestored(false)
  save({...saved,rev:c.rev,...(group?{taxi:{id:bill!.id,fares:next}}:{personal:next})})
 }
 function updatePhotos(next:string[]){
  mark(!!next.length);setPics(next);setReading(!!next.length);setScan([]);suggest(0)
  if(practiceReceipt&&canOutbound&&next.length&&!fares.inbound&&!fares.outbound)edit({inbound:'',outbound:'12300'})
 }
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(reading||processing)return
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
  run('apply',{inbound,outbound,settlement:group?bill!.id:'',scan,photos:pics,configRev:c.rev,expectedUsed:used,consent:true},label+' 신청을 접수했어요.','me')
 }
 function field(key:keyof Fares,label:string){
  return <label className="fare-entry"><span>{label}</span>
   <span><input name={key} type="text" inputMode="numeric" autoComplete="off" maxLength={16}
    value={fares[key]} placeholder="0" aria-label={label+' (원)'} aria-invalid={parseFare(fares[key])===null}
    onChange={e=>edit({...fares,[key]:e.target.value})}/><b>원</b></span>
  </label>
 }
 const identity=group?'출발 확정 · 조 대표':'재학 인증 완료'
 return <form className="box claim-form" noValidate onSubmit={submit}>
  <div className="fare-event">
   <h2>{c.name}</h2>
   <p>{formatDate(c.date)}{c.place&&' · '+c.place}</p>
   <span><ShieldCheck size={17} aria-hidden="true"/>{identity}</span>
  </div>
  {!practiceReceipt&&<FareTerms/>}
  <div className="fare-amounts">
   <div className="row"><h3>{group?'공동 택시비':'내가 낸 교통비'}</h3><span>남은 한도 {won(left)}</span></div>
   <p>{group?bill!.destination+' · 정산 번호 '+showCode(bill!.id)
    :practiceReceipt?'예시 영수증에 적힌 귀갓길 택시비를 확인해 주세요.'
    :both?'오는 길과 귀갓길은 각각 한 번씩 신청할 수 있어요. 한꺼번에 신청하거나 나중에 신청할 쪽을 비워 두세요.'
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
   {!valid?<p className="error" role="alert">각 금액은 0~1,000,000원 사이의 정수로 입력해 주세요.</p>:
    attempt&&!sum&&<p className="error" role="alert">실제로 낸 교통비를 입력해 주세요.</p>}
   <div className="fare-total" aria-live="polite"><div>신청 가능 금액{sum>left&&<small>합계 {won(sum)} 중 한도 적용</small>}</div><strong>{won(amount)}</strong></div>
   {both&&!practiceReceipt&&sum>0&&(!inbound||!outbound)&&<p className="small">
    {amount===left?'이번 신청으로 한도를 모두 사용하면 다른 방향은 추가로 신청할 수 없어요.'
     :'신청 후 '+(inbound?'귀갓길':'오는 길')+'에 쓸 수 있는 한도는 '+won(left-amount)+'이에요.'}
   </p>}
  </div>
  <div className="fare-proof" ref={proof} tabIndex={-1}>
   <ReceiptPhotos photos={pics} group={group} busy={processing} onBusy={busy=>{process(busy);lock(busy)}} onChange={updatePhotos} practiceReceipt={practiceReceipt}/>
   {attempt&&!pics.length&&!processing&&<p className="error" role="alert">개인정보를 가린 영수증을 첨부해 주세요.</p>}
   <Scan photos={pics} amount={sum} onChange={(list,pending,n)=>{setScan(list);setReading(pending);suggest(n)}}/>
   {suggestion>0&&!reading&&!processing&&!fares.inbound&&!fares.outbound&&<div className="fare-suggest">
    <strong>영수증에서 {won(suggestion)}을 읽었어요</strong>
    <p>실제로 낸 금액과 같을 때만 선택해 주세요.</p>
    <div>{canInbound&&<button type="button" onClick={()=>edit({...fares,inbound:String(suggestion)})}>오는 길에 입력</button>}
     {canOutbound&&<button type="button" onClick={()=>edit({...fares,outbound:String(suggestion)})}>{group?'택시비로 입력':'귀갓길에 입력'}</button>}</div>
   </div>}
  </div>
  <div className="fare-submit">
   {practiceReceipt?<Agree key={c.rev}>예시 영수증과 금액을 연습용 신청 내역에 저장하는 데 동의합니다.</Agree>
    :<><details><summary>개인정보 수집 및 처리 안내</summary><p>{privacy}</p></details>
    <Agree key={c.rev+'-'+used}>개인정보 처리와 계정에 신청 내역을 저장하는 데 동의합니다. 본인 실부담액만 신청하며 후원 연결이 보장되지 않음을 확인했습니다.</Agree>
    <p className="fare-final">교통비 신청이 승인되더라도 후원 상황에 따라 지원 금액이 달라지거나 지원받지 못할 수 있습니다.</p></>}
   {consentError&&<p className="error fare-consent-error" role="alert">제출하려면 필수 항목에 동의해 주세요.</p>}
   <button type="submit" disabled={processing||reading} className="btn main">
    {processing?'사진 처리 중…':reading?'영수증 확인 중…':amount>0?<><Check size={19}/>{won(amount)} 신청하기</>:'교통비 신청하기'}
   </button>
  </div>
 </form>
}

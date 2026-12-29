'use client'
import {useContext,useEffect,useRef,useState} from 'react'
import {Check,Copy,Heart,Info} from 'lucide-react'
import {showCode,won,type RecordView,type TransferTimeout} from './data'
import {ServerOffset} from './OfferClock'
import {higherLimit} from './transfer-amount'
import {
 DONATION_TRANSFER_TIMEOUT_SECONDS as total,cautionSeconds,clockText,openLate,reportedLate,transferLeft,transferMinutes,transferTone
} from './transfer-policy'
import {Support,SupportAddress} from './Support'
import type {Run} from './Ride'
import './transfer.css'

const displaySeconds=60
type Account={bank:string;account:string;holder:string;hideAt:number}

// The server owns the deadline. This only counts down to it, on the server's clock.
function useTransferClock(deadline:number|undefined,onEnd:()=>void){
 const offset=useContext(ServerOffset)
 const [now,tick]=useState(Date.now)
 const left=deadline?transferLeft(deadline,now+offset):total
 const ended=!!deadline&&left===0
 const finish=useRef(onEnd)
 useEffect(()=>{finish.current=onEnd})
 useEffect(()=>{
  if(!deadline||ended)return
  const update=()=>tick(Date.now())
  update()
  const timer=setInterval(update,1000)
  document.addEventListener('visibilitychange',update)
  window.addEventListener('pageshow',update)
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',update);window.removeEventListener('pageshow',update)}
 },[deadline,ended,offset])
 useEffect(()=>{if(ended)finish.current()},[ended])
 return {left,ended}
}

// Only this strip renders each second. The account and the amount stay still.
function TransferClock({deadline,onEnd}:{deadline:number;onEnd:()=>void}){
 const {left}=useTransferClock(deadline,onEnd)
 const tone=transferTone(left)
 return <div className="transfer-clock" data-tone={tone}>
  <div className="row"><span id="transfer-left">남은 송금 시간</span>
   <strong role="timer" aria-live="off" aria-labelledby="transfer-left">{clockText(left)}</strong></div>
  <div className="transfer-bar" aria-hidden="true"><span style={{width:Math.min(100,left/total*100)+'%'}}/></div>
  {/* Announced once per threshold, never once per second. */}
  <p role="status">{left===0?'송금 제한시간이 종료되었어요.':tone==='urgent'?'송금 제한시간이 얼마 남지 않았어요.':
   tone==='caution'?'송금 제한시간이 '+cautionSeconds/60+'분 남았어요.':''}</p>
 </div>
}

function CopyAccount({value}:{value:string}){
 const [done,setDone]=useState('')
 useEffect(()=>{if(!done)return;const timer=setTimeout(()=>setDone(''),2500);return()=>clearTimeout(timer)},[done])
 return <button type="button" className="transfer-copy" onClick={async()=>{
  try{await navigator.clipboard.writeText(value);setDone('복사했어요')}
  catch{setDone('직접 선택해 복사해 주세요')}
 }}>{done==='복사했어요'?<Check size={16} aria-hidden="true"/>:<Copy size={16} aria-hidden="true"/>}<span role="status">{done||'계좌번호 복사'}</span></button>
}

export function TransferCard({r,run,practice,refresh,takeFirstOpen}:{r:RecordView;run:Run;practice:boolean;refresh?:()=>void;takeFirstOpen?:(share:RecordView)=>boolean}){
 const [pay,setPay]=useState<Account>()
 const accountBox=useRef<HTMLElement>(null)
 const focusNew=useRef(false)
 const [until,setUntil]=useState<number|null>()
 const [ended,end]=useState(false)
 // Rehearsals do not reload after a disclosure, so keep the returned deadline too.
 const deadline=r.transferExpiresAt??until??undefined
 const opened=!!deadline||!!r.legacyTransfer||until===null
 const limit=!practice&&!opened?higherLimit(r):undefined
 async function open(){
  const j=await run('reveal',{id:r.id,rev:r.rev},'')
  if(!j?.account)return
  setUntil(j.transferExpiresAt??null)
  setPay({bank:j.bank,account:j.account,holder:j.holder,hideAt:Date.now()+displaySeconds*1000})
 }
 useEffect(()=>{
  if(!practice&&takeFirstOpen?.(r)&&!opened&&r.payoutUntil){
   focusNew.current=true
   void open()
  }
 },[takeFirstOpen,r.id,r.amount])
 useEffect(()=>{
  if(pay&&focusNew.current){
   focusNew.current=false
   accountBox.current?.scrollIntoView({block:'start'})
  }
 },[pay])
 // A corrected server clock can put a few seconds back. Count them down again.
 const offset=useContext(ServerOffset)
 useEffect(()=>{if(deadline&&transferLeft(deadline,Date.now()+offset)>0)end(false)},[deadline,offset])
 // Each disclosure has its own 60-second limit, even for legacy transfers.
 // A dashboard refresh or resuming a background tab must not restart it.
 useEffect(()=>{
  if(!pay)return
  const hideAt=Math.min(pay.hideAt,deadline?deadline-offset:Infinity)
  const hide=()=>setPay(undefined)
  const resume=()=>{if(Date.now()>=hideAt)hide()}
  const timer=setTimeout(hide,Math.max(0,hideAt-Date.now()))
  document.addEventListener('visibilitychange',resume)
  window.addEventListener('pageshow',resume)
  return()=>{
   clearTimeout(timer)
   document.removeEventListener('visibilitychange',resume)
   window.removeEventListener('pageshow',resume)
  }
 },[pay,deadline,offset])
 // The page reloads the record on its own at the deadline. Nothing is expired here.
 function finish(){setPay(undefined);end(true)}
 const send=()=>{
  if(window.confirm(practice?'가상 송금 알림을 표시할까요? 실제 이체는 하지 마세요.':
   '연결 '+showCode(r.id)+'\n은행 앱에서 정확히 '+won(r.amount)+'을 한 번 이체하셨나요?\n금액이 다르면 취소하고 아래에서 신고해 주세요. 추가로 송금하지 마세요.'))
   void run('send',{id:r.id,rev:r.rev},'처리했습니다.')
 }
 return <section className="transfer-card" aria-label="송금 정보" ref={accountBox}>
  {practice&&<h4>송금 정보 확인</h4>}
  {deadline&&<TransferClock deadline={deadline} onEnd={finish}/>}
  {ended||!!deadline&&Date.now()+offset>=deadline?<><p>아직 송금하지 않았다면 추가로 송금하지 말아 주세요. 새로고침하면 다음 단계를 선택할 수 있어요.</p>
   {refresh&&<button type="button" className="btn soft" onClick={refresh}>최신 내역 불러오기</button>}</>:<>
  <div className="transfer-amount">
   {limit&&<p className="transfer-limit">후원 가능 한도 <span>{won(limit)}</span></p>}
   <h4>{practice?'연습용 송금액':'실제 송금할 금액'}</h4>
   <strong>{won(r.amount)}</strong>
   {!practice&&limit&&<p>한도보다 적은 금액이 연결됐어요.<br/>이 학생에게는 <b>{won(r.amount)}만</b> 보내 주세요.</p>}
   {!practice&&!limit&&pay&&<p>이 금액만 한 번 송금해 주세요.</p>}
  </div>
  {practice?<p>연습용 정보만 확인한 뒤 ‘보냈어요’를 누르세요. 실제로 송금하지 마세요.</p>:!opened&&
   <p className="small">계좌를 연 뒤 {transferMinutes}분 안에 송금해 주세요.</p>}
  {!practice&&opened&&!deadline&&<p>이전 방식으로 연결된 후원이라 송금 제한시간이 없어요.</p>}
  {pay?<dl className="transfer-account">
    <div><dt>은행</dt><dd>{pay.bank}</dd></div>
    <div><dt>예금주</dt><dd>{pay.holder}</dd></div>
    <div><dt>계좌번호</dt><dd><b>{pay.account}</b><CopyAccount value={pay.account}/></dd></div>
   </dl>
   :<button type="button" className={'btn transfer-open '+(opened?'soft':'main')} onClick={()=>{focusNew.current=true;void open()}}>
    {opened?'계좌 다시 보기':practice?'계좌 확인하기':<span>{won(r.amount)} 송금할 계좌 확인하기</span>}
   </button>}
  <p className="small">계좌는 열 때마다 {displaySeconds}초 후 숨겨져요.{!!deadline&&' 다시 열어도 송금 기한은 그대로예요.'}</p>
  {opened&&<>
   {!practice&&<p>은행 앱에서 이체를 마친 뒤 눌러 주세요. 이미 보냈다면 다시 송금하지 마세요.</p>}
   <button type="button" className="btn main" onClick={send}>보냈어요</button>
   {pay&&<button type="button" className="link transfer-hide" onClick={()=>setPay(undefined)}>계좌 숨기기</button>}</>}
  </>}
 </section>
}

function AskOperator(){
 return <div className="transfer-help"><Support contact={useContext(SupportAddress)} mode="link"/></div>
}

// After the deadline each side says what the bank app shows. The site cannot check it.
export function OverdueShare({r,run,student}:{r:RecordView;run:Run;student:boolean}){
 const t=r.timeout
 const answer=(value:'none'|'paid',question:string,message:string)=>{
  if(window.confirm(won(r.amount)+' · 연결 '+showCode(r.id)+'\n'+question))
   void run('answerTransfer',{id:r.id,rev:r.rev,answer:value,confirm:true},message)
 }
 if(student)return <section className="transfer-review">
  <h4>후원자의 송금 제한시간이 종료되었습니다.</h4>
  {t?.studentAnswer==='none'?<p role="status">입금되지 않았다고 알려 주셨어요. 후원자나 운영진이 확인하면 이 금액만 다시 후원 대기로 돌아가요. 다시 신청할 필요는 없어요.</p>
   :<p>실제 입금 내역을 확인해 주세요. 은행 앱에 {won(r.amount)}이 들어왔는지 확인한 뒤 선택하면 돼요.</p>}
  <div className="transfer-choices">
   {t?.studentAnswer!=='none'&&<button type="button" className="btn soft" onClick={()=>answer('none',
    '은행 앱에서 입금 내역이 없는 것을 확인했나요?','확인한 내용을 전달했어요.')}>입금되지 않았어요</button>}
   <button type="button" className="btn main" onClick={()=>{
    if(window.confirm('은행 앱에서 '+won(r.amount)+' 전액 입금을 확인했나요? 이 후원 건의 수령을 확정합니다.'))
     void run('receive',{id:r.id,rev:r.rev},'수령을 확인했습니다.')
   }}>입금을 확인했어요</button>
  </div>
 </section>
 return <section className="transfer-review">
  <h4>송금 제한시간이 종료되었어요.</h4>
  <p><b>아직 송금하지 않았다면 추가로 송금하지 말아 주세요.</b></p>
  <p>이미 은행 앱에서 송금했다면 아래 버튼을 통해 알려 주세요.</p>
  <div className="transfer-choices">
   <button type="button" className="btn soft" onClick={()=>answer('none',
    '송금한 내역과 예약·처리 중인 이체가 없나요? 이 연결은 종료되고 금액은 다른 후원자와 연결될 수 있어요.',
    '후원 연결을 종료했어요. 이전에 확인한 계좌로 송금하지 말아 주세요.')}>송금하지 않았어요</button>
   <button type="button" className="btn main" onClick={()=>answer('paid',
    '은행 앱에서 이체 완료 내역을 확인했나요? 다시 송금하지 마세요.','송금 사실을 알렸어요. 다시 송금하지 마세요.')}>이미 송금했어요</button>
  </div>
  <p className="small">은행 거래 내역을 먼저 확인해 주세요. 잘 모르겠다면 선택하지 말고 운영진에게 문의해 주세요.</p>
  <AskOperator/>
 </section>
}

export function SentShare({r,practice}:{r:RecordView;practice:boolean}){
 if(practice)return <p>학생 역할에서 가상 수령을 확인해 주세요.</p>
 const late=reportedLate(r)
 return <section className="transfer-review" data-calm>
  <h4>{late?'송금 여부를 확인하고 있습니다.':'송금 완료를 표시했어요.'}</h4>
  <p>{late?'이미 송금했다면 다시 송금하지 마세요. 학생이 실제 입금을 확인하면 완료돼요.'
   :'학생의 수령 확인을 기다리고 있습니다. 이 건에는 다시 송금하지 마세요.'}</p>
  {late&&<AskOperator/>}
 </section>
}

function LateReport({t,run}:{t:TransferTimeout;run:Run}){
 const student=t.mine==='student'
 const answerLate=(answer:'none'|'paid')=>{
  if(window.confirm(won(t.amount)+' · 연결 '+showCode(t.id)+'\n'+(answer==='paid'?'은행 앱에서 이 후원자의 입금을 확인했나요?':'은행 앱에서 입금 내역이 없는 것을 확인했나요?')))
   void run('answerLate',{id:t.id,answer,lateAnswer:t.lateAnswer,confirm:true},'확인한 내용을 전달했어요.')
 }
 if(t.lateClosedAt)return <p className="small">{t.lateResult==='received'?'운영진이 실제 입금을 확인해 수령액에 반영했어요.':'운영진이 송금 여부 확인을 마쳤어요. 다시 송금하지 마세요.'}</p>
 if(openLate(t))return <>
  <p role="status"><b>송금 여부를 확인하고 있습니다.</b> 이미 송금했다면 다시 송금하지 마세요.</p>
  {student&&<><p className="small">{t.lateAnswer==='paid'?'입금을 확인했다고 알려 주셨어요.':t.lateAnswer==='none'?'입금되지 않았다고 알려 주셨어요.':'이전 후원자가 송금했다고 알려 왔어요. 은행 앱에서 입금 내역을 확인해 주세요.'}</p>
   <div className="transfer-choices">
    {t.lateAnswer!=='none'&&<button type="button" className="btn soft" onClick={()=>answerLate('none')}>입금되지 않았어요</button>}
    {t.lateAnswer!=='paid'&&<button type="button" className="btn main" onClick={()=>answerLate('paid')}>입금을 확인했어요</button>}
   </div></>}
  <AskOperator/>
 </>
 const label=student?'뒤늦게 입금됐다면 신고하기':'이미 송금했다면 신고하기'
 return <button type="button" className="btn soft transfer-late" aria-label={label+' · 연결 '+showCode(t.id)} onClick={()=>{
  if(window.confirm(won(t.amount)+' · 연결 '+showCode(t.id)+'\n'+(student?'은행 앱에서 이 연결의 입금을 확인했나요?':'은행 앱에서 이 연결로 이체를 완료한 내역이 있나요?')+' 운영진이 확인할 때까지 이 신청의 새 후원 연결을 잠시 멈춥니다.'))
   void run('reportLate',{id:t.id,confirm:true},student?'입금 사실을 운영진에게 알렸어요.':'송금 사실을 운영진에게 알렸어요. 다시 송금하지 마세요.')
 }}>{label}</button>
}

// The donor's ended connections. The amount already belongs to the pool again.
export function LapsedGifts({items,run,canGive}:{items?:TransferTimeout[];run:Run;canGive:boolean}){
 if(!items?.length)return null
 return <>{items.map((t,i)=><article key={t.id} className="box stack transfer-ended" tabIndex={-1} id={'record-'+t.id}>
  <div className="row"><span className="tag off">{t.releasedBy==='exception'?'운영자 예외 해제':'연결 종료'}</span><strong>{won(t.amount)}</strong></div>
  <h3>후원 연결이 종료되었습니다.</h3>
  {!t.lateAt&&<p>{t.releasedBy==='exception'
   ?'송금 여부를 확인하지 못해 운영자가 예외적으로 연결을 해제했어요. 이미 이체했다면 아래에서 알려 주세요.'
   :'이 금액은 다른 후원자와 연결될 수 있어요.'}</p>}
  <p><b>이전에 확인한 계좌로 송금하지 말아 주세요.</b></p>
  <span className="small">연결 {showCode(t.id)}</span>
  {i===0&&canGive&&!openLate(t)&&<a className="btn main" href="#give"><Heart aria-hidden="true"/>다른 후원 참여하기</a>}
  <LateReport t={t} run={run}/>
 </article>)}</>
}

export function PastConnections({r,run}:{r:RecordView;run:Run}){
 const items=r.timeouts
 if(!items?.length)return null
 // Once another donor has taken the share, waiting for one is no longer true.
 const waiting=r.state==='ready'&&(r.remaining||0)>0&&!r.frozen
 return <section className="transfer-past" aria-label="종료된 이전 후원 연결">
  <h4><Info size={18} aria-hidden="true"/>이전 후원 연결이 종료되었어요.</h4>
  {r.needsRematchPayout?null:waiting?<p>교통비 신청은 유지되며 새로운 후원자를 기다리고 있습니다. 다시 신청하지 않아도 돼요.</p>
   :r.frozen?<p>송금 여부를 확인하는 동안 새 후원 연결을 잠시 멈췄어요. 교통비 신청은 그대로 유지돼요.</p>
   :r.state==='ready'&&<p>교통비 신청은 유지되며 새로운 후원자와 연결됐어요. ‘학생 동의 대기’인 연결만 계좌 제공 여부를 선택해 주세요.</p>}
  {items.some(t=>!t.lateAt)&&<p className="small">이전 후원자의 입금을 은행 앱에서 확인한 경우에만 해당 연결을 신고해 주세요.</p>}
  {items.map(t=><div key={t.id} id={'past-'+t.id} tabIndex={-1} className="stack">
   <span className="small">연결 {showCode(t.id)} · {won(t.amount)}</span>
   {t.releasedBy==='exception'&&<p>송금 여부를 확인하지 못해 운영자가 예외적으로 연결을 해제했어요. 이전 후원자에게 다시 송금을 요청하지 마세요.</p>}
   <LateReport t={t} run={run}/>
  </div>)}
 </section>
}

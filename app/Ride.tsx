'use client';
import {useEffect,useState,useCallback,useRef, type FormEvent, type ReactNode} from 'react';
import {CarTaxiFront,ChevronRight,Ticket,CalendarDays,MapPin,Wallet,UserRound,Check,Menu,X,RefreshCw,Bus,ShieldCheck,HandCoins,Upload,Heart,Info,Megaphone,Route} from 'lucide-react';
import {FundingBoard} from './FundingBoard'
import {UrgentNotice} from './UrgentNotice'
import {Inbox} from './Inbox'
import {ReportForm,MyDisputes} from './Dispute'
import {OfferClock, ServerOffset} from './OfferClock'
import {Receipt,readKey,receiptHeaders} from './Receipt'
import {currentLogin,loginHeaders,rememberLogin,forgetLogin,revokeLogin} from './student-session'
import {Scan,type ScanReport} from './Scan'
import {phases,type Phase,empty,states,showCode,won,privacy, type Config,type RideNotice,type Dashboard,type RecordView} from './data';
import {Administration} from './Administration';
import {Taxi,MyTaxi} from './Taxi'
import {Share} from './Share'
import {MailLink,Verify} from './Mail'
export type Run=(action:string,values?:Record<string,unknown>,message?:string,go?:string)=>Promise<any>;
type Screen={data:Dashboard,run:Run}
const nav=[['home','홈'],['verify','학교 메일 인증'],['login','학생 로그인'],['apply','교통비 신청'],['give','후원하기'],['taxi','택시 동행'],['guide','이용 안내'],['me','마이페이지'],['admin','운영 관리']];
const active=['offered','authorized','sent','hold'];
const date=(v:string)=>v?new Date(v+'T00:00:00+09:00').toLocaleDateString('ko-KR',{month:'long',day:'numeric',year:'numeric',weekday:'short',timeZone:'Asia/Seoul'}):'추후 공지';
export const time=(v:number)=>new Date(v).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Seoul'});
const jump=(h:string)=>{location.hash=h;window.scrollTo(0,0)};
export function Field({label,children}:{label:string;children:ReactNode}){return <label className="field"><span>{label}</span>{children}</label>}
export function Agree({children}:{children:ReactNode}){return <label className="agree"><input type="checkbox" name="consent" required/><span>{children}</span></label>}
export function Note({children}:{children:ReactNode}){return <div className="note"><Info size={18}/><div>{children}</div></div>}
function Result({children,link='home',label='홈으로'}:{children:ReactNode,link?:string,label?:string}){return <div className="box blank"><Route size={36}/><p>{children}</p><a className="btn soft" href={'#'+link}>{label}</a></div>}
function Home({data}:{data:Dashboard}){
 const c=data.config,t=data.stats,stage=c.stage as Phase
 const activeTrips=data.taxi.slots.filter(s=>s.state==='open'&&(s.opensAt||0)<=data.serverNow&&(s.closesAt||s.departure)>data.serverNow).length
 const [headline,second]=({pre:['오는 길부터','집에 닿을 때까지'],event:['총회에 오는 길','교통비를 나눠요'],return:['같은 방향이라면','함께 돌아가요'],settle:['학생들의 귀갓길에','힘을 보태 주세요'],closed:['함께해 주셔서','감사합니다']} as const)[stage]
 return <>
 <section className="hero">
 <div className="intro"><div className="kicker">삼육대 행사 교통비 지원 · {phases[stage]}</div>
 <h1>{headline}<br/>{second}</h1>
 <p>삼육대 학생의 왕복 교통비를 함께 나눠요.<br/>회원가입 없이 누구나 후원할 수 있어요.</p></div>
 <div className="friends"><svg viewBox="0 0 440 240" aria-hidden="true"><path d="M12 162C90 -6 210 25 267 34S410 82 424 161" fill="none" stroke="#a7cef2" strokeOpacity=".55" strokeWidth="2.2" strokeDasharray="5 8"/><g fill="#ffda79"><circle cx="12" cy="162" r="5"/><circle cx="424" cy="161" r="5"/><path d="m225 2 3 10 10 3-10 3-3 10-3-10-10-3 10-3zM36 47l2 7 8 2-8 2-2 8-2-8-8-2 8-2zM391 33l2 7 8 2-8 2-2 8-2-8-8-2 8-2z"/></g></svg><img src="/suya.png" alt="수야"/><img src="/suho.png" alt="수호"/></div>
 <div className="actions">
 {stage==='return'?<a href="#taxi" className="btn white"><CarTaxiFront/>택시 동행 찾기</a>:stage==='closed'||stage==='settle'?<a href="#me" className="btn white"><UserRound/>내 참여 내역</a>:stage==='pre'&&data.mail.open&&data.enrollment.state!=='approved'?<a href="#verify" className="btn white"><ShieldCheck/>학생 사전 인증</a>:<a href="#apply" className="btn white"><Ticket/>교통비 신청하기</a>}
 <a href={stage==='closed'?'#guide':'#give'} className="btn gold"><Heart/>{stage==='closed'?'이용 안내':'교통비 후원하기'}</a>
 </div></section>
 <MailLink data={data}/>
 <div className="quick">
 <a href="#taxi"><span className="taxi-icon"><CarTaxiFront/></span><div><strong>{data.taxi.current?'내 택시 동행':'귀갓길 택시 동행'}</strong><p className="small">{data.taxi.current?data.taxi.current.destination+' · '+data.taxi.current.team+'조':activeTrips?'모집 중인 회차 '+activeTrips+'개':data.taxi.slots.length?'권역별 모집 시간 확인하기':'같은 역까지 2~4명이 함께 가요'}</p></div><ChevronRight/></a>
 <Share appKey={c.kakao}/>
 </div>
 <section className="event box"><div className="row"><h2>{c.name}</h2><div className="badges"><span className={'tag '+(!c.accepting?'off':'')}>학생 신청 {c.accepting?'접수 중':'닫힘'}</span><span className={'tag '+(!c.funding?'off':'')}>후원 연결 {c.funding?'진행 중':'닫힘'}</span></div></div>
 <div className="announcement"><Megaphone size={20}/><div>{c.notice||(c.accepting?(c.requireCode?'메일과 학적 확인을 마치거나 현장 코드로 신청하세요.':'로그인 없이 교통비와 영수증을 등록하세요. 개인 조회키는 내역에서 보관할 수 있어요.'):c.funding?'기존에 접수된 신청의 후원 연결만 진행 중입니다.':c.date?'현재 새 신청과 후원 연결은 받지 않습니다. 기존 건은 내역에서 확인하세요.':'행사를 준비하고 있어요. 일정과 접수 안내를 이곳에 공지합니다.')}</div></div>
 <div className="meta">{[[CalendarDays,'총회 날짜',date(c.date)],[MapPin,'장소',c.place||'추후 공지'],[Wallet,'1인 지원 한도',c.cap?won(c.cap):'추후 공지']].map(([Icon,key,value]:any)=><div className="fact" key={key}><i><Icon/></i><div><span>{key}</span><b>{value}</b></div></div>)}</div>
 </section>
 <section className="stats"><div className="row"><h2>교통비 지원 현황</h2><a href="#give" className="link">금액대별 현황 보기 <ChevronRight size={16}/></a></div>
 <div className="counts"><div>후원 가능<b>{t.waiting}건</b></div><div>연결 진행 중<b>{t.progress}건</b></div><div>수령 확인<b>{t.done}건</b></div><div>전달된 교통비<b>{won(t.total)}</b></div></div>
 <p className="small" style={{marginTop:12}}>학생이 실제로 받았다고 확인한 금액만 집계해요. 분할 후원 한 건이 여러 상태에 표시될 수 있어요.</p>
 </section>
 <section className="start"><h2>어떻게 참여하나요?</h2><div className="columns">
 <a href="#apply" className="box"><Bus/><h3>학생으로 신청하기</h3><p>{c.requireCode?'학적 또는 현장 확인 후, ':''}실제 결제한 교통비와 개인 정보를 가린 영수증을 등록하세요.</p></a>
 <a href="#give" className="box"><HandCoins/><h3>교통비 보태기</h3><p>후원 한도를 정하면 운영자가 확인한 신청 중 가장 오래 기다린 한 건과 연결됩니다.</p></a>
 <a href="#me" className="box"><ShieldCheck/><h3>마이페이지에서 확인하기</h3><p>연결과 송금 상태를 확인하세요. 입금이 되지 않았다면 바로 신고할 수 있어요.</p></a>
 </div></section></>
}
function Guide({c}:{c:Config}){
 const qa=[
 ['어떤 비용을 신청할 수 있나요?','행사에 오가며 직접 지불한 버스·지하철·철도·택시 비용을 편도 또는 왕복으로 합산합니다. 개인 신청은 1인 1건입니다. 출발을 확정한 조 대표자만 공동 택시비 1건을 따로 신청할 수 있습니다. 개인·대표 합산 '+(c.cap?'한도는 '+won(c.cap)+'입니다.':'한도는 행사 전에 공지합니다.')+' 무료 탑승, 환불이나 타 지원으로 돌려받은 금액은 제외합니다. 함께 탄 택시는 대표 결제자만 본인이 부담한 만큼 신청합니다.'],
 ['학교 이메일로 미리 인증할 수 있나요?','@syuin.ac.kr 주소로 삼육동행 전용 계정을 만들고, 받은 메일의 확인 링크를 연 뒤 원래 화면으로 돌아오세요. 학교명·학번·학기와 재학 상태가 보이는 증빙을 제출하고 운영자 승인을 받으면 됩니다. 학교 비밀번호는 사용하지 마세요.'],
 c.requireCode?['현장 코드는 어디서 받나요?','행사장에서 운영자에게 학생증을 보여 주고 일회용 코드를 받으세요. 학생증 사진이나 학번은 제출하지 않습니다. 코드 분실이나 반려 후 재신청은 운영자에게 문의하세요.']:['신청할 때 로그인이 필요한가요?','일반 교통비는 로그인이나 현장 코드 없이 신청할 수 있어요. 택시 동행에는 메일과 학적 확인 또는 현장 코드가 필요합니다. 신청 내역은 이 브라우저에 자동 저장되는 개인 조회키로 확인합니다. 학생증 사진과 학번은 제출하지 마세요.'],
 ['택시 동행은 어떻게 참여하나요?','권역이나 역 이름으로 찾고 한국 시간 기준 모집 일정을 확인하세요. 학교 메일과 학적을 확인하거나 현장에서 학생증을 보여 주고 코드를 받으세요. 택시 동행에서 도착지와 시간을 선택하면 같은 회차의 학생 2~4명이 한 조로 연결됩니다. 안내소에서 조와 일행을 확인하고 모두가 동의하면 함께 이동하세요. 동행은 선택이며, 택시 호출이나 교통비 신청은 따로 하셔야 해요.'],
 ['여러 명이 함께 후원할 수 있나요?','분할 후원을 선택하면 남은 교통비 중 입력한 한도까지 한 건에 배정됩니다. 학생은 후원자마다 계좌 제공에 동의하고 실제 입금된 금액을 각각 확인합니다. 미입금 신고가 접수된 신청은 해결될 때까지 새 후원을 연결하지 않습니다.'],
 ['학생이 언제까지 동의해야 하나요?','새 연결은 '+c.responseMinutes+'분 안에 동의해 주세요. 내역에 표시된 마감 시각을 기준으로 미동의 금액만 다시 후원 대기로 돌아갑니다. 기존 신청 순서는 유지되며 후원자는 다시 연결을 요청할 수 있어요. 계좌를 제공한 건은 자동으로 해제되지 않습니다.'],
 ['후원 알림은 어디서 받나요?','참여 후 상단 종 아이콘을 누르면 신청 검토 결과와 후원 진행 상황을 볼 수 있어요. 마감 전 5분 안에 접속하면 동의 임박 알림이 표시됩니다. 브라우저 알림을 직접 켜면 해당 탭을 열어 둔 동안 새 소식을 알려 드려요.'],
 ['후원 응원 글은 누가 볼 수 있나요?','후원 연결을 요청할 때 100자 안으로 남길 수 있어요. 내역에서 연결된 학생과 작성자만 확인할 수 있습니다. 연락처나 계좌, 링크를 적지 마세요.'],
 ['영수증에 무엇을 남겨야 하나요?','날짜, 이용 시간대, 교통수단, 실제 결제액만 남기고 이름·상세 주소·카드 번호와 다른 거래는 가려 주세요. 증빙은 운영자만 검토합니다. 현장 인증 사진은 받지 않습니다.'],
 ['교통비를 언제 받을 수 있나요?','운영자 검토 후 후원자가 연결되면 내역에서 송금 정보를 전달할 수 있어요. 후원자 수와 금액에 따라 지원이 보장되지는 않습니다. 선결제가 어려우면 현장 안내 창구에 먼저 문의하세요.'],
 ['송금은 어떻게 하나요?','후원자는 한 번에 한 건씩 참여합니다. 분할 후원은 내역에 표시된 본인 몫만 보내세요. 학생이 동의하면 계좌가 표시됩니다. 외부 은행 앱에서 받는 분과 금액을 확인하고 한 번만 이체하세요. 이 사이트는 돈을 보관하지 않으며 기부금영수증을 발급하지 않습니다.'],
 ['잘못 보내거나 받지 못했다면요?','마이페이지에서 해당 후원의 송금·수령 문제 신고를 눌러 주세요. 송금을 멈추고 학생과 후원자가 각자 은행 앱에서 확인한 결과를 답하면 운영자가 검토합니다. 송금액이 다르거나 중복 입금 등 문제가 남아 있으면 아직 문제가 있어요를 선택하세요.'],
 ['이미 접수된 영수증이라고 나와요.','같은 사진은 개인 교통비와 조별 택시비에 한 번만 사용할 수 있습니다. 마이페이지의 신청 내역과 중복 첨부 여부를 확인하세요. 본인이 신청하지 않았다면 사진을 다시 편집해 올리지 말고 운영 문의처로 연락해 주세요.'],
 ['내역은 어디서 다시 볼 수 있나요?','학교 이메일로 로그인하면 다른 기기에서도 마이페이지에 교통비 신청, 택시 합승, 후원 내역이 표시돼요. 비회원 내역은 따로 관리합니다. 같은 브라우저에서 로그아웃한 상태로 마이페이지를 열거나 보관한 개인 조회키로 복원하세요. 조회키는 절대 공유하지 마세요.'],
 ['내 정보는 어떻게 관리되나요?',privacy+' 후원자 표시명은 본인이 입력한 정보로, 실명 인증을 거치지 않습니다. 금액과 처리 현황은 합계만 공개합니다.']
 ];
 return <div className="box guide">{qa.map(([title,desc],i)=><details key={title} open={i===0}><summary>{title}</summary><p>{desc}</p></details>)}<Note>운영 문의　{c.contact||'행사 전 공지 예정'}</Note></div>
}
export async function photo(file:File){
 if(file.size>14*1024*1024)throw Error('사진 한 장은 14MB 이하로 선택하세요.')
 const img=await createImageBitmap(file).catch(()=>{throw Error('사진을 열 수 없습니다. JPG 또는 PNG로 다시 선택하세요.')})
 const scale=Math.min(1,1600/Math.max(img.width,img.height)),cv=document.createElement('canvas');
 cv.width=Math.round(img.width*scale);cv.height=Math.round(img.height*scale)
 const ctx=cv.getContext('2d')!;ctx.fillStyle='white';ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(img,0,0,cv.width,cv.height);img.close()
 const data=cv.toDataURL('image/jpeg',.82)
 if(data.length>=2200000)throw Error('영수증 부분만 잘라 다시 첨부해 주세요.')
 return data
}
function Apply({data:d,run}:Screen){
 const [inbound,setIn]=useState(''),[outbound,setOut]=useState(''),[pics,setPics]=useState<string[]>([]),[processing,process]=useState(false),[message,msg]=useState('')
 const c=d.config,bill=d.taxi.settlement,approved=d.enrollment.state==='approved'
 const [scan,setScan]=useState<ScanReport[]>([]),[reading,setReading]=useState(false)
 const claims=d.mine.filter(r=>!['rejected','cancelled'].includes(r.state))
 const left=Math.max(0,c.cap-claims.reduce((a,r)=>a+(r.state==='partial'?r.received||0:r.amount),0))
 const canGroup=!!bill?.leader&&!claims.some(r=>r.settlement===bill.id)
 const canSelf=!claims.some(r=>!r.settlement)
 const [kind,setKind]=useState(canGroup?'taxi':'self')
 const group=canGroup&&kind==='taxi',sum=(group?0:Number(inbound))+Number(outbound),amount=Math.min(left,sum)
 const switchKind=(k:string)=>{setKind(k);setPics([]);setIn('');setOut('');msg('')}
 if(!canSelf&&!canGroup||!left&&claims.length)return <Result link="me" label="내 신청 확인">신청을 이미 접수했거나 지원 한도를 모두 사용했습니다.</Result>
 if(!c.accepting)return <><MailLink data={d}/><Result link="guide" label="신청 기준 보기">현재 신청 기간이 아닙니다. 행사 안내를 확인해 주세요.</Result></>
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const form=new FormData(e.currentTarget)
  if(reading||!pics.length||!amount){msg('교통비와 증빙을 확인해 주세요.');return}
  run('apply',{inbound:group?0:Number(inbound),outbound:Number(outbound),settlement:group?bill?.id:'',scan,photos:pics,code:form.get('code'),configRev:c.rev,consent:form.has('consent')},'교통비 신청을 접수했습니다.','me')
 }
 return <form className="box stack" onSubmit={submit}>
 <h2>{c.name}</h2>
 {canGroup&&canSelf&&<div className="tabs dual"><button type="button" aria-pressed={!group} onClick={()=>switchKind('self')}>개인 교통비</button><button type="button" aria-pressed={group} onClick={()=>switchKind('taxi')}>조별 택시비</button></div>}
 <Note>{date(c.date)} · {c.place}<br/>{group?'대표 정산 '+showCode(bill!.id)+' · '+bill!.destination+'까지 함께 탄 택시의 실부담액과 영수증 한 장을 등록하세요.':'개인의 왕복 실부담액을 한 번에 신청하세요. 공동 택시비는 제외합니다. 조별 택시비는 출발을 확정한 조 대표만 별도로 신청할 수 있어요.'}</Note>
 {approved?<p className="success"><ShieldCheck/>학교 메일과 학적 확인 완료</p>:d.mail.open&&!d.taxi.verified&&<MailLink data={d}/>}
 {!!c.requireCode&&!approved&&!group&&d.taxi.verified&&!d.mine.some(r=>r.verifiedCode&&!r.settlement)&&<p className="success"><ShieldCheck/>동행에 사용한 현장 코드로 신청합니다.</p>}
 {!!c.requireCode&&!approved&&!group&&(!d.taxi.verified||d.mine.some(r=>r.verifiedCode&&!r.settlement))&&<Field label="현장 일회용 코드"><input name="code" placeholder="현장에서 받은 12자리 코드" required autoComplete="off" maxLength={20}/></Field>}
 <div className={group?'':'pair'}>{!group&&<Field label="오는 길 (원)"><input type="number" value={inbound} onChange={e=>setIn(e.target.value)} min="0" max="1000000" placeholder="0" inputMode="numeric"/></Field>}
 <Field label={group?'공동 택시비 실부담액 (원)':'귀갓길 (원)'}><input type="number" value={outbound} onChange={e=>setOut(e.target.value)} min="0" max="1000000" placeholder="0" inputMode="numeric"/></Field></div>
 <div className="total"><div>신청 가능액<small>남은 한도 {won(left)}</small></div><strong>{won(amount)}</strong></div>
 <Field label={group?'공동 택시 영수증 한 장':'가린 영수증 사진 (최대 2장)'}><span className="muted">날짜·시간대·교통수단·결제액만 남기고 주소와 카드번호는 가리세요.</span>
 <span className="upload"><Upload/>{processing?'처리 중…':'사진 선택'}<input type="file" multiple={!group} accept="image/jpeg,image/png,image/webp" disabled={processing} onChange={async e=>{
 const f=Array.from(e.target.files||[]);e.target.value='';if(!f.length)return
 if(f.length+pics.length>(group?1:2)){msg(group?'대표 영수증은 한 장만 등록하세요.':'사진은 2장까지 등록할 수 있어요.');return}
 process(true);msg('');try{
  const next=[...pics,...await Promise.all(f.map(photo))]
  if(new Set(next).size!==next.length){msg('같은 영수증 사진은 한 번만 첨부해 주세요.');return}
  setPics(next)
 }catch(err){msg((err as Error).message)}finally{process(false)}
 }}/></span></Field>
 {pics.length>0&&<div className="pair">{pics.map((p,i)=><div key={i} className="preview"><img src={p} alt={'영수증 '+(i+1)}/><button type="button" onClick={()=>setPics(pics.filter((_,n)=>n!==i))}>삭제</button></div>)}</div>}
 <p className="small">같은 사진은 한 번만 접수됩니다. 함께 탄 택시비는 조 대표만 신청하고, 개인 영수증과 중복되지 않게 해 주세요.</p>
 <Scan photos={pics} amount={sum} onChange={(list,pending)=>{setScan(list);setReading(pending)}}/>
 <details><summary>개인정보 수집 및 처리 안내</summary><p>{privacy}</p></details>
 <Agree>{d.mail.verified?'개인정보 수집·이용과 계정에 신청 기록을 저장하는 데 동의합니다.':'개인정보 수집·이용과 이 브라우저에 개인 조회키를 저장하는 데 동의합니다.'} 본인 실부담액만 신청하며 후원 연결이 보장되지 않음을 확인했습니다.</Agree>
 {message&&<p role="alert" className="error">{message}</p>}
 <button disabled={processing||reading} className="btn main">교통비 신청 제출</button></form>
}
function Give({data:d,run}:Screen){
 const [max,setMax]=useState(''),[split,divide]=useState(false);
 if(d.giving.some(t=>active.includes(t.state)))return <Result link="me" label="연결 내역 확인">현재 진행 중인 후원이 있습니다.</Result>
 if(!d.config.funding||!d.stats.waiting)return <Result link="guide" label="후원 방법 보기">{d.config.funding?'대기 중인 신청이 없습니다.':'현재 후원 연결을 받고 있지 않습니다.'}</Result>
 return <form className="box stack" onSubmit={e=>{e.preventDefault();run('match',{configRev:d.config.rev,max:Number(max),split,sender:new FormData(e.currentTarget).get('sender'),cheer:new FormData(e.currentTarget).get('cheer'),consent:true},'신청 한 건과 연결했습니다. 학생의 동의를 기다려 주세요.','me')}}>
 <div><h2>얼마까지 보탤 수 있나요?</h2><p>본인 신청을 제외하고, 선택한 조건에서 가장 오래 기다린 한 건을 연결합니다. 자동으로 돈이 이체되지 않습니다.</p></div>
 <div className="tabs dual"><button type="button" aria-pressed={!split} onClick={()=>divide(false)}>잔액 전액 후원</button><button type="button" aria-pressed={split} onClick={()=>divide(true)}>분할 후원</button></div>
 <Note>{split?'한 신청에 여러 후원자가 참여할 수 있어요. 최소 입력액은 1,000원이며, 남은 금액이 작으면 그 금액만 연결됩니다. 내역에 표시된 본인 몫만 송금하세요.':'한도 안에서 신청 한 건의 남은 교통비 전액을 맡습니다.'}</Note>
 <div className="pills">{[5000,10000,20000,50000].map(v=><button key={v} aria-pressed={+max===v} type="button" onClick={()=>setMax(String(v))}>{won(v)}</button>)}</div>
 <Field label="후원 가능 한도 (원)"><input min={split?1000:1} max={1000000} type="number" inputMode="numeric" required placeholder="직접 입력" value={max} onChange={e=>setMax(e.target.value)}/></Field>
 <Field label="입금자 표시명"><input name="sender" required minLength={2} maxLength={12} placeholder="학생에게 표시될 이름 또는 별명 (2~12자)"/></Field>
 <Field label="학생에게 보내는 응원 (선택)"><input name="cheer" maxLength={100} placeholder="오늘도 고생했어요. 조심히 들어가요!"/><span className="muted">100자 이내로 작성하세요. 연결된 학생의 내역에 전달됩니다. 연락처·계좌·링크는 적지 마세요.</span></Field>
 <Note>학생이 {d.config.responseMinutes}분 안에 동의하지 않으면 이 연결이 해제돼요. 동의 후에는 자동 해제되지 않습니다. 상단 종 아이콘에서 진행 상황을 확인하세요.<br/> 학생이 동의하면 안내된 계좌로 은행 앱에서 한 번만 이체해 주세요. 받는 분 통장에 표시할 이름은 위와 같이 맞춰 주세요.</Note>
 <details><summary>개인정보 처리 안내</summary><p>{privacy}</p></details>
 <Agree>{d.mail.verified?'개인정보 처리와 학생 계정에 후원 내역을 저장하는 데 동의합니다. 비회원으로 후원하려면 먼저 로그아웃하세요.':'비회원 후원 내역 관리를 위한 개인정보 처리와 이 브라우저에 개인 조회키를 저장하는 데 동의합니다.'}</Agree>
 <Agree>연결된 학생 한 명에게 입금 확인을 위해 처리 종료 시까지 표시명을 제공하는 데 동의합니다. 동의하지 않으면 연결할 수 없습니다.</Agree>
 <button className="btn main">후원 연결 요청</button></form>
}
export function RecordHead({r}:{r:RecordView}){
 return <><div className="row"><span className={'tag '+r.state}>{r.state==='ready'&&r.parts?.length?'후원 진행 중':states[r.state]}</span><span className="small">{time(r.created)} 접수</span></div>
 <div className="row"><h3 className="id">{showCode(r.id)}</h3><strong className="amount">{won(r.amount)}</strong></div>
 {r.settlement&&<p className="small">조별 택시비 · {showCode(r.settlement)}</p>}
 {r.parent&&<p className="small">신청 {showCode(r.parent)} · 전체 {won(r.fullAmount||r.amount)} 중 이번 후원 {won(r.amount)}</p>}
 {r.inbound!==undefined&&<div className="muted">오는 길 {won(r.inbound)} · 귀갓길 {won(r.outbound||0)}</div>}{r.note&&<p className="reason">처리 메모　{r.note}</p>}</>
}
function Card({r,run,student}:{r:RecordView,run:Run,student:boolean}){
 const openDisputes=()=>{const el=document.getElementById('my-disputes');el?.focus({preventScroll:true});el?.scrollIntoView({block:'start'})}
 const act=(action:string,options={},msg='처리했습니다.')=>run(action,{id:r.id,rev:r.rev,...options},msg);
 const press=(a:string,label:string,confirm:string,soft=false)=><button className={'btn '+(soft?'soft':'main')} onClick={()=>{if(window.confirm(confirm))act(a)}}>{label}</button>
 const s=r.state;
 return <article className="box stack" tabIndex={-1} id={'record-'+r.id}><RecordHead r={r}/>
 {r.cheer&&<div className="cheer"><b><Heart size={17} fill="currentColor"/>{student?'후원자가 보낸 응원':'내가 보낸 응원'}</b><p>{r.cheer}</p></div>}
 {s==='pending'&&<p>운영자가 증빙을 확인하고 있어요.</p>}
 {s==='ready'&&!r.parts?.length&&<p>후원자를 기다리고 있어요. 연결되면 여기서 동의를 결정할 수 있어요.</p>}
 {!!r.parts?.length&&<>
 <div className="bank"><b>수령 {won(r.received||0)} / {won(r.amount)}</b>{s==='ready'&&<span>{r.parts.some(p=>p.state==='hold')?'문제 확인 중 · 추가 연결 중지':'새 후원 가능액 '+won(r.remaining||0)}</span>}</div>
 {s==='ready'&&<p className="small">후원자마다 계좌 제공을 결정하고, 실제 입금된 금액을 각각 확인하세요.</p>}
 {r.parts.map(p=><Card key={p.id} r={p} run={run} student={student}/>)}</>}
 {s==='partial'&&<p>추가 후원을 종료하고 실제 수령한 금액만 집계했습니다.</p>}
 {s==='offered'&&<OfferClock expiresAt={r.expiresAt||0}>
 {r.paused?<Note>같은 신청에 확인할 문제가 있어 계좌 전달을 잠시 멈췄어요. 송금하지 마세요. 동의 기한이 지나면 이 연결은 해제됩니다.</Note>:student?<form className="stack" onSubmit={e=>{e.preventDefault(); const f=new FormData(e.currentTarget);act('accept',{bank:f.get('bank'),holder:f.get('holder'),account:f.get('account'),consent:true},'송금 정보를 전달했습니다.')}}>
 <Note>후원자 표시명　{r.sender}<br/>후원자가 직접 적은 별명으로 신원이 확인되지 않았습니다. 계좌 정보가 상대방에게 보이므로 동의 여부를 신중히 선택해 주세요.</Note>
 <div className="pair"><Field label="은행"><input name="bank" maxLength={24} required/></Field><Field label="예금주"><input required name="holder" maxLength={32}/></Field></div>
 <Field label="본인 계좌번호"><input name="account" inputMode="numeric" required autoComplete="off" pattern="[0-9]{7,20}" placeholder="숫자만 입력"/></Field>
 <Agree>위 후원자 1명에게 교통비 1회 송금을 위해 은행·예금주·계좌번호를 송금 처리 시까지 제공하는 데 동의합니다. 거부하면 이번 연결을 진행할 수 없습니다.</Agree>
 <button className="btn main">동의하고 송금 정보 전달</button></form>:<p>학생이 동의하면 이 화면에 송금 정보가 표시됩니다. 아직 이체하지 마세요.</p>}
 {press('release',student?'이번 연결 거절':'연결 취소','연결을 취소하고 신청을 후원 대기로 돌릴까요?',true)}
 </OfferClock>}
 {(s==='authorized'||s==='sent')&&<p className="small">계좌가 제공돼 자동 해제되지 않는 건이에요. 송금이나 수령에 문제가 있으면 아래에서 신고해 주세요.</p>}
 {s==='authorized'&&!student&&<>
 {r.paused?<Note>추가 확인 중이라 계좌 조회를 잠시 중지했습니다. 이체를 멈추고 이미 이체가 끝난 경우에만 송금 사실을 알려 주세요.</Note>:<>
 <Payment r={r} run={run}/>
 <Note>은행 앱에서 예금주와 금액을 확인하고 한 번만 보내세요. 송금 목적 외 사용이나 보관은 금지됩니다. 이미 이체했다면 다시 송금하지 마세요.</Note></>}
 {press('send','보냈어요','은행 앱에서 이체를 완료했나요? 이 버튼은 송금 사실만 알립니다.')}</>}
 {(s==='sent'||s==='authorized')&&student&&<>
 <Note>입금자 표시명　{r.sender}<br/>{s==='authorized'?'후원자가 아직 송금을 알리지 않았습니다. ':'후원자가 송금을 알렸습니다. '}은행 앱에서 전액 입금을 직접 확인한 다음에만 완료해 주세요.</Note>
 {press('receive','전액 받았어요',won(r.amount)+' 입금을 확인했나요? 수령을 확정하면 지원이 종료됩니다.')}</>}
 {s==='sent'&&!student&&<p>학생이 실제 입금을 확인하는 중입니다. 추가 송금하지 마세요.</p>}
 {s==='hold'&&<><Note>이 연결은 신고가 접수돼 보류 중입니다. 다시 송금하지 말고 거래 내역을 확인한 뒤 답변해 주세요.</Note><button className="btn soft" type="button" onClick={openDisputes}>신고 확인 및 답변</button></>}
 {(s==='pending'||s==='ready'&&!r.parts?.length)&&press('cancel','신청 취소',r.verifiedCode&&!r.byMail&&!r.settlement?'사용한 코드는 다시 쓸 수 없습니다. 취소할까요?':'이 신청을 취소할까요?',true)}
 {(s==='sent'||s==='authorized')&&<ReportForm r={r} run={run}/>}
 {s==='done'&&<p className="success"><Check/>학생이 수령을 확인했습니다.</p>}
 {s==='rejected'&&<p>{r.verifiedCode&&!r.byMail&&!r.settlement?'문의처에 연락해 새 코드를 받은 뒤 다시 신청할 수 있습니다.':'반려 사유를 확인하고 접수 기간 안에 다시 신청해 주세요.'}</p>}
 </article>
}
function Payment({r,run}:{r:RecordView,run:Run}){
 const [pay,setPay]=useState<{bank:string,account:string,holder:string}>()
 useEffect(()=>{if(!pay)return;const timer=setTimeout(()=>setPay(undefined),60000);return()=>clearTimeout(timer)},[pay])
 if(!pay)return <button className="btn soft" onClick={async()=>{const j=await run('reveal',{id:r.id,rev:r.rev},'');if(j?.account)setPay(j)}}>송금 정보 보기</button>
 return <div className="bank"><span>받는 분　{pay.bank} · {pay.holder}</span><b>{pay.account}</b><button className="link" onClick={()=>setPay(undefined)}>계좌 숨기기</button></div>
}
function History({data:d,run,focus}:Screen&{focus?:RideNotice}){
 const signed=d.mail.verified,trip=d.taxi.current,settled=d.taxi.settlement
 const hasData=!!(d.inbox.length||d.mine.length||d.giving.length||d.taxi.verified||trip||settled)
 const initial=d.giving.some(r=>active.includes(r.state))?'sponsor':trip?'taxi':d.mine.length?'apply':settled?'taxi':d.giving.length?'sponsor':'apply'
 const [tab,choose]=useState(initial)
 const target=focus?.role==='student'&&(!focus.ref.startsWith('P')||['expired','released','resolved'].includes(focus.kind))?'apply':'sponsor'
 useEffect(()=>{
  if(!focus)return
  choose(target)
  const timer=setTimeout(()=>{
   const dispute=['reported','reviewing','answered','resolved'].includes(focus.kind)?document.getElementById('my-disputes'):null
   const card=dispute||document.getElementById('record-'+focus.ref)
   card?.focus({preventScroll:true});card?.scrollIntoView({block:'start'})
  },80)
  return()=>clearTimeout(timer)
 },[focus,target])
 const claims=d.mine.filter(r=>!['cancelled','rejected'].includes(r.state))
 const received=claims.reduce((n,r)=>n+(r.received||0),0)
 const total=claims.reduce((n,r)=>n+r.amount,0)
 const incoming=d.mine.flatMap(r=>r.parts?.length?r.parts:active.includes(r.state)||r.state==='done'?[r]:[])
 const verified=d.enrollment.state==='approved'
 const label=({approved:'재학 확인 완료',pending:'학적 검토 중',rejected:'증빙 보완 필요',none:'학적 증빙 필요'})[d.enrollment.state]
 const list=(rows:RecordView[],student:boolean)=>rows.map(r=><Card key={r.id} r={r} run={run} student={student}/>)
 const missing=focus&&![...d.mine,...d.giving,...incoming].some(r=>r.id===focus.ref)
 const ended=missing&&<Note>{showCode(focus.ref)} · {won(focus.amount)} 연결은 종료됐어요. {focus.role==='donor'?<>이 건으로는 송금하지 마세요. <a className="link" href="#give">다시 후원하기</a></>:'교통비 신청에서 현재 잔액을 확인하세요.'}</Note>
 if(!signed)return <div className="stack">
  <MyDisputes data={d} run={run}/>
  {d.mail.apiKey&&<section className="box stack join-account">
   <h2><UserRound size={20}/> 학생 계정</h2>
   <p>{d.mail.legacyKey?'이전에 학교 메일로 인증한 내역은 같은 계정으로 로그인해 주세요.':'학교 계정으로 로그인하면 다른 기기에서도 신청과 합승, 후원 내역을 볼 수 있어요.'}</p>
   <div className="account-actions"><a className="btn main" href="#login">학생 로그인</a>{d.mail.open&&<a className="btn soft" href="#verify">처음 가입하기</a>}</div>
  </section>}
  <h2>비회원 참여 내역</h2>
  {ended}
  {!ended&&!d.giving.length&&d.inbox.some(n=>n.role==='donor')&&<section className="box stack"><p>진행 중인 후원이 없습니다. 종료된 연결은 상단 알림함에서 확인할 수 있어요.</p><a className="btn soft" href="#give">다시 후원하기</a></section>}
  {!hasData?<section className="box stack"><p>이 브라우저에 비회원 내역이 없어요. 후원은 가입 없이 참여할 수 있습니다.</p><a href="#give" className="btn soft">후원하기</a></section>:
   <><MyTaxi data={d} run={run}/>
   {d.taxi.verified&&!trip&&!settled&&<section className="box stack"><p className="success"><ShieldCheck/>현장 코드 확인 완료</p><a className="btn soft" href="#taxi">택시 동행 보기</a></section>}
   {d.mine.length>0&&<section className="stack"><h2>내 교통비 신청</h2>{list(d.mine,true)}</section>}
   {d.giving.length>0&&<section className="stack"><h2>내 후원</h2>{list(d.giving,false)}</section>}</>}
  <Receipt hasData={hasData}/>
 </div>
 return <div className="stack account-page">
  <section className="account-summary">
   <div className="row"><div><span className="account-label"><ShieldCheck size={17}/>학교 메일 인증 완료</span><h2>{currentLogin()?.masked||'학생 계정'}</h2></div>
   <button className="account-exit" type="button" onClick={()=>run('studentLogout')}>로그아웃</button></div>
   <div className="account-totals"><div><span>신청액</span><b>{won(total)}</b></div><div><span>수령 확인</span><b>{won(received)}</b></div></div>
   <a href="#verify">{label}{!verified&&d.enrollment.state!=='pending'?' · 증빙 제출하기':''}<ChevronRight size={16}/></a>
  </section>
  <MyDisputes data={d} run={run}/>
  <div className="account-tabs" role="group" aria-label="내역 선택">
   {([['apply','교통비 신청',d.mine.length],['taxi','택시 합승',trip||settled?1:0],['sponsor','후원 내역',incoming.length+d.giving.length]] as const).map(([id,title,n])=>
    <button key={id} type="button" aria-pressed={tab===id} onClick={()=>choose(id)}>{title}{n>0&&<span aria-hidden="true">{n}</span>}</button>)}
  </div>
  {tab===target&&ended}
  {tab==='apply'&&<section className="stack">
   <div className="row"><h2>내 교통비 신청</h2>{!!d.config.accepting&&d.mine.length>0&&<a className="link" href="#apply">추가 신청</a>}</div>
   {d.mine.length?list(d.mine,true):<Result link={d.config.accepting?'apply':'home'} label={d.config.accepting?'교통비 신청하기':'행사 안내 보기'}>아직 신청한 교통비가 없어요.</Result>}
  </section>}
  {tab==='taxi'&&(trip||settled?<MyTaxi data={d} run={run}/>:<Result link="taxi" label="택시 동행 찾기">참여 중이거나 출발이 확정된 택시가 없어요.</Result>)}
  {tab==='sponsor'&&<>
   <section className="stack"><h2>내게 연결된 후원</h2>{incoming.length?list(incoming,true):<p className="box">아직 연결된 후원이 없어요. 승인된 신청에 후원자가 연결되면 여기에 표시됩니다.</p>}</section>
   <section className="stack"><h2>내가 보낸 후원</h2>{d.giving.length?list(d.giving,false):<Result link="give" label="후원하기">이 계정으로 참여한 후원이 없어요.</Result>}</section>
  </>}
  <p className="small">로그인은 이 탭에서 최대 12시간 유지됩니다. 공용 기기에서는 사용 후 로그아웃하세요. 비회원으로 참여한 내역은 로그아웃한 뒤 해당 브라우저나 개인 조회키로 확인할 수 있어요.</p>
 </div>
}
export default function Ride({consolePage=false,logout}:{consolePage?:boolean,logout?:string}){
 const [d,set]=useState(empty), [page,view]=useState('home'),[menu,toggle]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,fail]=useState(''),[notice,notify]=useState('');
 const [focus,setFocus]=useState<RideNotice>()
 const [offset,setOffset]=useState(0)
 const lock=useRef(false),counter=useRef(0)
 const resetAccount=useCallback((message:string,expired:boolean)=>{
  ++counter.current
  forgetLogin();setFocus(undefined)
  set(empty);setLoading(false);toggle(false);fail('');notify(message)
  const target=expired?'login':'me'
  view(target)
  jump(target)
 },[])
 const sync=useCallback(async()=>{
  const i=++counter.current
  const login=consolePage?null:currentLogin()
  try{
   const headers:Record<string,string>=consolePage?{'x-ride-console':'1'}:login?loginHeaders(login):receiptHeaders(readKey())
   const res=await fetch('/api',{cache:'no-store',headers})
   if(i!==counter.current)return
   if(login&&res.status===401){resetAccount('로그인이 만료되었습니다. 다시 로그인해 주세요.',true);return}
   if(!res.ok)throw Error()
   const j=await res.json() as Dashboard
   if(i!==counter.current)return
   if(login&&!j.mail.verified){resetAccount('학생 계정을 다시 확인해 주세요.',true);return}
   setOffset(j.serverNow-Date.now());set(j);setLoading(false)
  }catch{if(i===counter.current)fail('정보를 가져오지 못했습니다. 잠시 후 새로고침해 주세요.')}
 },[consolePage,resetAccount])
 useEffect(()=>{
  const go=()=>{if(!consolePage&&location.hash==='#admin'){location.replace('/admin');return}if(location.hash!=='#me')setFocus(undefined);view(consolePage?'admin':location.hash.slice(1)||'home');toggle(false);fail('');window.scrollTo(0,0);sync()}
  const resume=()=>{if(!document.hidden&&!lock.current)sync()}
  const restored=(e:PageTransitionEvent)=>{if(e.persisted&&!consolePage)location.reload()}
  document.addEventListener('visibilitychange',resume)
  const changed=(event:StorageEvent)=>{if(!consolePage&&!currentLogin()&&(!event.key||event.key==='samyook.receipt.v1'))location.reload()}
  go();window.addEventListener('hashchange',go);window.addEventListener('storage',changed);window.addEventListener('pageshow',restored)
  const timer=setInterval(()=>{if((consolePage||!document.hidden||currentLogin()||readKey())&&!lock.current)sync()},consolePage?5000:15000)
  return ()=>{clearInterval(timer);window.removeEventListener('hashchange',go);window.removeEventListener('storage',changed);window.removeEventListener('pageshow',restored);document.removeEventListener('visibilitychange',resume)}
 },[sync,consolePage])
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
  const timer=setTimeout(()=>{resetAccount('로그인 시간이 만료되었습니다. 다시 로그인해 주세요.',true);sync()},Math.max(0,(login?.expiresAt||0)-Date.now()))
  return()=>clearTimeout(timer)
 },[d.mail.verified,consolePage,resetAccount,sync])
 useEffect(()=>{if(notice){const timer=setTimeout(()=>notify(''),5000);return()=>clearTimeout(timer)}},[notice])
 const run:Run=async(action,values={},message='저장했습니다.',go)=>{
 if(lock.current)return;lock.current=true;setBusy(true);fail('');notify('')
 try{
  const login=consolePage?null:currentLogin()
  if(action==='studentLogout'){
   resetAccount('로그아웃했습니다.',false)
   await sync()
   if(login)try{const res=await revokeLogin(login);if(!res.ok)throw Error()}catch{
     fail('이 탭에서 로그아웃했습니다. 서버에 연결할 수 없어 세션 종료를 확인하지 못했습니다.')
   }
   return
  }
  let headers:Record<string,string>={}
  if(!consolePage&&action!=='mailConfirm'){
   if(d.mail.verified&&!login){resetAccount('다시 로그인해 주세요.',true);await sync();return}
   try{headers=login?loginHeaders(login):receiptHeaders(readKey(['apply','match','taxiJoin'].includes(action),d.mail.legacyKey))}
   catch(e){fail((e as Error).message);return}
  }
  const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json','X-Ride':'1',...headers},body:JSON.stringify({...values,action})})
  const j=await res.json() as {error?:string;codes?:string[];id?:string;session?:string;expiresAt?:number;masked?:string}
  if(!res.ok){fail(j.error||'요청을 처리하지 못했습니다.');await sync();return}
  if(action==='mailConfirm'){
   if(!j.session||!j.expiresAt||!j.masked)throw Error()
   const issued={session:j.session,expiresAt:j.expiresAt,masked:j.masked}
   try{rememberLogin(issued)}catch(e){await revokeLogin(issued).catch(()=>{});fail((e as Error).message);return}
   ++counter.current;setFocus(undefined);set(empty);setLoading(true)
  }
  await sync();notify(message);if(go)jump(go);return j
 }catch{fail('통신이 원활하지 않습니다. 다시 진행하기 전에 내역을 확인해 주세요.')}
 finally{lock.current=false;setBusy(false)}
 }
 const props={data:d,run},title=nav.find(([id])=>page===id)?.[1]||'홈'
 return <>
 <header><div className="wrap bar"><a className="brand" href="/#home" onClick={()=>toggle(false)}><img src="/syu.png" alt="삼육대학교" width="40" height="40"/>삼육동행</a><span className="badge">비공식 · 자율 운영</span>
 <nav className={menu?'shown':''}>{nav.slice(1).filter(([k])=>k!=='me'&&k!=='verify'&&k!=='login'&&(k!=='admin'||d.admin)).map(([k,label])=><a key={k} href={k==='admin'?'/admin':'/#'+k} onClick={()=>toggle(false)} aria-current={page===k?'page':undefined}>{label}</a>)}</nav>
 {!consolePage&&!d.mail.verified&&d.mail.apiKey&&<a className="signin-link" href="/#login" onClick={()=>toggle(false)}>로그인</a>}
 {!consolePage&&(d.mail.verified||!!(d.mine.length||d.giving.length||d.inbox.length))&&<Inbox {...props} onOpenRecord={n=>{setFocus({...n});toggle(false);jump('me')}}/>}
 <a className="personal" href="/#me" onClick={()=>toggle(false)}><UserRound/>마이페이지{(d.taxi.current||[...d.mine,...d.giving].some(r=>(active.includes(r.state)||r.parts?.some(p=>active.includes(p.state)))))&&<i/>}</a>
 <button className="hamburger" aria-label="메뉴" aria-expanded={menu} onClick={()=>toggle(!menu)}>{menu?<X/>:<Menu/>}</button></div></header>
 <main className="wrap">
 {!consolePage&&!loading&&<UrgentNotice config={d.config}/>}
 {(error||notice)&&<div role="alert" className={'toast '+(error?'alert':'')}>{error||notice}<button onClick={()=>{fail('');notify('')}} aria-label="닫기"><X/></button></div>}
 {loading?<div className="blank"><p>행사 정보를 불러오는 중입니다.</p><button className="link" onClick={()=>sync()}>다시 불러오기</button></div>:title==='홈'?<Home data={d}/>:<div className={'inner '+(page==='admin'?'wide':'')}>
 <div className="row heading"><h1>{title}</h1><button className="refresh" onClick={()=>{fail('');sync()}}><RefreshCw/>새로고침</button></div>
 <fieldset disabled={busy}>{page==='verify'||page==='login'?<Verify {...props} login={page==='login'}/>:page==='guide'?<Guide c={d.config}/>:page==='admin'?(d.admin&&consolePage?<Administration {...props}/>:<Result>운영자 계정으로만 접근할 수 있습니다.</Result>):page==='apply'?<Apply {...props}/>:page==='give'?<div className="stack"><FundingBoard data={d}/><Give {...props}/></div>:page==='taxi'?<Taxi {...props}/>:<ServerOffset.Provider value={offset}><History {...props} focus={focus}/></ServerOffset.Provider>}</fieldset>
 {busy&&<div className="working" role="status">처리 중입니다…</div>}</div>}
 </main>
 <footer><div className="wrap row"><div><b>삼육동행</b><p>학생·동문·시민이 자율 운영하는 비공식 서비스입니다.</p>{d.config.contact&&<p>운영 문의　{d.config.contact}</p>}<p className="credit"><a href="https://www.syu.ac.kr/about-sahmyook/symbols-ui/logo-ui/" target="_blank" rel="noreferrer">마크</a> · <a href="https://www.syu.ac.kr/about-sahmyook/symbols-ui/character/" target="_blank" rel="noreferrer">수야·수호</a> © 삼육대학교</p></div><div className="links"><a href="/#guide">이용 및 개인정보 안내</a>{d.admin&&<a href="/admin">운영 관리</a>}{consolePage&&logout&&<a href={logout} target="_top">운영자 로그아웃</a>}</div></div></footer>
 </>
}

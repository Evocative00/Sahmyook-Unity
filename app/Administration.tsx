'use client';
import {useState,type FormEvent} from 'react';
import {UrgentField} from './UrgentNotice'
import {MailManager} from './Mail'
import {TaxiManager} from './Taxi'
import {Alerts,matchStatus} from './Alerts'
import './operations.css'
import {OperationsHome} from './OperationsHome'
import {Settlement} from './Settlement'
import {ledger,totals,matchesId} from './ledger'
import {EnrollmentReview} from './Enrollment'
import {siteUrl,phases,states,won,showCode,type Dashboard,type Config,type RecordView} from './data';
import {type Run,Field,Note,RecordHead} from './Ride';

function Settings({cfg,run}:{cfg:Config;run:Run}){
 function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const f=new FormData(e.currentTarget);
  run('save',{...Object.fromEntries(f.entries()),rev:cfg.rev,cap:Number(f.get('cap')),responseMinutes:Number(f.get('responseMinutes')),accepting:Number(f.has('accepting')),funding:Number(f.has('funding')),requireCode:Number(f.has('requireCode'))},'행사 정보를 저장했습니다.')
 }
 return <form onSubmit={save} className="box stack">
 <h2>행사 설정</h2>
 <Field label="현재 행사 단계"><select name="stage" defaultValue={cfg.stage}>{Object.entries(phases).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select><span className="muted">홈의 제목과 주요 버튼을 바꿉니다. 신청·후원·동행·학생 인증은 각각 직접 열고 닫으세요.</span></Field>
 <Field label="행사명"><input required maxLength={70} name="name" defaultValue={cfg.name}/></Field>
 <Field label="첫 화면 공지 (선택)"><input name="notice" maxLength={240} defaultValue={cfg.notice} placeholder="신청 일정, 현장 코드 배부 장소, 마감 안내 등"/></Field>
 <UrgentField value={cfg.urgent}/>
 <div className="pair"><Field label="총회 날짜"><input name="date" type="date" defaultValue={cfg.date}/></Field><Field label="장소"><input name="place" maxLength={100} placeholder="미정" defaultValue={cfg.place}/></Field></div>
 <div className="pair"><Field label="1인 지원 한도 (원)"><input name="cap" type="number" min={1} max={1000000} placeholder="미정" defaultValue={cfg.cap||''}/></Field><Field label="공개 운영 문의처"><input name="contact" maxLength={100} placeholder="운영용 이메일 또는 전화번호" defaultValue={cfg.contact}/></Field></div>
 <Note>여기에 입력한 내용은 링크를 가진 누구나 볼 수 있습니다. 한도 변경은 새 신청부터 적용합니다. 날짜와 관계없이 아래 스위치로 직접 개폐하며, 마감해도 기존 연결과 수령 확인은 유지됩니다.</Note>
 <Field label="후원 연결 후 학생 동의 기한 (분)"><input required name="responseMinutes" type="number" inputMode="numeric" min={5} max={180} step={1} defaultValue={cfg.responseMinutes??30}/><span className="muted">5~180분 사이의 정수로 입력하세요. 저장 이후 새 연결에만 적용됩니다. 기한 안에 학생이 동의하지 않은 연결만 자동 해제됩니다. 계좌 제공 이후에는 자동 재배정하지 않습니다.</span></Field>
 <label className="switch">교통비 신청 시 학생 확인 필수<input type="checkbox" name="requireCode" defaultChecked={!!cfg.requireCode}/></label>
 <p className="small">이 옵션을 켜면 학교 메일과 학적 확인 또는 현장 코드가 필요합니다. 택시 동행에는 항상 둘 중 하나가 필요합니다. 메일 인증만으로는 현재 학적이나 행사 참석 여부를 확인할 수 없습니다.</p>
 <div className="pair">{[['accepting','학생 신청'],['funding','후원 연결']].map(([k,label])=><label className="switch" key={k}>{label} 열기<input type="checkbox" name={k} defaultChecked={!!cfg[k as keyof Config]}/></label>)}</div>
 <details className="kakao-config"><summary>카카오톡 직접 공유 설정 (선택)</summary>
 <Field label="공개 JavaScript 키"><input name="kakao" autoComplete="off" maxLength={32} pattern="[0-9a-fA-F]{32}" defaultValue={cfg.kakao} placeholder="미입력 시 기기 공유 메뉴와 링크 복사 사용"/></Field>
 <p><b>이 값은 방문자에게 공개됩니다.</b> 카카오디벨로퍼스에서 JavaScript 키만 복사하세요. Admin 키, REST API 키, 클라이언트 시크릿을 입력하지 마세요.</p>
 <p>JavaScript SDK 도메인과 공유 링크의 웹 도메인에 {siteUrl.slice(0,-1)} 을 등록하세요. <a className="link" target="_blank" rel="noreferrer" href="https://developers.kakao.com/docs/ko/kakaotalk-share/js-link">공유 설정 안내</a></p></details>
 <button className="btn main">설정 저장</button></form>
}
function TicketList({data,run}:{data:Dashboard;run:Run}){
 const [codes,setCodes]=useState<string[]>([]), [copy,setCopy]=useState('')
 async function issue(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const j=await run('issue',{count:Number(new FormData(e.currentTarget).get('count'))},'일회용 코드를 발급했습니다.');if(j)setCodes(j.codes)
 }
 return <section className="box stack"><h2>현장 코드 발급</h2><p>학생증을 확인한 뒤 학생 한 명에게 코드 하나만 전달하세요. 같은 브라우저에서 하나의 코드로 택시 동행과 교통비 신청을 모두 할 수 있어요. 사용한 코드는 목록에서 사라지며 교통비 신청 반려·취소 후 재신청에는 새 코드가 필요합니다.</p>
 <form onSubmit={issue} className="codeform"><Field label="발급 수량 (1~50)"><input type="number" name="count" min={1} max={50} required defaultValue={1}/></Field><button className="btn main">코드 발급</button></form>
 <h3>미사용 코드 · 최근 500개 이내</h3>
 {data.tickets.length===0&&<p>발급된 미사용 코드가 없습니다.</p>}
 <div className="codelist">{data.tickets.map(v=><div className="row" key={v}><code>{showCode(v)}</code>{codes.includes(v)&&<span className="tag">신규</span>}<button className="link" onClick={async()=>{try{await navigator.clipboard.writeText(showCode(v)!);setCopy(v)}catch{window.prompt('코드를 복사하세요.',showCode(v))}}}>{copy===v?'복사됨':'복사'}</button><button className="link danger" onClick={()=>{if(confirm('이 코드를 폐기할까요?'))run('revoke',{code:v},'코드를 폐기했습니다.')}}>폐기</button></div>)}</div></section>
}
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
  ['late','30분 경과',parts.filter(r=>matchStatus(r,d.serverNow).late).length],
  ['hold','입금 문제 신고',parts.filter(r=>r.state==='hold').length]
 ]
 return <div className="box ops-overview">
  <div className="row"><h2>처리 현황</h2><span className="small">한국 시각 {mark(d.serverNow)} 기준</span></div>
  <div className="ops-filters">{items.map(([key,label,count])=><button type="button" key={key} aria-pressed={filter===key} onClick={()=>select(filter===key?'':key)}>
   <span>{label}</span><strong>{count}건</strong>
  </button>)}</div>
  <div className="row"><span>학생 동의 대기 <b>{parts.filter(p=>p.state==='offered').length}건</b></span><span>행사 누적 자동 해제 <b>{d.matchOps?.expired??0}건</b></span></div>
  <p className="small">분할 후원은 연결별로 셉니다. 동의 기한이 5분 이내인 건만 만료 임박으로 표시합니다. 계좌 제공 이후에는 자동 재배정하지 않습니다.</p>
 </div>
}
function MatchTime({r,now}:{r:RecordView;now:number}){
 if(r.parts?.length||r.state==='pending')return null
 const {remaining,elapsed,soon,late}=matchStatus(r,now)
 if(r.state==='offered')return <div className={'ops-time'+(soon?' ops-due':'')}>
  <span>연결 {mark(r.changed)}</span>
  {remaining===null?<span>동의 기한 미지정</span>:<>
   <strong>{remaining===0?'기한 경과 · 해제 처리 확인 중':(soon?'만료 임박 · ':'')+remainingText(remaining)}</strong>
   <span>동의 기한 {mark(r.expiresAt!)}</span></>}
 </div>
 const event={ready:'후원 대기',authorized:'계좌 제공',sent:'송금 알림',hold:'신고 접수',done:'수령 확인',partial:'일부 수령 마감',cancelled:'취소',rejected:'반려'}[r.state]
 return <div className={'ops-time'+(late?' ops-due':'')}>
  <span>{event} {mark(r.changed)}</span>
  {(r.state==='authorized'||r.state==='sent')&&<><strong>{Math.floor(elapsed/60000)}분 경과{late?' · 수동 확인 필요':''}</strong>
   {late&&<p>{r.state==='authorized'?'후원자의 실제 송금 여부':'학생의 실제 수령 여부'}를 확인하세요. 추가 송금이나 자동 재배정은 진행하지 않습니다.</p>}</>}
 </div>
}
function Review({r,run,now}:{r:RecordView,run:Run,now:number}){
 const [note,setNote]=useState('')
 const action=(action:string,label:string,extra={},danger=false)=><button className={'btn '+(danger?'soft':'main')} onClick={()=>{if(confirm(label+' 처리할까요?'))run(action,{id:r.id,rev:r.rev,note,...extra},'처리했습니다.')}}>{label}</button>
 const s=r.state;
 return <article className="box stack"><RecordHead r={r}/>{!r.parent&&<p className="small">{r.settlement?'택시 대표자 정산':r.byMail?'메일·학적 승인':r.verifiedCode?'현장 코드 확인':'학생 확인 없이 신청'}</p>}
 <MatchTime r={r} now={now}/>
 {s==='pending'&&<div className="reason"><strong>영수증 판독 참고</strong>{r.warnings?.length?r.warnings.map(t=><p className="error" key={t}>{t}</p>):<p>자동 표시된 항목이 없습니다. 결제 완료 여부와 금액을 직접 확인하세요.</p>}</div>}
 {!!r.parts?.length&&<>
 <div className="bank"><b>수령 {won(r.received||0)} / {won(r.amount)}</b>{s==='ready'&&<span>미배정 {won(r.remaining||0)}</span>}</div>
 {r.parts.map(p=><Review key={p.id+p.rev} r={p} run={run} now={now}/>)}
 {s==='ready'&&r.parts.every(p=>p.state==='done')&&action('closePartial','추가 후원 없이 수령액으로 마감',{},true)}
 </>}
 {s==='pending'&&<>
 <div className="proofs">{Array.from({length:r.proof||0},(_,i)=><a href={'/api?proof='+r.id+'&n='+i} target="_blank" rel="noreferrer" key={i}><img alt={'증빙 '+(i+1)} src={'/api?proof='+r.id+'&n='+i} loading="lazy"/></a>)}</div><p className="small">사진을 누르면 원본 크기로 열립니다. 검토가 끝나면 증빙을 삭제합니다.</p></>}
 {s!=='pending'&&!!r.proof&&action('cleanup','증빙 삭제 재시도')}
 {['pending','hold','authorized','sent'].includes(s)&&<Field label={s==='pending'?'반려할 경우 사유 입력':'확인 내용 입력'}><input maxLength={160} value={note} placeholder="신청자에게 보여줄 내용 · 개인정보 제외" onChange={e=>setNote(e.target.value)}/></Field>}
 {s==='pending'&&<div className="pair">{action('approve','승인')}{action('reject','반려',{},true)}</div>}
 {s==='ready'&&!r.parts?.length&&action('cancel','신청 취소',{},true)}
 {s==='offered'&&(!r.expiresAt||r.expiresAt>now)&&action('release','연결 해제',{},true)}
 {['authorized','sent'].includes(s)&&action('report','분쟁으로 전환',{},true)}
 {s==='hold'&&<><Note>학생에게 입금된 경우 학생이 내역에서 수령을 확인해야 합니다. 양쪽에 미송금 및 향후 이체 중단을 확인한 뒤에만 재배정 또는 취소하세요.</Note>
 <div className="pair">{action('resolve','미송금 확인 후 재배정',{result:'ready',confirm:true})}{!r.parent&&action('resolve','미송금 확인 후 취소',{result:'cancelled',confirm:true},true)}</div></>}
 </article>
}
export function Administration({data:d,run}:{data:Dashboard;run:Run}){
 const [tab,select]=useState('overview'),[filter,setFilter]=useState(''),[query,setQuery]=useState('')
 const [reviewPage,paginate]=useState(1)
 const pending=d.queue.filter(r=>r.state==='pending').length
 const checks=totals(d.queue.map(ledger))
 const tabs:[string,string,number?][]=[
  ['overview','운영 현황'],['review','신청 관리',pending],['settle','정산 관리',checks.unchecked],
  ['mail','학생 인증',d.enrollment.queue?.filter(e=>e.state==='pending').length],['taxi','택시 동행'],
  ['codes','현장 코드'],['settings','행사 설정'],['end','마감 관리']
 ]
 const go=(key:string,value='',id='')=>{
  select(key);setFilter(value);setQuery(id);paginate(1)
  window.scrollTo(0,0)
 }
 const choose=(option:string)=>{setFilter(option);paginate(1)}
 const rows=d.queue.filter(r=>{
  if(!matchesId(r,query))return false
  if(filter==='soon'||filter==='late')return (r.parts?.length?r.parts:[r]).some(p=>matchStatus(p,d.serverNow)[filter])
  if(filter==='ready')return ledger(r).waiting>0
  return !filter||r.state===filter||r.parts?.some(p=>p.state===filter)
 })
 const pages=Math.max(1,Math.ceil(rows.length/20)),current=Math.min(pages,reviewPage)
 return <><Alerts data={d} run={run}/>
 <div className="tabs op-tabs">{tabs.map(([k,v,n])=><button type="button" aria-pressed={tab===k} key={k} onClick={()=>go(k)}>{v}{!!n&&<span>{n}</span>}</button>)}</div>
 {tab==='overview'&&<OperationsHome data={d} go={go}/>}
 {tab==='settle'&&<Settlement key={filter} data={d} run={run} initial={filter} review={id=>go('review','',id)}/>}
 <div className="op-narrow">
 {tab==='settings'&&<Settings key={d.config.rev} cfg={d.config} run={run}/>}
 {tab==='mail'&&<div className="stack"><EnrollmentReview data={d} run={run}/><MailManager data={d} run={run}/></div>}
 {tab==='codes'&&<TicketList data={d} run={run}/>}
 {tab==='taxi'&&<TaxiManager data={d} run={run}/>}
 {tab==='review'&&<section className="stack"><Matches data={d} filter={filter} select={choose}/>
 <div className="row"><h2>신청 {rows.length}건</h2><select aria-label="신청 상태" value={filter} onChange={e=>choose(e.target.value)}><option value="">전체 상태</option><option value="soon">동의 만료 임박</option><option value="late">30분 경과</option>{Object.entries(states).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>
 <input type="search" aria-label="신청 번호 검색" placeholder="신청·연결·택시 정산 번호 검색" value={query} onChange={e=>{setQuery(e.target.value);paginate(1)}}/>
 {!rows.length&&<div className="box">해당하는 신청이 없습니다.</div>}
 {rows.slice((current-1)*20,current*20).map(r=><Review key={r.id+r.rev} r={r} run={run} now={d.serverNow}/>)}
 {pages>1&&<div className="row"><button className="btn soft" type="button" disabled={current===1} onClick={()=>paginate(current-1)}>이전</button><span>{current} / {pages} 페이지</span><button className="btn soft" type="button" disabled={current===pages} onClick={()=>paginate(current+1)}>다음</button></div>}</section>}
 {tab==='end'&&<section className="box stack"><h2>마감 후 개인정보 삭제</h2><p>누적 수령 확인 {d.stats.done}건 · 총 {won(d.stats.total)}</p>
 <div className="total"><span>미대조 {checks.unchecked}건 · {won(checks.uncheckedAmount)}{checks.mismatch>0?' · 금액 불일치 '+checks.mismatch+'건':''}</span>
 <button className="link" type="button" onClick={()=>go('settle')}>정산 확인 및 엑셀 다운로드</button></div>
 <p>삭제하면 신청별 정산과 대조 이력도 지워집니다. 필요한 자료는 미리 내려받고 저장한 파일은 목적이 끝나면 직접 삭제하세요.</p>
 <Note>학생 인증과 양쪽 접수를 닫고 학적 검토를 모두 마친 뒤 택시 동행 회차를 모두 종료한 다음, 모든 진행 건과 이의 신청을 처리한 뒤 사용하세요. 개인 조회키 연결, 메일 인증 기록, 코드, 동행 배정, 응원 글, 증빙과 메모가 삭제되어 개인별 내역을 복구할 수 없습니다. 금액 집계는 남습니다. Firebase 계정은 Firebase 콘솔에서 별도로 삭제하세요.</Note>
 <form className="stack" onSubmit={e=>{e.preventDefault();const word=new FormData(e.currentTarget).get('confirm');if(confirm('개인별 기록과 대조 이력을 영구 삭제할까요?'))run('archive',{confirm:word},'개인별 정보를 삭제했습니다.')}}>
 <Field label="확인 문구"><input required name="confirm" placeholder="마감 후 삭제" pattern="마감 후 삭제"/></Field>
 <button className="btn danger soft" disabled={!!(d.config.accepting||d.config.funding)}>개인별 정보 삭제</button></form></section>}
 </div></>
}

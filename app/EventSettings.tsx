'use client'

import {transferMinutes} from './transfer-policy'
import {useState, type FormEvent} from 'react'
import {CheckCircle2, CircleAlert} from 'lucide-react'
import {Field, type Run} from './Ride'
import {UrgentField} from './UrgentNotice'
import {ktxConsent, phases, won, type Dashboard} from './data'
import {ktxEvent} from './ktx'
import {ktxHours,ktxPhotoMode} from './ktx-checkin'
import {intakeChanges, missingDetails} from './operations'
import {siteUrl} from './site.mjs'
import {supportContact} from './support-contact'
import './event-support.css'

export function EventSettings({data,run}:{data:Dashboard;run:Run}){
 const {config:c,paymentReady}=data
 const [draft,setDraft]=useState(c)
 const wasEnabled=c.date===ktxEvent&&c.ktxMode===ktxPhotoMode
 const [ktxOn,setKtxOn]=useState(wasEnabled)
 const [reviewed,setReviewed]=useState(false)
 const ktxEnabled=draft.date===ktxEvent&&ktxOn
 const ktxMode=ktxEnabled?ktxPhotoMode:''
 const reviewRequired=ktxEnabled&&!wasEnabled
 const change=(key:keyof typeof c,value:string|number)=>setDraft(prev=>({...prev,[key]:value}))
 const changes=intakeChanges(c,draft)
 if(ktxEnabled!==wasEnabled)changes.push(ktxEnabled?'총회 현장 인증 및 인증 대상 신청 허용':
  draft.date===ktxEvent?'총회 현장 인증 및 인증 대상 신청 중지':'총회 현장 인증 종료')
 const missing=missingDetails(draft)
 const contact=supportContact(draft.contact)
 const invalidContact=contact.kind==='invalid'
 const missingKtxContact=ktxEnabled&&contact.kind==='empty'
 if(invalidContact)missing.push('공개 문의처 형식')
 const opening=!!(draft.accepting||draft.funding)
 const blocked=!!(invalidContact||opening&&missing.length||draft.funding&&!c.funding&&paymentReady===false||
  missingKtxContact||reviewRequired&&!reviewed)

 function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(blocked)return
  const form=new FormData(e.currentTarget)
  if(changes.length&&!confirm([
   changes.join(' · '),
   opening?draft.date+' · '+draft.place.trim()+' · 1인 최대 '+won(draft.cap):'교통비 신청과 후원 연결은 모두 닫힌 상태가 됩니다.',
   ...(ktxEnabled?['총회 현장 인증 사진은 교통비 접수와 별도로 지정 시간에 받습니다.']:
    wasEnabled?[draft.date===ktxEvent?'사진 제출과 택시 외 교통수단이 포함된 새 신청이 중지됩니다.':
     '변경한 날짜에는 총회 현장 인증을 사용하지 않습니다. 이전 행사의 인증 대상 신청은 승인할 수 없습니다.']:[]),
   '저장하면 참여자 화면에 바로 적용됩니다. 기존 연결과 수령 확인은 유지됩니다.',
   '변경 사항을 저장할까요?'
  ].join('\n')))return
  void run('save',{...Object.fromEntries(form),rev:c.rev,cap:draft.cap,contact:contact.value,
   ktxMode,...(reviewRequired&&reviewed?{ktxReviewed:true}:{}),
   accepting:draft.accepting,funding:draft.funding,responseMinutes:Number(form.get('responseMinutes'))},
   changes.length?'접수 상태를 변경했습니다.':'행사 정보를 저장했습니다.')
 }
 return <form onSubmit={save} className="stack op-settings">
  <section className="box stack">
   <div className="row"><h2>접수 설정</h2><span className="small">저장 후 바로 적용</span></div>
   <div className="pair">
    {([['accepting','교통비 신청'],['funding','후원 연결']] as const).map(([key,label])=>
     <label key={key} className="switch">
      <span>{label} <b>{draft[key]?'열림':'닫힘'}</b></span>
      <input name={key} aria-label={label+' 열기'} type="checkbox" checked={!!draft[key]} onChange={e=>change(key,+e.target.checked)}/>
     </label>)}
   </div>
   <p className="small">교통비는 재학 인증을 마친 학생만 신청할 수 있습니다. 후원은 비회원도 가능합니다. 접수를 닫아도 기존 연결과 수령 확인은 계속됩니다.</p>
   {paymentReady===false&&<p role="alert" className="error">송금 정보 보호 설정을 확인하세요. 설정 전에는 새 후원을 연결할 수 없습니다.</p>}
   <div className="op-missing" data-incomplete={!!missing.length} role="status">
    {missing.length?<><CircleAlert size={18} aria-hidden="true"/>접수 전 입력할 항목　{missing.join(' · ')}</>:<><CheckCircle2 size={18} aria-hidden="true"/>필수 행사 정보를 모두 입력했습니다.</>}
   </div>
   <div className="pair">
    <Field label="총회 날짜"><input name="date" type="date" required={opening} value={draft.date} onChange={e=>{
     change('date',e.target.value)
     if(e.target.value!==ktxEvent){setKtxOn(false);setReviewed(false)}
    }}/></Field>
    <Field label="장소"><input name="place" required={opening} maxLength={100} placeholder="행사 장소" value={draft.place} onChange={e=>change('place',e.target.value)}/></Field>
    <Field label="1인 지원 한도 (원)"><input name="cap" type="number" inputMode="numeric" min={1} max={1000000} required={opening} placeholder="새 신청부터 적용" defaultValue={c.cap||''} onChange={e=>change('cap',Number(e.target.value))}/>
     <span className="muted">오는 길·귀갓길·대표 택시비를 합산합니다. {draft.date===ktxEvent&&'교내 주차비는 같은 한도에서 1건만 신청할 수 있고 다른 교통비나 대표 정산과 중복할 수 없습니다. '}이미 배정한 개인별 금액보다 낮게 설정할 수 없습니다.</span>
    </Field>
    <Field label="구버전 후원 연결의 학생 동의 기한 (분)">
     <input required name="responseMinutes" type="number" inputMode="numeric" min={5} max={180} step={1} defaultValue={c.responseMinutes??30}/>
     <span className="muted">5~180분 사이로 지정하세요. ‘학생 확인 후 후원’과 구버전에서 새로 생기는 동의 대기 건에만 적용합니다. 이미 연결된 건과 즉시 후원, 계좌 확인 후 송금 제한시간 {transferMinutes}분에는 영향을 주지 않습니다.</span>
    </Field>
   </div>
   <div className="op-contact">
    <Field label="공개 문의처">
     <input name="contact" maxLength={100} required={opening||ktxEnabled} placeholder="카카오톡 1:1 오픈채팅 링크 또는 운영용 연락처"
      autoComplete="off" autoCapitalize="none" spellCheck={false} aria-invalid={invalidContact}
      aria-describedby={invalidContact?'contact-hint contact-error':'contact-hint'}
      value={draft.contact} onChange={e=>change('contact',e.target.value)}/>
    </Field>
    <p className="small" id="contact-hint">카카오톡에서 운영용 1:1 오픈채팅방의 공개 참여 링크를 복사해 붙여 넣으세요. 링크 없이 이메일, 전화번호 또는 안내 문구만 등록해도 됩니다.</p>
    {invalidContact?<p id="contact-error" role="alert" className="error">문의처 형식을 확인하세요. 링크는 https://open.kakao.com/o/s로 시작하는 참여 주소만 가능해요. 주소 끝의 물음표나 #부터 뒤의 내용은 지워 주세요.</p>
     :contact.kind!=='empty'&&<div className="op-contact-preview">
      <strong>공개 미리보기</strong>
      {contact.kind==='chat'?<a className="link" href={contact.href} target="_blank" rel="noopener noreferrer">1:1 오픈채팅 확인하기 (새 창)</a>
       :contact.href?<a className="link" href={contact.href}>{contact.value}</a>:<span>{contact.value}</span>}
     </div>}
    <p className="small">저장하면 누구나 볼 수 있어요. 개인 연락처나 인증 정보는 입력하지 마세요.{contact.kind==='chat'&&' 미리보기에서 운영진의 1:1 채팅방이 맞는지 확인하세요.'}</p>
   </div>
  </section>
  {draft.date===ktxEvent&&<section className="box stack">
   <h2>총회 현장 인증</h2>
   <label className="switch">
    <span>사진 제출과 인증 대상 신청 <b>{ktxEnabled?'허용':'중지'}</b></span>
    <input type="checkbox" aria-label="총회 현장 인증 사진 제출과 인증 대상 신청 허용" checked={ktxEnabled}
     onChange={e=>{setKtxOn(e.target.checked);setReviewed(false)}}/>
   </label>
   <p className="small">교내 주차비, 시내버스·지하철, 시외·고속버스, KTX, 기타 철도 등이 포함된 신청에 적용돼요. 개인·공동 모두 카카오 T 택시비만 신청하면 사진이 필요 없어요.</p>
   {ktxEnabled?<div className="stack">
    <p>교통비 접수 여부와 관계없이 {ktxHours}에 사진을 받아요. 한 번 승인하면 오는 길과 귀갓길에 모두 적용돼요.</p>
    <p className="small">교내 주차비는 현장 사진을 제출한 뒤에만 신청할 수 있어요. 다른 교통비는 사진 제출 전에도 신청할 수 있어요. 사진 승인 전까지는 함께 신청한 택시비를 포함해 전액이 보류돼요.</p>
    {missingKtxContact&&<p role="alert" className="error">총회 현장 인증에 필요한 공개 문의처를 위에 입력하세요.</p>}
    <details><summary>학생에게 표시되는 사진 처리 안내</summary><p className="small">{ktxConsent}</p></details>
    {reviewRequired&&<label className="agree">
     <input type="checkbox" required checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>
     <span>현장 사진 처리 안내와 촬영 가능 여부를 확인했고 사진을 검토할 준비가 되었습니다.</span>
    </label>}
   </div>:wasEnabled&&<p className="small" role="alert">저장하면 사진 제출과 인증 대상 교통비의 신규 접수가 중지돼요. 이미 접수된 신청의 승인 조건은 유지되니 사진을 내지 못한 학생이 있는지 확인하세요.</p>}
  </section>}
  <details className="box op-publish">
   <summary>행사명 · 홈 화면 단계 · 공지 및 공유 설정{c.urgent?' (긴급 공지 게시 중)':''}</summary>
   <div className="stack">
   <div className="pair">
    <Field label="행사명"><input required maxLength={70} name="name" defaultValue={c.name}/></Field>
    <Field label="홈 화면 단계"><select name="stage" defaultValue={c.stage}>{Object.entries(phases).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></Field>
   </div>
   <p className="small">홈 화면 단계는 제목과 주요 버튼을 바꿉니다. 신청과 후원은 위의 접수 설정에서, 사전 인증과 택시 모집은 각 메뉴에서 변경하세요.</p>
   <Field label="첫 화면 공지 (선택)"><input name="notice" maxLength={240} defaultValue={c.notice} placeholder="신청 일정, 집결 장소, 마감 안내 등"/></Field>
   <details>
    <summary>긴급 공지 팝업{c.urgent?' · 게시 중':''}</summary>
    <UrgentField value={c.urgent}/>
   </details>
   <details className="kakao-config"><summary>카카오톡 직접 공유 설정 (선택)</summary>
    <Field label="공개 JavaScript 키"><input name="kakao" autoComplete="off" maxLength={32} pattern="[0-9a-fA-F]{32}" defaultValue={c.kakao} placeholder="미입력 시 기기 공유 메뉴와 링크 복사 사용"/></Field>
    <p><b>이 값은 방문자에게 공개됩니다.</b> 카카오디벨로퍼스에서 JavaScript 키만 복사하세요. Admin 키, REST API 키, 클라이언트 시크릿을 입력하지 마세요.</p>
    <p>JavaScript SDK 도메인과 공유 링크의 웹 도메인에 {siteUrl.slice(0,-1)} 을 등록하세요. <a className="link" target="_blank" rel="noreferrer" href="https://developers.kakao.com/docs/ko/kakaotalk-share/js-link">공유 설정 안내</a></p>
   </details>
   </div>
  </details>
  <div className="op-save">
   <span>{missingKtxContact?'공개 문의처를 입력하세요.':reviewRequired&&!reviewed?'총회 현장 인증 사진 처리 안내를 검토해 주세요.':changes.join(' · ')||'행사 정보와 접수 상태를 함께 저장합니다.'}</span>
   <button type="submit" disabled={blocked} className="btn main">{changes.length?'접수 변경 확인':'설정 저장'}</button>
  </div>
 </form>
}

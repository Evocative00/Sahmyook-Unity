'use client'

import {useState, type FormEvent} from 'react'
import {CheckCircle2, CircleAlert} from 'lucide-react'
import {Field, type Run} from './Ride'
import {UrgentField} from './UrgentNotice'
import {ktxConsent, phases, won, type Dashboard} from './data'
import {ktxEvent} from './ktx'
import {ktxHours} from './ktx-checkin'
import {intakeChanges, missingDetails} from './operations'
import {siteUrl} from './site.mjs'
import {supportContact} from './support-contact'
import './event-support.css'

export function EventSettings({data,run}:{data:Dashboard;run:Run}){
 const {config:c,paymentReady}=data
 const [draft,setDraft]=useState(c)
 const currentPolicy=c.ktxPolicy?.trim()||''
 const [ktxOn,setKtxOn]=useState(c.date===ktxEvent&&!!currentPolicy)
 const [reviewed,setReviewed]=useState(false)
 const ktxEnabled=draft.date===ktxEvent&&ktxOn
 const ktxPolicy=ktxEnabled?draft.ktxPolicy?.trim()||'':''
 const policyChanged=ktxPolicy!==currentPolicy
 const reviewRequired=ktxEnabled&&policyChanged
 const invalidPolicy=ktxEnabled&&(!ktxPolicy||ktxPolicy.length>1800||/[\u0000-\u0009\u000b-\u001f]/.test(ktxPolicy))
 const change=(key:keyof typeof c,value:string|number)=>setDraft(prev=>({...prev,[key]:value}))
 const changes=intakeChanges(c,draft)
 if(policyChanged)changes.push(!ktxEnabled?'KTX 신청 및 현장 인증 중지':!currentPolicy?'KTX 신청 및 현장 인증 허용':'KTX 위치정보 약관 변경')
 const missing=missingDetails(draft)
 const contact=supportContact(draft.contact)
 const invalidContact=contact.kind==='invalid'
 const missingKtxContact=ktxEnabled&&contact.kind==='empty'
 if(invalidContact)missing.push('공개 문의처 형식')
 const opening=!!(draft.accepting||draft.funding)
 const blocked=!!(invalidContact||opening&&missing.length||draft.funding&&!c.funding&&paymentReady===false||
  missingKtxContact||invalidPolicy||reviewRequired&&!reviewed)

 function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(blocked)return
  const form=new FormData(e.currentTarget)
  if(changes.length&&!confirm([
   changes.join(' · '),
   opening?draft.date+' · '+draft.place.trim()+' · 1인 최대 '+won(draft.cap):'교통비 신청과 후원 연결은 모두 닫힌 상태가 됩니다.',
   ...(ktxEnabled?['KTX 위치정보 약관을 공개하고, 교통비 접수와 별도로 지정 시간에 위치 인증을 허용합니다.']:[]),
   '저장하면 참여자 화면에 바로 적용됩니다. 기존 연결과 수령 확인은 유지됩니다.',
   '변경 사항을 저장할까요?'
  ].join('\n')))return
  void run('save',{...Object.fromEntries(form),rev:c.rev,cap:draft.cap,contact:contact.value,
   ktxPolicy,...(reviewRequired&&reviewed?{ktxReviewed:true}:{}),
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
     <span className="muted">오는 길·귀갓길·대표 택시비를 합산합니다. 이미 배정한 개인별 금액보다 낮게 설정할 수 없습니다.</span>
    </Field>
    <Field label="후원 연결 후 학생 동의 기한 (분)">
     <input required name="responseMinutes" type="number" inputMode="numeric" min={5} max={180} step={1} defaultValue={c.responseMinutes??30}/>
     <span className="muted">5~180분 사이로 지정하세요. 새 연결부터 적용하며 학생이 동의하기 전까지만 자동 해제됩니다.</span>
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
   <h2>KTX 지원 설정</h2>
   <label className="switch">
    <span>KTX 신청 및 현장 인증 <b>{ktxEnabled?'허용':'중지'}</b></span>
    <input type="checkbox" aria-label="KTX 신청 및 현장 인증 허용" checked={ktxEnabled}
     onChange={e=>{setKtxOn(e.target.checked);setReviewed(false)}}/>
   </label>
   <p className="small">KTX 신청은 교통비 접수 중에만 가능해요. 위치 인증은 접수 상태와 별도로 {ktxHours}에 허용돼요. 이 설정을 꺼도 다른 교통비와 후원 연결 설정은 유지돼요.</p>
   {ktxEnabled?<div className="urgent-editor">
    <label htmlFor="ktx-policy">공개 위치정보 이용약관 (필수)</label>
    <p className="small" id="ktx-policy-help">운영자 명칭·주소·연락처, 이용 목적과 보유 기간, 이용자 권리와 동의 철회 방법을 명시하세요. 신고 대상 여부, 이용 기록 보존 의무와 국외 처리 사항도 확인하세요. 저장한 약관은 이용 안내와 위치 동의 화면에 공개됩니다.</p>
    <textarea id="ktx-policy" required rows={7} minLength={1} maxLength={1800} value={draft.ktxPolicy??''}
     aria-describedby="ktx-policy-help" aria-invalid={invalidPolicy}
     onChange={e=>{change('ktxPolicy',e.target.value);setReviewed(false)}}/>
    <p className="small">{ktxPolicy.length.toLocaleString('ko-KR')} / 1,800자 · 탭과 제어 문자는 사용할 수 없습니다.</p>
    {missingKtxContact&&<p role="alert" className="error">KTX 지원에 필요한 공개 문의처를 위에 입력하세요.</p>}
    <details><summary>약관과 함께 표시되는 위치정보 안내</summary><p className="small">{ktxConsent}</p></details>
    {(reviewRequired||invalidPolicy)&&<label className="agree">
     <input type="checkbox" required disabled={invalidPolicy} checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>
     <span>공개할 약관과 위치정보 안내를 검토했고, 신고·기록 보존·국외 처리 관련 사항을 확인했습니다.</span>
    </label>}
   </div>:currentPolicy&&<p className="small" role="alert">저장하면 공개 약관이 내려가고 새 KTX 신청과 위치 인증이 중지돼요. 인증을 기다리는 기존 신청이 있는지 먼저 확인하세요.</p>}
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
   <span>{invalidPolicy?'공개 위치정보 이용약관을 1~1,800자로 입력하세요.':reviewRequired&&!reviewed?'위치정보 약관 검토를 확인하세요.':changes.join(' · ')||'행사 정보와 접수 상태를 함께 저장합니다.'}</span>
   <button type="submit" disabled={blocked} className="btn main">{changes.length?'접수 변경 확인':'설정 저장'}</button>
  </div>
 </form>
}

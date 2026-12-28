'use client'

import {useState} from 'react'
import {ktxGestures,type KtxReview} from './ktx-checkin'
import {Field,time,type Run} from './Ride'
import './ktx-review.css'

export function KtxMissionReview({queue,run}:{queue:KtxReview[];run:Run}){
 const [selected,select]=useState('')
 const index=Math.max(0,queue.findIndex(item=>item.id===selected))
 const item=queue[index]
 return <section className="box stack ktx-review">
  <div className="row"><h2>총회 현장 인증</h2><strong role="status">검토 대기 {queue.length}건</strong></div>
  <p>교통비 신청 전에도 사진을 승인할 수 있어요. 한 번 승인하면 오는 길과 귀갓길에 모두 적용돼요. 영수증은 ‘신청·후원’에서 따로 확인하세요.</p>
  <p className="small">개인·공동 모두 카카오 T 택시비만 신청하면 사진이 필요 없어요. 다른 교통수단을 함께 신청하면 사진 승인 전까지 전액이 보류돼요.</p>
  {!item?<p className="small">검토할 현장 사진이 없습니다.</p>:<>
   {queue.length>1&&<div className="row">
    <button type="button" className="link" disabled={!index} onClick={()=>select(queue[index-1].id)}>이전</button>
    <select aria-label="검토할 현장 사진" value={item.id} onChange={e=>select(e.target.value)}>
     {queue.map((entry,i)=><option key={entry.id} value={entry.id}>{i+1} / {queue.length} · {time(entry.submitted)}{entry.similar?' · 유사 사진':''}</option>)}
    </select>
    <button type="button" className="link" disabled={index===queue.length-1} onClick={()=>select(queue[index+1].id)}>다음</button>
   </div>}
   <Mission key={[item.id,item.rev,item.similar].join('-')} item={item} run={run}/>
  </>}
 </section>
}

function Mission({item,run}:{item:KtxReview;run:Run}){
 const {id,rev,similar}=item
 const gesture=ktxGestures[item.gesture]
 const [image,setImage]=useState<'loading'|'ready'|'error'>('loading')
 const [retry,reload]=useState(0)
 const [large,zoom]=useState(false)
 const [confirmed,check]=useState(false)
 const [risk,acknowledge]=useState(false)
 const [note,write]=useState('')
 const [busy,wait]=useState(false)
 const ready=image==='ready'&&!busy
 const canApprove=ready&&!!gesture&&confirmed&&(!similar||risk)&&!note.trim()
 // A persistently unreadable photo should not block end-of-event cleanup.
 const unreadable=image==='error'&&retry>0
 const canExplain=ready||unreadable&&!busy
 const canReject=canExplain&&!!note.trim()
 async function decide(approved:boolean){
  if(!(approved?canApprove:canReject))return
  const action=approved?'승인':'반려'
  const warning=unreadable?'사진을 열지 못했습니다. 연결 상태와 반려 사유를 확인하세요.\n':''
  if(!confirm(warning+time(item.submitted)+' 제출 · '+gesture+'\n사진을 '+action+'한 뒤 삭제합니다. 계속할까요?'))return
  wait(true)
  try{
   await run('ktxReview',{id,rev,approved,...(approved?{confirmed,similar}:{note:note.trim()})},'현장 사진을 '+action+'했습니다.')
  }finally{wait(false)}
 }
 return <>
  <div className="proof-check">
   <h3>미션 · {gesture}</h3>
   <p className="small">제출 {time(item.submitted)} · 한국 시간</p>
  </div>
  {image==='error'?<div>
   <p role="alert" className="error">사진을 불러올 수 없습니다. 처리 상태와 연결을 확인하세요.</p>
   <button className="link" type="button" disabled={busy} onClick={()=>{setImage('loading');reload(retry+1)}}>사진 다시 불러오기</button>
  </div>:<>
   {image==='loading'&&<p role="status" className="small">사진을 불러오고 있어요.</p>}
   <button type="button" className="ktx-review-photo" disabled={!ready} aria-pressed={large}
    onClick={()=>zoom(!large)} aria-label="사진 확대">
    <img key={retry} src={'/api?mission='+encodeURIComponent(id)+'&rev='+rev} alt="제출된 총회 현장 인증 사진"
     onLoad={()=>setImage('ready')} onError={()=>setImage('error')}/>
   </button>
  </>}
  {similar>0&&<div className="proof-check flagged">
   <strong>유사 사진 {similar}건</strong>
   <p className="small">같은 행사 배경도 비슷하게 보일 수 있어요. 손의 윤곽과 사진 구도도 확인하세요.</p>
   <label className="agree"><input type="checkbox" disabled={!ready} checked={risk} onChange={e=>acknowledge(e.target.checked)}/>
    <span>사진 재사용 가능성을 추가로 검토했습니다.</span></label>
  </div>}
  <label className="agree proof-ack"><input type="checkbox" disabled={!ready} checked={confirmed} onChange={e=>check(e.target.checked)}/>
   <span>지정된 손동작과 70주년기념관 배경을 확인했습니다. 실외는 건물명이 보이는 외벽이나 입구 표지, 실내는 총회 현수막·무대·총회 안내판 중 하나가 보입니다. 얼굴·명찰·투표 내용은 노출되지 않았습니다.</span></label>
  <Field label="반려 사유 (반려 시 필수)">
   <input type="text" maxLength={100} value={note} disabled={!canExplain} onChange={e=>write(e.target.value)}
    placeholder="학생에게 보입니다. 개인정보는 적지 마세요."/>
  </Field>
  <div className="pair">
   <button type="button" className="btn main" disabled={!canApprove} onClick={()=>void decide(true)}>사진 승인</button>
   <button type="button" className="btn soft" disabled={!canReject} onClick={()=>void decide(false)}>사진 반려</button>
  </div>
 </>
}

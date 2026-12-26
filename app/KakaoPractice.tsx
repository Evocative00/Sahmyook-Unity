'use client'

import {useEffect,useRef,useState} from 'react'
import {AlertCircle,CheckCircle2,ImagePlus,ShieldCheck} from 'lucide-react'
import {eligibility} from './application-flow'
import {won,type Dashboard} from './data'
import {isCampusLabel} from './kakao-campus'
import {evaluateKakao,tripKey,validDate,validTime,type Direction,type KakaoResult} from './kakao-rules'
import type {Run} from './Ride'
import './kakao-practice.css'

type Props={data?:Dashboard;existing:boolean;run:Run}
const verdicts={pass:'판독 기준 충족',review:'운영자 확인 필요',block:'신청 불가'}
const placeNames={campus:'삼육대학교',near:'학교 인근 추정',outside:'교외',unknown:'확인 불가'}
function place({state,label}:KakaoResult['origin'],schoolSide:boolean){
  if(!schoolSide&&state!=='campus')return '위치 비공개'
  return state==='campus'&&isCampusLabel(label)?label:placeNames[state]
}
function suggestedDirection({origin,destination}:KakaoResult):Direction{
  if(destination.state==='campus')return 'inbound'
  if(origin.state==='campus'||origin.state==='near'&&destination.state!=='near')return 'outbound'
  return 'inbound'
}

function Trip({result:r,direction}:{result:KakaoResult;direction:Direction}){
  return <dl className="kakao-trip">
    <div><dt>택시 이용일</dt><dd>{validDate(r.date)?r.date:'확인 불가'}</dd></div>
    <div><dt>운행 시간</dt><dd>{validTime(r.start)?r.start:'–'} → {validTime(r.end)?r.end:'–'}</dd></div>
    <div><dt>출발</dt><dd>{place(r.origin,direction==='outbound')}</dd></div>
    <div><dt>도착</dt><dd>{place(r.destination,direction==='inbound')}</dd></div>
    <div><dt>결제 금액 · {r.confirmed?'교차 판독 일치':'원본 확인 필요'}</dt><dd>{r.amount>0?won(r.amount):'확인 불가'}</dd></div>
  </dl>
}

function Submit({data,run,result,direction,eventDate}:{
  data:Dashboard;run:Run;result:KakaoResult;direction:Direction;eventDate:string
}){
  const [agreed,setAgreed]=useState(false)
  const access=eligibility(data)
  if(!data.config.accepting||!(direction==='inbound'?access.canInbound:access.canOutbound))return null
  const amount=Math.min(result.amount,access.left)
  function apply(){
    if(!agreed)return
    const {proof,...trip}=result
    void run('apply',{
      inbound:direction==='inbound'?trip.amount:0,outbound:direction==='outbound'?trip.amount:0,
      settlement:'',configRev:data.config.rev,expectedUsed:access.used,consent:true,
      photos:[proof],kakao:{...trip,direction,eventDate}
    },'카카오 T 연습 신청을 접수했어요. 운영자로 전환해 증빙 요약을 확인하세요.')
  }
  return <div className="kakao-submit">
    <div className="row">
      <b>{direction==='inbound'?'오는 길':'귀갓길'} 신청액{amount<result.amount?' · 한도 적용':''}</b>
      <strong>{won(amount)}</strong>
    </div>
    <label className="agree">
      <input type="checkbox" checked={agreed} onChange={e=>setAgreed(e.target.checked)}/>
      <span>금액과 방향을 확인했고, 개인정보를 가린 요약을 연습 내역에 저장하는 데 동의합니다.</span>
    </label>
    <button type="button" className="btn main" disabled={!agreed} onClick={apply}>연습 신청</button>
  </div>
}

export function KakaoPractice({data,existing,run}:Props){
  const reader=useRef<AbortController|null>(null)
  const [result,setResult]=useState<KakaoResult>()
  const [error,setError]=useState('')
  const [reading,setReading]=useState(false)
  const [direction,setDirection]=useState<Direction>('inbound')
  const [day,setDay]=useState<{value:string;auto:boolean}>()
  const eventDate=day?.value??data?.config.date??''
  const decision=result&&evaluateKakao(result,direction,eventDate)
  const duplicate=result&&data?.mine.some(r=>r.practiceTrip===tripKey(result)&&!['cancelled','rejected'].includes(r.state))
  const verdict=duplicate?'block':decision?.state
  useEffect(()=>()=>reader.current?.abort(),[])

  async function read(file:File){
    reader.current?.abort()
    const controller=new AbortController()
    reader.current=controller
    const {signal}=controller
    setReading(true);setResult(undefined);setError('')
    try{
      const {readKakao}=await import('./kakao-reader')
      if(signal.aborted)return
      const trip=await readKakao(file,signal)
      if(signal.aborted)return
      setDirection(suggestedDirection(trip))
      // A second capture must be compared with the same day, even after starting a round.
      if(!data&&validDate(trip.date))setDay(previous=>previous??{value:trip.date,auto:true})
      setResult(trip)
    }catch(e){
      if(signal.aborted)return
      setError(e instanceof Error&&/[가-힣]/.test(e.message)?e.message:'캡처를 읽지 못했어요. 택시 이용 상세 화면을 다시 올려 주세요.')
    }finally{
      if(!signal.aborted){setReading(false);reader.current=null}
    }
  }

  return <section className="box kakao-practice" aria-labelledby="kakao-title">
    <div className="row">
      <h2 id="kakao-title">카카오 T 캡처 판독</h2>
      <span className="tag">{!data||existing?'판독만 가능':'1건씩 신청'}</span>
    </div>
    <div className="kakao-guide">
      <p>카카오 T → 내 정보 → 이용기록 → 해당 택시 선택 → <b>택시 이용 상세</b></p>
      <p>영문 <b lang="en">Taxi Usage Details</b> 화면도 가능해요. 이용기록 목록은 사용할 수 없어요.</p>
      <p>제목과 이용일, 출발·도착지, 운행 시간, 파란색 결제 금액과 결제 일시가 한 장에 보이게 캡처하세요.</p>
    </div>
    <div className="kakao-controls">
      <label className="field">연습 기준일
        <input type="date" min="2000-01-01" max="2099-12-31" value={eventDate}
          onChange={e=>setDay({value:e.target.value,auto:false})}/>
      </label>
      <label className="upload">
        <ImagePlus size={20} aria-hidden="true"/>{result||error||reading?'다시 올리기':'카카오 T 캡처 선택'}
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{
          const file=e.target.files?.[0]
          e.target.value=''
          if(file)void read(file)
        }}/>
      </label>
    </div>
    {day?.auto&&<p className="kakao-date-note">첫 캡처의 이용일을 자동 입력했어요. 실제 행사일과 일치하는지는 직접 확인해 주세요.</p>}
    <p className="kakao-privacy"><ShieldCheck size={17} aria-hidden="true"/>원본은 이 기기에서만 읽어요. 신청할 때는 개인정보를 자동으로 가린 요약만 보내요.</p>
    {reading&&<p role="status">이 기기에서 택시 이용 내역을 읽고 있어요…</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    {result&&decision&&verdict&&<>
      <Trip result={result} direction={direction}/>
      <div className="tabs dual" role="group" aria-label="이동 방향">
        <button type="button" aria-pressed={direction==='inbound'} onClick={()=>setDirection('inbound')}>오는 길</button>
        <button type="button" aria-pressed={direction==='outbound'} onClick={()=>setDirection('outbound')}>귀갓길</button>
      </div>
      <p className="small">오는 길은 도착지, 귀갓길은 출발지가 삼육대학교 정문·후문 또는 교내여야 해요.</p>
      <div role="status" className="kakao-verdict" data-verdict={verdict}>
        <h3>{verdict==='pass'?<CheckCircle2 aria-hidden="true"/>:<AlertCircle aria-hidden="true"/>}{verdicts[verdict]}</h3>
        {duplicate&&<p>이미 연습 신청한 택시 이용 내역이에요. 같은 내역은 중복 신청할 수 없어요.</p>}
        {decision.reasons.map(reason=><p key={reason}>{reason}</p>)}
        {verdict==='pass'&&<p>연습 기준일, 학교 위치, 이동 방향과 최종 결제액을 확인했어요. 신청 후 운영자가 최종 승인해요.</p>}
      </div>
      {existing&&!duplicate&&<p>이미 신청한 내역이 있어요. 다른 캡처도 한 장씩 판독해 볼 수 있어요.</p>}
      {verdict!=='block'&&!existing&&(!data
        ?<p>위에서 ‘연습 시작’을 누르면 이 결과로 신청을 이어갈 수 있어요.</p>
        :<Submit key={data.config.rev+direction+eventDate} {...{data,run,result,direction,eventDate}}/>)}
    </>}
  </section>
}

import {UserRound} from 'lucide-react'
import {Agree} from './Ride'
import type {TaxiRoom,TripSlot} from './data'
import {bookingLead,fiveMinutes,hhmm,seoulDate,suggestedDeparture,type RoomChoice,type timeChoices} from './taxi-rooms'
import {routeName,when} from './taxi-time'
import {TimePicker} from './TimePicker'

export type PickRoom=(choice:RoomChoice)=>void
export const actionId=(choice:RoomChoice)=>choice.trip+'-'+(choice.mode==='create'?'new':choice.team)

export function RoomRow({slot,room,recommended,choose}:{slot:TripSlot;room:TaxiRoom;recommended:boolean;choose:PickRoom}){
 const {team,size}=room
 const target:RoomChoice={trip:slot.id,mode:'join',team}
 return <div className={'room-row'+(recommended?' suggested':'')}>
  <div>
   <div className="room-name"><b>{team}조</b>{recommended&&<span>추천</span>}</div>
   <div className="room-count">
    <span className="seats" aria-hidden="true">{[1,2,3,4].map(i=><span className={i<=size?'taken':''} key={i}><UserRound/></span>)}</span>
    <span>{size}/4명</span>
   </div>
  </div>
  <button type="button" className={'btn '+(recommended?'main':'soft')} id={actionId(target)}
   aria-label={routeName(slot)+' '+when(slot.departure)+' '+team+'조 참여하기'} onClick={()=>choose(target)}>참여하기</button>
 </div>
}

type TimeProps={picker:ReturnType<typeof timeChoices>;time:string;setTime:(value:string)=>void;choose:PickRoom}
export function RoomTime({picker,time,setTime,choose}:TimeProps){
 const {existing}=picker
 const departure=picker.source&&picker.departure
 const {earliest,latest=0,now}=picker
 const first=fiveMinutes(earliest,latest)[0]
 const tomorrow=!!latest&&seoulDate(latest)!==seoulDate(now)
 const recommendations=[...new Set(picker.presets.map(t=>suggestedDeparture(t,now)))].sort((a,b)=>a-b)
 return <section className="room-time">
  {tomorrow&&<p className="small" role="status"><b>내일 {when(latest).slice(0,-5).trim()} 출발</b></p>}
  <TimePicker id="room-time" label="출발 시각" note="한국 시간 · 5분 단위" value={time} from={earliest} to={latest}
   invalid={!departure} describedBy="room-time-hint" onChange={setTime}/>
  <div className="time-presets">
   {recommendations.map(at=><button key={at} type="button" aria-pressed={departure===at}
    onClick={()=>setTime(hhmm(at))}>{hhmm(at)} 추천</button>)}
  </div>
  <div id="room-time-hint" className="small" aria-live="polite">
   {first&&<>선택 가능 {hhmm(first)}~{hhmm(latest)} · 출발 10분 전 마감</>}
   {departure?<b>{tomorrow&&'내일 '}{hhmm(departure)} 출발 · {tomorrow&&(seoulDate(departure-bookingLead)===seoulDate(now)?'오늘 ':'내일 ')}{hhmm(departure-bookingLead)} 모집 마감</b>
    :<b className="danger">선택할 수 있는 시각을 골라 주세요.</b>}
  </div>
  {existing&&!!existing.rooms?.length&&<>
   <p>같은 시간에 빈자리가 있어요. 이 방에 참여하거나 아래에서 새 방을 만드세요.</p>
   <RoomRow slot={existing} room={existing.rooms[0]} recommended={false} choose={choose}/>
  </>}
 </section>
}

export function RoomConsent(){
 return <>
  <details><summary>어떤 정보를 왜 수집하나요?</summary>
   <p>삼육동행 운영진은 학교 메일, 재학 인증 기록과 계정을 구분하는 변환값으로 재학생 여부와 방향별 중복 참여를 확인해요.</p>
   <p>방 개설과 참여, 출발 확인, 중복 지원 방지를 위해 회차, 조 번호, 임시 별명, 참여·도착 상태, 빠른 메시지, 대표 여부, 탑승 확인번호와 동의 여부, 정산 번호를 처리해요. 회차별 모집 현황은 공개해요.</p>
   <p>신고하면 운영진이 회차, 조 번호, 사유와 신고 시각을 받아 확인해요. 동행·정산·신고 기록은 이의 처리가 끝난 뒤 행사 마감 정리 때 삭제해요.</p>
  </details>
  <Agree>동행을 위한 개인정보 수집·이용에 동의합니다. (필수)</Agree>
  <details><summary>다른 학생에게 무엇이 보이나요?</summary>
   <p>모집 중인 방의 조 번호와 인원은 인증된 재학생에게 보여 줘요. 혼자 기다리는 동안에는 다른 조 학생이 옮겨올 수 있도록 같은 회차에 조 번호와 대기 사실을 알려요.</p>
   <p>만남과 탑승 확인을 위해 같은 조 학생에게만 임시 별명, 참여·도착 상태, 빠른 메시지, 대표 여부와 탑승 동의 여부를 보여 줘요. 조에서 나가거나 출발이 확정되거나 회차가 끝나면 더 이상 보이지 않아요.</p>
   <p>출발을 확정하면 정산을 위해 같은 조 동승자에게 회차, 조 번호, 인원과 정산 번호를 행사 마감 정리 때까지 보여 줘요. 학교 메일과 학번은 일행에게 보이지 않아요.</p>
  </details>
  <label className="agree"><input type="checkbox" name="sharing" required/><span>위 정보를 안내된 범위에서 다른 학생에게 제공하는 데 동의합니다. (필수)</span></label>
  <p className="small">각 동의를 거부할 수 있어요. 두 항목에 모두 동의해야 방을 만들거나 참여할 수 있어요.</p>
 </>
}

// Bring the student to the ticket that replaces the form after a successful save.
export function showTicket(){
 requestAnimationFrame(()=>{
  const panel=document.querySelector<HTMLElement>('.taxi-meeting')
  panel?.focus({preventScroll:true})
  panel?.scrollIntoView({block:'start'})
 })
}

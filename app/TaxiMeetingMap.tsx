import {ExternalLink,MapPin} from 'lucide-react'
import type {MyTrip} from './data'
import type {Run} from './Ride'
import {meetingMap} from './taxi-meeting-map'

export function TaxiMeetingMap({trip:t,active,run}:{trip:MyTrip;active:boolean;run:Run}){
 const spots=meetingMap(t)
 if(!spots||t.confirmed)return null
 const me=t.roster?.find(p=>p.me)
 const count=t.roster?.filter(p=>p.fallback).length??0
 const proposed=!!me?.fallback
 const canSuggest=active&&me&&me.signal!=='cancel'&&t.size>=2&&t.present<t.size
 const label=proposed?'대체 장소 제안 취소':count?'저도 이곳에서 만날게요':'대체 장소 제안'
 const propose=()=>run('taxiSignal',{trip:t.id,stamp:t.stamp,signal:proposed?'fallbackOff':'fallback'},
  proposed?'제안을 취소했어요.':'일행에게 대체 장소를 제안했어요. 모두 확인한 뒤 이동하세요.')
 const link=({url,query}:typeof spots.primary,title:string)=><a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
  aria-label={title+' · '+query+' (새 창)'}><MapPin size={17} aria-hidden="true"/>{title}<ExternalLink size={15} aria-hidden="true"/></a>
 return <div className="tx-meeting-map">
  {link(spots.primary,'카카오맵에서 보기')}
  <details className="tx-alternate">
   <summary>다른 장소에서 만나야 하나요?{count>0&&<span role="status">대체 장소 제안 {count}/{t.size}명</span>}</summary>
   <div>
    <strong>{spots.label}</strong>
    {spots.station&&<p>표시된 출구가 없는 역에서는 정문을 마주 보고 오른쪽 보행로를 대체 장소로 삼으세요.</p>}
    {link(spots.alternate,'대체 장소 지도')}
    <p>지도 검색 결과와 현장 개방 여부를 확인하세요. 일행 모두가 같은 장소에 동의하고 안전하게 갈 수 있을 때만 이동하세요.</p>
    {t.selfService&&<>
     {count>0&&<b role="status">{count===t.size?'모두 대체 장소를 선택했어요.':'아직 일행 모두가 확인하지 않았어요.'}</b>}
     <p>원래 모일 곳은 바뀌지 않아요. {active?'다른 상태를 보내면 내 제안이 취소돼요.':'출발 15분 전부터 일행에게 제안할 수 있어요.'}</p>
     {(canSuggest||proposed)&&<button className="btn soft" type="button" onClick={propose}>{label}</button>}
    </>}
   </div>
  </details>
 </div>
}

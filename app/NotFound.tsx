import {MapPinOff} from 'lucide-react'
import './read-state.css'

export function NotFound(){
 return <div className="inner"><section className="box blank read-failed">
  <MapPinOff size={36} aria-hidden="true"/>
  <div><h1>페이지를 찾을 수 없어요</h1><p>주소를 확인하거나 홈에서 다시 시작해 주세요.</p></div>
  <a className="btn main" href="/#home">홈으로 돌아가기</a>
 </section></div>
}

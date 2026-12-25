import {MapPinOff} from 'lucide-react'
import './states.css'
export function NotFound(){
 return <section className="box blank nf"><MapPinOff size={36} aria-hidden="true"/><h2>요청하신 페이지를 찾을 수 없어요.</h2>
  <p>주소가 변경되었거나 현재 이용할 수 없는 페이지입니다.</p><a className="btn main" href="/#home">홈으로 돌아가기</a></section>
}

import {Phone} from 'lucide-react'
import './emergency-call.css'

/** Opens the phone's dialer with 112 filled in. The visitor still presses call there. */
export function EmergencyCall({inMenu=false}:{inMenu?:boolean}){
 return <a className={inMenu?'emergency-menu-link':'emergency-call'} href="tel:112" aria-label={inMenu?'긴급 신고 112 전화 걸기':'112 긴급 전화 걸기'}><Phone aria-hidden="true"/>{inMenu?'긴급 신고 112':'112'}</a>
}

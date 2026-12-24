import {Phone} from 'lucide-react'
import './emergency-call.css'

/** Opens the phone's dialer with 112 filled in. The visitor still presses call there. */
export function EmergencyCall(){
 return <a className="emergency-menu-link" href="tel:112" aria-label="긴급 신고 112 전화 걸기"><Phone aria-hidden="true"/>긴급 신고 112</a>
}

import type {MailDeliveryState} from '../data'

export const bounceThreshold=4

export function bounceRate({delivered,bounced}:MailDeliveryState['last24h']){
 const total=delivered+bounced
 if(!total)return {total,warning:false,label:'집계 전'}
 // Decide on the exact counts before rounding the value for display.
 const warning=bounced*100>=bounceThreshold*total
 const percent=Math.round(bounced*10_000/total)/100
 const label=!warning&&percent===bounceThreshold?`${bounceThreshold}% 미만`:`${percent}%`
 return {total,warning,label}
}

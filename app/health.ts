import type {MailCapacityState} from './data'
import {bounceRate} from './auth/bounce-rate.ts'

export const minute=60_000
export const period=minute*5
export const hour=minute*60
export const bucketStart=(now:number)=>Math.floor(now/period)*period
export type Metric='requests'|'errors'|'limits'|'slow'|'signup'|'auto'|'manual'|'cpu'
export const metricKey=(start:number,metric:Metric)=>'ops:v1:'+start+':'+metric
export type Activity={start:number}&Record<Metric,number>
export type Health={
 chart:Activity[];signedIn:number;mailEnabled:boolean;canNotify:boolean
 checked:number;lastMail:number;mailFailed:number
}
type Counter={bucket:string;hits:number}
export function activity(rows:Counter[],now:number):Activity[]{
 const counters=new Map(rows.map(({bucket,hits})=>[bucket,hits]))
 return Array.from({length:12},(_,i)=>{
  const start=bucketStart(now)-(11-i)*period
  const n=(metric:Metric)=>counters.get(metricKey(start,metric))||0
  return {start,requests:n('requests'),errors:n('errors'),limits:n('limits'),slow:n('slow'),
   signup:n('signup'),auto:n('auto'),manual:n('manual'),cpu:n('cpu')}
 })
}
export const sumMetric=(chart:Activity[],metric:Metric)=>chart.reduce((n,row)=>n+row[metric],0)
export function healthIssues(h:Health|undefined,mail:MailCapacityState|undefined,now:number){
 const issues=new Map<string,string>()
 if(h){
  const recent=h.chart.slice(-3)
  const n=(metric:Metric)=>sumMetric(recent,metric)
  if(n('limits'))issues.set('limits','서버 자원 한도 초과 감지 · 1102 오류 확인')
  if(n('errors')-n('limits')>=3)issues.set('errors','서버 오류 반복 · Cloudflare 실행 기록 확인')
  if(n('slow')>=5&&n('slow')*10>=n('requests'))issues.set('slow','3초 이상 걸린 요청이 10% 이상 · 요청 처리 시간 확인')
  if(n('requests')>=15_000||n('cpu')>=300_000)issues.set('volume','요청량 또는 CPU 사용량 급증 · Cloudflare 사용량 확인')
  if(n('manual')>=5&&n('manual')*3>=n('manual')+n('auto'))
   issues.set('review','수윙스 직접 검토 비중이 1/3 이상 · 회원 인증 탭에서 사유 확인')
  if(h.checked&&now-h.checked>period*3)issues.set('timer','예약 점검 지연 · Cloudflare 예약 작업 확인')
  if(h.mailEnabled&&h.mailFailed>h.lastMail)issues.set('notice','장애 알림 메일 발송 실패 · 수신 주소와 Resend 확인')
 }
 if(mail){
  if(mail.pausedUntil>now)issues.set('provider','인증번호 발송 대기 · Resend 상태 확인')
  if(mail.delivery?.last24h&&bounceRate(mail.delivery.last24h).warning)issues.set('bounce','학교 인증번호 반송률 4% 이상 · 최근 24시간')
  if(mail.used>=mail.limit*.8||mail.signupUsed>=mail.signupLimit)issues.set('quota','인증번호 한도 80% 이상 사용 또는 가입 한도 소진')
  if((mail.queued??0)>=30)issues.set('queued','가입 인증번호 대기 30건 이상')
 }
 return issues
}

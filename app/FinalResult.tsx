import {FileText} from 'lucide-react'
import type {FinalReport} from './public-feed'
import './final-result.css'

/** Words for a finished settlement. Shown only together with an approved report. */
const thanks=(day:string)=>[day+'학생들의 발걸음에 함께해 주신 모든 학생과 동문, 시민 여러분께 감사드립니다.','여러분의 자발적인 참여와 후원으로 삼육동행을 마무리했습니다.']
const known=(n?:number):n is number=>Number.isFinite(n)&&n!>=0
const figures=[['students','지원받은 학생','명'],['supporters','참여 후원자','명'],['gifts','후원 완료','건'],['claims','지원 완료 신청','건'],['riders','택시 동행 참여','명'],['teams','택시 동행 조','개 조']] as const

export function FinalResult({report:r,date}:{report:FinalReport;date:string}){
 const counts=figures.filter(([key])=>known(r[key])),file=r.document&&/^https:\/\//.test(r.document)?r.document:''
 const [,month,day]=date.split('-').map(Number)
 return <section className="box final-result">
  <div className="row"><h2>교통비 지원 결과</h2><span className="tag">정산 완료</span></div>
  {thanks(day?month+'월 '+day+'일, ':'').map(text=><p key={text}>{text}</p>)}
  {known(r.total)&&<div className="final-total"><span>총 전달 교통비</span><b>{r.total.toLocaleString('ko-KR')}<small>원</small></b></div>}
  {counts.length>0&&<dl>{counts.map(([key,name,unit])=><div key={key}><dt>{name}</dt><dd>{r[key]!.toLocaleString('ko-KR')}<small>{unit}</small></dd></div>)}</dl>}
  {r.basis?.map(text=><p className="small" key={text}>{text}</p>)}
  {known(r.countedAt)&&<p className="small">{new Date(r.countedAt).toLocaleString('ko-KR',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Seoul'})} 기준</p>}
  {file&&<a className="btn main" href={file} target="_blank" rel="noopener noreferrer"><FileText aria-hidden="true"/>최종 정산 보고서 확인하기</a>}
 </section>
}

import {useEffect,useState} from 'react'
import {CarTaxiFront,CircleAlert,HeartHandshake,LockKeyhole,Ticket,UserRoundCheck} from 'lucide-react'
import type {Config} from './data'
import {faq,faqGroups,faqLinks,receiptQuestion,type FaqGroup} from './faq'
import {ReceiptCompare,ReceiptExamples,ReceiptPrivacy} from './ReceiptGuide'
import {operation} from './policy'
import {PrivacyText} from './PrivacyText'
import {Support} from './Support'
import {supportContact} from './support-contact'
import './guide.css'

const icons={account:UserRoundCheck,fare:Ticket,give:HeartHandshake,taxi:CarTaxiFront,trouble:CircleAlert,records:LockKeyhole}
const groups=Object.keys(faqGroups) as FaqGroup[]

// Answers that quote an event setting differ between these two. They wait for the real settings, the rest never do.
const [one,two]=[1,2].map(n=>faq({cap:n,responseMinutes:n}))
const quoting=new Set(groups.flatMap(id=>one[id].filter(([,text],i)=>text!==two[id][i][1]).map(([title])=>title)))

export function Guide({c,topic='',waiting=false}:{c:Config;topic?:string;waiting?:boolean}){
 const [picked,pick]=useState<FaqGroup|'all'>('all')
 const entries=faq(c),contact=supportContact(c.contact).kind
 const asked=Object.hasOwn(faqLinks,topic)?faqLinks[topic as keyof typeof faqLinks]:''
 useEffect(()=>{
  if(!asked)return
  const timer=setTimeout(()=>{
   const summary=document.querySelector<HTMLElement>('#faq-asked summary')
   summary?.focus({preventScroll:true});summary?.scrollIntoView({block:'start'})
  },80)
  return()=>clearTimeout(timer)
 },[asked])
 return <div className="stack faq">
  <div className="faq-top">
   <p>궁금한 내용을 분야별로 확인해 보세요.</p>
   <div className="faq-filter" role="group" aria-label="질문 분야">
    {(['all',...groups] as const).map(id=><button key={id} type="button" aria-pressed={picked===id} onClick={()=>pick(id)}>{id==='all'?'전체':faqGroups[id]}</button>)}
   </div>
  </div>
  {/* Hidden groups stay mounted, so an opened answer is still open when the reader comes back. */}
  {groups.map((id,g)=>{
   const Icon=icons[id]
   return <section key={id} hidden={picked!=='all'&&picked!==id} aria-labelledby={'faq-'+id}>
    <h2 id={'faq-'+id}><Icon aria-hidden="true"/>{faqGroups[id]}</h2>
    <div className="box faq-list">{entries[id].map(([title,desc],i)=>
     <details key={title} id={title===asked?'faq-asked':undefined} open={asked?title===asked:!g&&!i}><summary>{title}</summary>{(waiting&&quoting.has(title)?'행사 정보를 불러오면 이곳에서 확인할 수 있어요.':desc).split('\n').map(p=><p key={p}>{p}</p>)}
      {title===receiptQuestion&&<div className="faq-receipt"><ReceiptPrivacy/><h3>교통수단별 제출 예시</h3><ReceiptExamples/><h3>올바른 예시와 잘못된 예시</h3><ReceiptCompare/></div>}
      {title===faqLinks.privacy&&<div className="faq-privacy"><PrivacyText keep/></div>}</details>)}</div>
   </section>
  })}
  <section className="box"><h2>삼육동행 운영 안내</h2>
   <dl className="fact-list">{operation.map(([name,text])=><div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>
  </section>
  <section className="box faq-help">
   <div><h2>찾으시는 답변이 없나요?</h2>
    <p>{waiting?'도움말에서 자주 묻는 문제를 확인할 수 있어요.':contact==='chat'?'카카오톡 1:1 채팅으로 운영진에게 문의해 주세요.':contact==='empty'||contact==='invalid'?'자주 묻는 문제와 도움말을 확인해 주세요.':'운영진에게 문의해 주세요.'}</p></div>
   <Support contact={c.contact} unread={waiting} mode="button"/>
  </section>
 </div>
}

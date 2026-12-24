import {Info} from 'lucide-react'
import {DonateGuide} from './DonateForm'
import type {ReactNode} from 'react'
import {phases} from './data'
import './skeleton.css'

// Shapes of the screens before their data arrives. No figure, status or action is guessed here.
const Bar=({w,h=16}:{w:number|string;h?:number})=><span className="sk" aria-hidden="true" style={{width:w,height:h}}/>
const Lines=({n=2}:{n?:number})=><div className="sk-lines">{Array.from({length:n},(_,i)=><Bar key={i} w={i===n-1&&n>1?'62%':'100%'}/>)}</div>
const Rows=({n}:{n:number})=>Array.from({length:n},(_,i)=><div className="menu-row" key={i}><Bar w={22} h={22}/><div className="sk-lines"><Bar w={130} h={17}/><Bar w="min(100%,230px)" h={14}/></div></div>)
const Fields=({n=2}:{n?:number})=>Array.from({length:n},(_,i)=><div className="sk-lines" key={i}><Bar w={110}/><Bar w="100%" h={52}/></div>)
const Slow=()=><p className="sk-slow" aria-hidden="true">불러오는 데 시간이 조금 더 걸리고 있어요.</p>

/** The five stops without a current one. Suho always waits at the last stop, Suya appears once the stage is known. */
function StageWait(){
 return <div className="route is-wait" aria-hidden="true">
  <img className="route-friend" src="/suho-320.webp" alt="" width="104" height="102" loading="lazy" fetchPriority="low"/>
  <ol>{Object.entries(phases).map(([id,label])=><li key={id}>{label}</li>)}</ol>
 </div>
}
/** `children` are the sections that need no data. */
export function HomeSkeleton({children}:{children:ReactNode}){
 return <div className="home-wait" aria-busy="true">
  <section className="home-top">
   <div><div className="home-event"><Bar w={210}/></div><h1 aria-hidden="true"><Bar w="min(78%,300px)" h={34}/><br/><Bar w="min(66%,250px)" h={34}/></h1>
    <p>교통비 부담으로 학생총회 참여를 망설이지 않도록 <br/>학생과 동문, 시민이 함께합니다.</p></div>
   <div className="home-act"><Bar w={190}/><div className="act-tiles">{[0,1].map(i=><div className="act-tile" key={i}><Bar w="76%" h={18}/><Bar w="92%" h={14}/></div>)}</div></div>
   <StageWait/>
  </section>
  <section className="box"><div className="row"><Bar w={170} h={22}/><div className="event-status"><Bar w={108} h={30}/><Bar w={108} h={30}/></div></div>
   <div className="event-notice"><Lines/></div>
   <dl className="event-facts">{['총회 날짜','장소','1인 최대 신청 한도'].map(name=><div key={name}><dt>{name}</dt><dd><Bar w={130} h={18}/></dd></div>)}</dl>
   <p className="cap-note"><Info aria-hidden="true"/>교통비는 자발적인 후원으로 지원되며, 후원 상황에 따라 신청 금액의 전부 또는 일부를 지원받지 못할 수 있습니다.</p>
  </section>
  <section className="box menu-list"><Rows n={5}/></section>
  <section className="box stats"><Bar w={160} h={22}/><div className="fund-figures"><div className="fund-total"><Bar w={100}/><Bar w={190} h={40}/></div><div className="fund-counts">{[0,1,2].map(i=><div key={i}><Bar w="70%" h={14}/><Bar w="50%" h={18}/></div>)}</div></div><Lines/></section>
  {children}
  <Slow/>
 </div>
}
/** `signed` is whether this tab holds a login, which decides the shape of the record screen. */
export function PageSkeleton({page,signed}:{page:string;signed:boolean}){
 return <div className={'stack sk-page is-'+page} aria-busy="true">
  {page==='me'&&signed?<>
   <section className="account-summary"><div className="sk-lines"><Bar w={130} h={14}/><Bar w={180} h={20}/></div><div className="account-totals">{[0,1].map(i=><div key={i}><Bar w={84} h={14}/><Bar w={96} h={24}/></div>)}</div><Lines n={1}/></section>
   <div className="account-tabs">{[0,1,2].map(i=><Bar key={i} w="60%"/>)}</div>
   <section className="box stack"><div className="row"><Bar w={110} h={20}/><Bar w={90} h={30}/></div><Lines n={3}/><Bar w="100%" h={50}/></section>
  </>:page==='taxi'?<>
   {!signed&&<div className="night"><div><h2>같은 역까지<br/>함께 가요</h2><p>2~4명이 한 조가 돼요</p></div><img src="/taxi-station.webp" alt="" width="800" height="724"/></div>}
   <section className="box stack"><Bar w={150} h={22}/><Bar w="100%" h={52}/><div className="sk-chips"><Bar w="100%" h={48}/><Bar w="100%" h={48}/><Bar w="100%" h={48}/></div><Bar w="100%" h={132}/><Bar w="100%" h={132}/></section>
  </>:page==='funding'?<section className="box stack"><Bar w={120} h={22}/><div className="sk-chips"><Bar w="100%" h={46}/><Bar w="100%" h={46}/><Bar w="100%" h={46}/></div><Lines n={4}/></section>
  :<section className="box stack"><Bar w={170} h={22}/><Lines/><Fields n={page==='apply'?3:2}/><Bar w="100%" h={56}/></section>}
  {page==='give'&&<DonateGuide/>}
  <Slow/>
 </div>
}

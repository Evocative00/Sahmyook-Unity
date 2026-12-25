import {useEffect,useState} from 'react'
import {CircleAlert,RefreshCw} from 'lucide-react'
import {phases} from './data'
import {Support} from './Support'
import type {ReadProblem} from './read-problem'
import './read-state.css'

function Bar({w='100%',h=16}:{w?:string;h?:number}){
 return <span className="read-bar" style={{width:w,height:h}}/>
}

// Reserve space for the real layout without guessing totals, actions or the current stage.
function HomeLoading(){
 return <>
  <section className="home-top">
   <div className="read-lines"><Bar w="54%" h={32}/><Bar w="72%" h={32}/><Bar/><Bar w="68%"/></div>
   <div className="act-tiles"><Bar h={90}/><Bar h={90}/></div>
   <div className="route"><img className="route-friend" src="/suho-320.webp" width="104" height="102" alt=""/>
    <ol>{Object.entries(phases).map(([key,name])=><li key={key}>{name}</li>)}</ol>
   </div>
  </section>
  <div className="box menu-list">{[1,2,3].map(i=><div className="menu-row" key={i}>
    <Bar w="24px" h={24}/><div className="read-lines"><Bar w="46%"/><Bar w="72%" h={13}/></div>
  </div>)}</div>
 </>
}

export function ReadState({page,problem,busy,retry,contact}:{page:string;problem?:ReadProblem;busy:boolean;retry:()=>void;contact:string}){
 const [slow,setSlow]=useState(false)
 useEffect(()=>{
  if(problem){setSlow(false);return}
  const id=setTimeout(()=>setSlow(true),4000)
  return ()=>clearTimeout(id)
 },[problem])
 if(problem)return <div className="inner"><section className="box blank read-failed">
  <CircleAlert size={36} aria-hidden="true"/>
  <div role="alert"><h2>{problem.title}</h2><p>{problem.help}</p></div>
  <button type="button" className="btn main" onClick={retry} disabled={busy}><RefreshCw aria-hidden="true"/>다시 불러오기</button>
  <Support mode="link" contact={contact}/>
 </section></div>
 return <>
  <div className={slow?'read-slow':'read-pending'} role="status">
   <span>{slow?'불러오는 데 시간이 조금 더 걸리고 있어요.':'정보를 불러오고 있어요.'}</span>
  </div>
  <div className="read-wait" aria-hidden="true">
   {page==='home'?<HomeLoading/>:<div className="inner">
    <div className="heading"><Bar w="120px" h={30}/></div>
    <div className="box stack">{[1,2,3].map(i=><div key={i} className="read-lines"><Bar w="35%"/><Bar h={52}/></div>)}<Bar h={56}/></div>
   </div>}
  </div>
 </>
}

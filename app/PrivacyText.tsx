import {privacySections,retention} from './privacy'
import './guide.css'

/** The full privacy text by topic. `keep` adds the table of how long each kind of record stays. */
export function PrivacyText({keep=false}:{keep?:boolean}){
 return <div className="privacy-text">
  {keep&&<section><h3>언제까지 보관하나요?</h3><dl className="fact-list">{retention.map(([name,text])=><div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl></section>}
  {privacySections.map(([title,lines])=><section key={title}><h3>{title}</h3>{lines.map(text=><p key={text}>{text}</p>)}</section>)}
 </div>
}

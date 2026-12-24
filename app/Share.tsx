'use client'
import {useId,useRef,useState} from 'react'
import {Check,CircleAlert,CircleCheck,Copy,FileText,MessageCircle,Share2,X} from 'lucide-react'
import {BusyButton} from './Busy'
import type {Config} from './data'
import {audiences,kakaoFeed,shareMessage,type Audience} from './share-message'
import './share.css'

type KakaoSDK={init:(key:string)=>void;isInitialized:()=>boolean;Share:{sendDefault:(payload:Record<string,unknown>)=>unknown}}
let ready:Promise<KakaoSDK>|undefined
let initialized=''
function sdk(key:string){
 if(!ready)ready=new Promise<KakaoSDK>((resolve,reject)=>{
  const node=document.createElement('script')
  const failed=()=>{ready=undefined;reject(new Error())}
  node.src='https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js'
  node.integrity='sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj'
  node.crossOrigin='anonymous'
  node.onerror=failed
  node.onload=()=>{const loaded=(window as unknown as {Kakao?:KakaoSDK}).Kakao;if(loaded)resolve(loaded);else failed()}
  document.head.appendChild(node)
 })
 return ready.then(k=>{
  if(!k.isInitialized()){k.init(key);initialized=key}
  if(initialized!==key)throw Error()
  return k
 })
}

type Notice={text:string;tone:'ok'|'plain'|'warn'}
const kakaoFailed:Notice={text:'카카오톡 공유를 실행하지 못했어요. 링크를 복사해 직접 공유할 수 있습니다.',tone:'warn'}

export function Share({config:c}:{config:Config}){
 const ref=useRef<HTMLDialogElement>(null),manualBox=useRef<HTMLTextAreaElement>(null),noteBox=useRef<HTMLParagraphElement>(null),lock=useRef(false)
 const id=useId()
 const [notice,say]=useState<Notice>(),[kakao,setKakao]=useState<KakaoSDK>(),[loading,wait]=useState(false)
 const [audience,choose]=useState<Audience>('default'),[manual,setManual]=useState('')
 const message=shareMessage(audience,c)
 const sheet=typeof navigator!=='undefined'&&typeof navigator.share==='function'
 const kakaoShown=!!c.kakao&&(loading||!!kakao)
 function open(){
  say(undefined);setManual('');ref.current?.showModal()
  if(!c.kakao||kakao||loading)return
  wait(true)
  sdk(c.kakao).then(setKakao).catch(()=>say(kakaoFailed)).finally(()=>wait(false))
 }
 function pick(next:Audience){choose(next);say(undefined);setManual('')}
 // The result sits below the buttons, out of sight on a small screen.
 function tell(next:Notice){say(next);requestAnimationFrame(()=>noteBox.current?.scrollIntoView({block:'nearest'}))}
 // Kakao and the share sheet never tell whether a message was sent, so nothing here claims it was.
 function sendKakao(){
  if(!kakao||lock.current)return
  lock.current=true;setTimeout(()=>{lock.current=false},1500)
  try{
   kakao.Share.sendDefault(kakaoFeed(message))
   tell({text:'카카오톡 공유 창에서 받을 대화방을 선택해 주세요. 창이 열리지 않으면 링크를 복사해 주세요.',tone:'plain'})
  }catch{tell(kakaoFailed)}
 }
 async function sendSheet(){
  if(lock.current)return
  lock.current=true;say(undefined)
  try{await navigator.share({title:message.title,text:message.description,url:message.url})}
  catch(err){if((err as Error)?.name!=='AbortError')tell({text:'공유 메뉴를 열지 못했어요. 링크를 복사해 직접 공유할 수 있습니다.',tone:'warn'})}
  finally{lock.current=false}
 }
 async function copy(text:string,done:string){
  setManual('')
  try{await navigator.clipboard.writeText(text);tell({text:done,tone:'ok'})}
  catch{
   say({text:'자동 복사가 지원되지 않아요. 아래 내용을 직접 복사해 주세요.',tone:'warn'});setManual(text)
   requestAnimationFrame(()=>{manualBox.current?.focus();manualBox.current?.select()})
  }
 }
 return <>
  <button type="button" className="btn talk" aria-haspopup="dialog" onClick={open}><Share2 aria-hidden="true"/>공유하기</button>
  <dialog ref={ref} className="share-modal" aria-labelledby={id+'title'}>
   <div className="row share-head"><h2 id={id+'title'}>삼육동행 공유하기</h2><button type="button" onClick={()=>ref.current?.close()} aria-label="공유 창 닫기"><X aria-hidden="true"/></button></div>
   {/* After the event there is one message for everyone. */}
   {c.stage!=='closed'&&<fieldset className="share-who"><legend>누구에게 공유하시나요?</legend>
    {audiences.map(a=><label key={a.id}><input type="radio" name={id+'who'} checked={audience===a.id} onChange={()=>pick(a.id)}/>
     <span><b>{a.name}</b><small>{a.hint}</small></span><Check aria-hidden="true"/></label>)}
   </fieldset>}
   <section className="share-card" aria-label="공유 내용 미리보기">
    <img src={'/'+message.image.url.split('/').pop()} alt={message.image.alt} width={message.image.width} height={message.image.height} loading="lazy"/>
    <div><b>{message.title}</b><p>{message.description}</p></div>
    <p className="share-links">{message.buttons.map(b=><span key={b.title}>{b.title}</span>)}</p>
   </section>
   <p className="share-hint">받는 앱에 따라 다르게 보일 수 있어요.</p>
   <details className="share-post"><summary>복사할 문구 보기</summary><p>{message.post}</p></details>
   <div className="share-ways">
    {kakaoShown&&<BusyButton type="button" className="btn talk" busy={loading} text="연결 준비 중…" disabled={loading} onClick={sendKakao}><MessageCircle fill="currentColor" aria-hidden="true"/>카카오톡 공유하기</BusyButton>}
    <button type="button" className={'btn '+(kakaoShown?'soft':'main')} onClick={()=>copy(message.url,'링크를 복사했어요.')}><Copy aria-hidden="true"/>링크 복사</button>
    <button type="button" className="btn soft" onClick={()=>copy(message.post,'홍보 문구를 복사했어요.')}><FileText aria-hidden="true"/>문구 복사</button>
    {sheet&&<button type="button" className="link" onClick={sendSheet}><Share2 size={17} aria-hidden="true"/>다른 앱으로 공유하기</button>}
   </div>
   <p ref={noteBox} role="status" className={'share-note is-'+(notice?.tone||'none')}>{notice&&<>{notice.tone==='ok'?<CircleCheck aria-hidden="true"/>:notice.tone==='warn'?<CircleAlert aria-hidden="true"/>:null}<span>{notice.text}</span></>}</p>
   {manual&&<textarea ref={manualBox} readOnly aria-label="직접 복사할 내용" rows={manual.includes('\n')?6:2} value={manual}/>}
  </dialog>
 </>
}

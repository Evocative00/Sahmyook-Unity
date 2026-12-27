'use client'
import {useRef,useState} from 'react'
import {Copy,MessageCircle,Share2,X} from 'lucide-react'
import {siteUrl} from './site.mjs'

const intro='삼육동행에서 삼육대 학생의 행사 교통비를 함께 나눠요. 학교행·귀가행 택시 동행과 후원에 참여해 주세요.'
type KakaoSDK={init:(key:string)=>void;isInitialized:()=>boolean;Share:{sendDefault:(payload:Record<string,unknown>)=>unknown}}
let ready:Promise<KakaoSDK>|undefined
let initialized=''
function sdk(key:string){
 if(!ready)ready=new Promise<KakaoSDK>((resolve,reject)=>{
  const node=document.createElement('script')
  node.src='https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js'
  node.integrity='sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj'
  node.crossOrigin='anonymous'
  node.onerror=()=>{ready=undefined;reject(new Error())}
  node.onload=()=>resolve((window as unknown as {Kakao:KakaoSDK}).Kakao)
  document.head.appendChild(node)
 })
 return ready.then(k=>{
  if(!k.isInitialized()){k.init(key);initialized=key}
  if(initialized!==key)throw Error()
  return k
 })
}

export function Share({appKey}:{appKey:string}){
 const ref=useRef<HTMLDialogElement>(null)
 const [msg,say]=useState(''),[kakao,setKakao]=useState<KakaoSDK>(),[loading,wait]=useState(false)
 function open(){
  say('');ref.current?.showModal()
  if(!appKey)return
  wait(true);setKakao(undefined)
  sdk(appKey).then(k=>setKakao(k)).catch(()=>say('카카오톡 연결을 불러오지 못했어요. 아래에서 링크를 복사해 주세요.')).finally(()=>wait(false))
 }
 async function send(){
  say('')
  try{
   if(kakao)await kakao.Share.sendDefault({objectType:'text',text:intro,link:{webUrl:siteUrl,mobileWebUrl:siteUrl}})
   else if(navigator.share)await navigator.share({title:'삼육동행',text:intro,url:siteUrl})
   else return copy()
  }catch(err){if((err as Error)?.name!=='AbortError')say('공유 메뉴를 열 수 없어요. 링크를 복사해 카카오톡에 붙여 넣어 주세요.')}
 }
 async function copy(){
  try{await navigator.clipboard.writeText(siteUrl);say('링크를 복사했어요. 카카오톡 대화방에 붙여 넣어 주세요.')}
  catch{ref.current?.querySelector('input')?.select();say('아래 주소를 직접 복사해 카카오톡에 붙여 넣어 주세요.')}
 }
 return <>
  <button type="button" className="btn talk" aria-haspopup="dialog" onClick={open}><MessageCircle aria-hidden="true" fill="currentColor"/>카카오톡 공유</button>
  <dialog ref={ref} className="share-modal" aria-labelledby="share-title">
   <div className="stack">
    <div className="row"><h2 id="share-title">삼육동행 공유하기</h2><button type="button" onClick={()=>ref.current?.close()} aria-label="공유 창 닫기"><X aria-hidden="true"/></button></div>
    <div className="share-preview"><img src="/suya-320.webp" width="104" height="102" alt="" loading="lazy"/><p>{intro}</p></div>
    {!kakao&&<p className="small">{typeof navigator!=='undefined'&&typeof navigator.share==='function'?'휴대폰 공유 메뉴에서 카카오톡을 선택하세요. 카카오톡이 없으면 링크를 복사해 대화방에 붙여 넣으세요.':'링크를 복사한 뒤 카카오톡 대화방에 붙여 넣으세요.'}</p>}
    {(kakao||loading||typeof navigator!=='undefined'&&typeof navigator.share==='function')&&<button type="button" className="btn talk" disabled={loading} aria-busy={loading} onClick={send}><Share2 aria-hidden="true"/>{loading?'연결 준비 중…':kakao?'카카오톡으로 보내기':'공유 메뉴 열기'}</button>}
    <div className="copy-link"><input readOnly aria-label="공유할 주소" value={siteUrl} onFocus={e=>e.target.select()}/><button type="button" className="btn soft" onClick={copy}><Copy aria-hidden="true"/>링크 복사</button></div>
    <p role="status" className="small">{msg||'공개 홈 주소만 공유됩니다.'}</p>
   </div>
  </dialog>
 </>
}

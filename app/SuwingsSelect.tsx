'use client'
import {useEffect,useMemo,useRef,useState} from 'react'
import {ArrowDown,ArrowLeft,ArrowRight,ArrowUp,ZoomIn,ZoomOut} from 'lucide-react'
import {hasReviewCells} from './suwings-manual'
import './suwings-select.css'

type Point={x:number;y:number}
type Selection=[Point|null,Point|null]
type Props={file:File;onCancel:()=>void;onSelect:(pixels:Uint8Array)=>void}
const moves=[
 ['왼쪽',-1,0,ArrowLeft],['오른쪽',1,0,ArrowRight],
 ['위',0,-1,ArrowUp],['아래',0,1,ArrowDown]
] as const
const clamp=(n:number,max:number)=>Math.max(0,Math.min(max,Math.round(n)))

// Only the first and seventh rows of the left column ever reach this canvas.
// Keep the complete value and enough label space to distinguish 학적변동상태.
function cut(image:HTMLImageElement,[a,b]:Selection){
 if(!a||!b)return null
 const w=b.x-a.x,h=b.y-a.y
 if(w<110||h<56||w/h<1.35||w/h>2.12)return {error:'두 점 사이에 왼쪽 표 7줄과 값 칸까지 들어오도록 위치를 조절해 주세요.'}
 const canvas=document.createElement('canvas')
 canvas.width=320;canvas.height=224
 const ctx=canvas.getContext('2d')
 if(!ctx)return {error:'미리보기를 열 수 없어요. 다른 브라우저에서 시도해 주세요.'}
 ctx.fillStyle='white';ctx.fillRect(0,0,320,224)
 for(const k of [0,1]){
  const top=a.y+(k*6+.08)*h/7
  ctx.drawImage(image,a.x+w*.018,top,w*.416,h*.84/7,40,3+k*112,240,42)
  ctx.drawImage(image,a.x+w*2/3,top,w/3,h*.84/7,16,52+k*112,288,56)
 }
 const data=ctx.getImageData(0,0,320,224),pixels=new Uint8Array(320*224)
 for(let i=0;i<pixels.length;i++){
  const y=Math.floor(i/320),label=y%112<48
  const v=(3*data.data[4*i]+6*data.data[4*i+1]+data.data[4*i+2])/10
  const tone=clamp(label?(v-65)*1.88:(v-15)*1.12,255)
  pixels[i]=tone;data.data.fill(tone,4*i,4*i+3)
 }
 ctx.putImageData(data,0,0)
 return {pixels,preview:canvas.toDataURL('image/png'),error:hasReviewCells(pixels)?'':'항목 이름과 값이 모두 선명하게 보이도록 두 점을 조절해 주세요.'}
}

export function SuwingsSelect({file,onCancel,onSelect}:Props){
 // A new selection starts from scratch even if the new file has the same name.
 const [loaded,setLoaded]=useState<{file:File;src:string}|null>(null)
 useEffect(()=>{
  const src=URL.createObjectURL(file)
  setLoaded({file,src})
  return ()=>URL.revokeObjectURL(src)
 },[file])
 return loaded?.file===file?<Picker key={loaded.src} src={loaded.src} onCancel={onCancel} onSelect={onSelect}/>:null
}

function Picker({src,onCancel,onSelect}:Omit<Props,'file'>&{src:string}){
 const [image,setImage]=useState<HTMLImageElement|null>(null)
 const [failed,setFailed]=useState(false)
 const [points,setPoints]=useState<Selection>([null,null])
 const [active,setActive]=useState<0|1>(0)
 const [zoom,setZoom]=useState(1)
 const [confirmed,setConfirmed]=useState(false)
 const view=useRef<HTMLDivElement>(null)
 const [a,b]=points,current=points[active]
 const w=image?.naturalWidth||1,h=image?.naturalHeight||1
 const result=useMemo(()=>image&&cut(image,points),[image,points])
 const names=['학번 왼쪽 위','상태 값 오른쪽 아래']
 function place(x:number,y:number,advance=false){
  if(!image)return
  const point={x:clamp(x,w),y:clamp(y,h)}
  setPoints(active?[a,point]:[point,b]);setConfirmed(false)
  if(advance&&!active&&!b)setActive(1)
 }
 function move(dx:number,dy:number,step=1){
  place((current?.x??w/2)+dx*step,(current?.y??h/2)+dy*step)
 }
 function scale(next:number){
  const box=view.current
  if(!box)return
  const x=(current||a)?.x??(box.scrollLeft+box.clientWidth/2)*w/box.scrollWidth
  const y=(current||a)?.y??(box.scrollTop+box.clientHeight/2)*h/box.scrollHeight
  setZoom(next)
  requestAnimationFrame(()=>{
   box.scrollLeft=x*box.scrollWidth/w-box.clientWidth/2
   box.scrollTop=y*box.scrollHeight/h-box.clientHeight/2
  })
 }
 return <section className="su-select" aria-label="학번과 학적상태 직접 선택">
  <h3>왼쪽 표의 두 모서리를 눌러 주세요</h3>
  <p className="small">① 파란 ‘학번’ 칸 왼쪽 위부터 ② ‘학적상태’ 옆 ‘재학’ 값 칸 오른쪽 아래까지 7줄을 맞춰 주세요. 오른쪽의 ‘학적변동상태’는 제외해 주세요.</p>
  {failed?<p role="alert" className="suwings-error">이 사진을 열 수 없어요. 다시 캡처해 주세요.</p>:<>
   <div className="su-points">{names.map((name,i)=><button type="button" key={name} aria-pressed={active===i} disabled={i===1&&!a} onClick={()=>setActive(i===0?0:1)}>{i+1}. {name}</button>)}</div>
   <div className="su-window" ref={view}>
    <button type="button" className="su-image" style={{width:zoom*100+'%'}} aria-label={names[active]+' 위치 지정. 방향키로 이동, Shift와 함께 누르면 10픽셀 이동.'}
     onClick={e=>{
      const r=e.currentTarget.getBoundingClientRect()
      if(e.detail===0){place(current?.x??w/2,current?.y??h/2,true);return}
      place((e.clientX-r.left)*w/r.width,(e.clientY-r.top)*h/r.height,true)
     }}
     onKeyDown={e=>{
      const dir=moves[['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].indexOf(e.key)]
      if(dir){e.preventDefault();move(dir[1],dir[2],e.shiftKey?10:1)}
     }}>
     <img alt="" src={src} draggable={false} onLoad={e=>setImage(e.currentTarget)} onError={()=>setFailed(true)}/>
     {a&&b&&a.x<b.x&&a.y<b.y&&[0,6].map(k=><span className="su-strip" key={k} style={{
      left:a.x*100/w+'%',width:(b.x-a.x)*100/w+'%',top:(a.y+(b.y-a.y)*k/7)*100/h+'%',height:(b.y-a.y)*100/7/h+'%'
     }}/>)}
     {points.map((p,i)=>p&&<span className={'su-dot'+(active===i?' chosen':'')} key={i} style={{left:p.x*100/w+'%',top:p.y*100/h+'%'}}/>)}
    </button>
   </div>
   <div className="su-adjust">
    <button type="button" aria-label="축소" disabled={zoom===1} onClick={()=>scale(zoom/2)}><ZoomOut size={19}/></button>
    <button type="button" aria-label="확대" disabled={zoom===8} onClick={()=>scale(zoom*2)}><ZoomIn size={19}/></button>
    {moves.map(([name,x,y,Icon])=><button type="button" key={name} aria-label={names[active]+' '+name+'로 이동'} disabled={!current} onClick={()=>move(x,y)}><Icon size={19}/></button>)}
   </div>
   <p className="small" role="status">{current?'위에서 바꿀 모서리를 고른 뒤 화면을 누르거나 화살표로 조절하세요.':names[active]+'를 눌러 주세요. 사진이 작으면 확대할 수 있어요.'}</p>
   {result?.preview&&<div className="suwings-crop"><img src={result.preview} width={320} height={224} alt="직접 고른 학번과 학적상태 미리보기"/></div>}
   {result?.error&&<p className="suwings-error" role="alert">{result.error}</p>}
   {result?.pixels&&!result.error&&<>
    <label className="agree"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/><span>미리보기에 학번과 학적상태만 보이고 이름, 생년월일 등 다른 정보는 없어요.</span></label>
    <button type="button" className="btn main" disabled={!confirmed} onClick={()=>onSelect(result.pixels)}>선택한 두 칸으로 계속하기</button>
   </>}
  </>}
  <button type="button" className="btn soft" onClick={onCancel}>직접 선택 취소</button>
 </section>
}

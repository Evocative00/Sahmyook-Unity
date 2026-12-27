import {useLayoutEffect,useRef,type KeyboardEvent,type ReactNode} from 'react'
import {Check,ChevronDown} from 'lucide-react'

export type PickGroup={name:string;options:{value:string;label:string}[]}
type Props={id:string;label:string;value:string;groups:PickGroup[];open:boolean;setOpen:(open:boolean)=>void;onPick:(value:string)=>void
 className?:string;icon?:ReactNode;describedBy?:string;invalid?:boolean;disabled?:boolean}
// One list for areas and times, instead of a browser popup that differs on every device.
export function ListPicker({id,label,value,groups,open,setOpen,onPick,className='',icon,describedBy,invalid,disabled}:Props){
 const trigger=useRef<HTMLButtonElement>(null),list=useRef<HTMLDivElement>(null)
 const current=groups.flatMap(g=>g.options).find(o=>o.value===value)?.label||value||'선택'
 const rows=()=>[...list.current?.querySelectorAll<HTMLButtonElement>('[role=option]')??[]]
 const close=()=>{setOpen(false);trigger.current?.focus()}
 useLayoutEffect(()=>{
  const box=list.current
  if(!open||!box)return
  const row=box.querySelector<HTMLButtonElement>('[aria-selected=true]')??rows()[0]
  if(!row)return
  row.focus({preventScroll:true})
  box.scrollTop+=row.getBoundingClientRect().top-box.getBoundingClientRect().top-box.clientHeight/2+row.offsetHeight/2
 },[open])
 function move(e:KeyboardEvent){
  if(e.key==='Tab')return setOpen(false)
  // Without preventDefault, Escape would also close the dialog around this list.
  if(e.key==='Escape'){e.preventDefault();return close()}
  const all=rows(),at=all.indexOf(document.activeElement as HTMLButtonElement)
  const next={ArrowDown:at+1,ArrowUp:at-1,Home:0,End:all.length-1}[e.key]
  if(next===undefined)return
  e.preventDefault()
  all[Math.max(0,Math.min(all.length-1,next))]?.focus()
 }
 return <>
  <button type="button" id={id} ref={trigger} className={'pick-value '+className} aria-label={label+': '+current} aria-haspopup="listbox" aria-expanded={open}
   aria-controls={open?id+'-list':undefined} aria-describedby={describedBy} data-invalid={invalid||undefined} disabled={disabled} onClick={()=>setOpen(!open)}>
   {icon}<span>{current}</span><ChevronDown size={18} aria-hidden="true"/></button>
  {open&&<div className="pick-list" id={id+'-list'} ref={list} role="listbox" aria-label={label} onKeyDown={move}>
   {groups.filter(g=>g.options.length).map(g=><div key={g.name} role="group" aria-label={g.name||undefined}>
    {g.name&&<b aria-hidden="true">{g.name}</b>}
    {g.options.map(o=><button key={o.value} type="button" role="option" tabIndex={-1} aria-selected={value===o.value}
     onClick={()=>{onPick(o.value);close()}}>{o.label}{value===o.value&&<Check size={18} aria-hidden="true"/>}</button>)}
   </div>)}
  </div>}
 </>
}

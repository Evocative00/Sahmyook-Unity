import {useState} from 'react'
import {ListPicker} from './ListPicker'
import {fiveMinutes,hhmm} from './taxi-rooms'

const hourOf=(t:string)=>t&&Number(t.slice(0,2))+'시'
const minuteOf=(t:string)=>t&&t.slice(3)+'분'
const list=(names:string[])=>[{name:'',options:names.map(n=>({value:n,label:n}))}]

type Props={id:string;label:string;note?:string;value:string;from:number;to:number;invalid?:boolean;describedBy?:string;onChange:(value:string)=>void}
// Hour and minute are picked separately. Both list only the times inside the range.
export function TimePicker({id,label,note,value,from,to,invalid,describedBy,onChange}:Props){
 const [open,setOpen]=useState<''|'hour'|'minute'>('')
 const times=fiveMinutes(from,to).map(hhmm)
 const hour=hourOf(value),inHour=times.filter(t=>hourOf(t)===hour)
 // Keep the chosen minute when the new hour allows it, otherwise take the nearest one.
 function pickHour(next:string){
  const minute=Number(value.slice(3)),gap=(t:string)=>Math.abs(Number(t.slice(3))-minute)
  onChange(times.filter(t=>hourOf(t)===next).reduce((a,b)=>gap(b)<gap(a)?b:a))
 }
 const shared={className:'time-value',describedBy,invalid}
 return <div className="time-picker" role="group" aria-label={label}>
  <div className="time-label" aria-hidden="true">{label}{note&&<small>{note}</small>}</div>
  <div className="time-pair">
   <ListPicker {...shared} id={id+'-hour'} label={label+' 시'} value={hour} groups={list([...new Set(times.map(hourOf))])}
    open={open==='hour'} setOpen={on=>setOpen(on?'hour':'')} onPick={pickHour} disabled={!times.length}/>
   <ListPicker {...shared} id={id+'-minute'} label={label+' 분'} value={minuteOf(value)} groups={list(inHour.map(minuteOf))}
    open={open==='minute'} setOpen={on=>setOpen(on?'minute':'')} onPick={next=>onChange(inHour.find(t=>minuteOf(t)===next)!)} disabled={!inHour.length}/>
  </div>
 </div>
}

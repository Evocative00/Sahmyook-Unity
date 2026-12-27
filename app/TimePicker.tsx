import {useState} from 'react'
import {Clock3} from 'lucide-react'
import {ListPicker} from './ListPicker'
import {fiveMinutes,hhmm} from './taxi-rooms'

type Props={id:string;label:string;note?:string;value:string;from:number;to:number;invalid?:boolean;describedBy?:string;onChange:(value:string)=>void}
// Lists only the times inside the range, grouped by hour.
export function TimePicker({id,label,note,value,from,to,invalid,describedBy,onChange}:Props){
 const [open,setOpen]=useState(false)
 const times=fiveMinutes(from,to).map(hhmm)
 const groups=[...new Set(times.map(t=>t.slice(0,2)))].map(h=>({name:Number(h)+'시',
  options:times.filter(t=>t.startsWith(h)).map(t=>({value:t,label:t}))}))
 return <div className="time-picker">
  <div className="time-label" aria-hidden="true">{label}{note&&<small>{note}</small>}</div>
  <ListPicker id={id} label={label} value={value} groups={groups} open={open} setOpen={setOpen} onPick={onChange} className="time-value"
   icon={<Clock3 size={19} aria-hidden="true"/>} describedBy={describedBy} invalid={invalid} disabled={!times.length}/>
 </div>
}

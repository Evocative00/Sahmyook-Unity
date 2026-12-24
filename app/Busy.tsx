'use client'
import {createContext,useContext,type ButtonHTMLAttributes,type ReactNode} from 'react'

/** The request in flight and the record it belongs to. */
export type Doing={action:string;id?:string}|null
export const DoingNow=createContext<Doing>(null)

// Reporting a transfer moves no money, so these never say "sending money".
const progress:Record<string,string>={
 apply:'신청 중…',match:'연결 중…',taxiJoin:'신청 중…',report:'접수 중…',
 cancel:'취소 처리 중…',release:'취소 처리 중…',reveal:'불러오는 중…',
 accept:'처리 중…',send:'처리 중…',receive:'처리 중…',taxiLeave:'처리 중…',taxiMove:'처리 중…',taxiLead:'처리 중…',taxiArrive:'처리 중…',taxiConfirm:'처리 중…',
 enroll:'인증 요청 중…',mailConfirm:'로그인 중…',studentLogout:'로그아웃 중…',
}
/** Undefined when no button of its own shows the progress. */
export const progressOf=(doing:Doing)=>doing?progress[doing.action]:undefined

type Props=ButtonHTMLAttributes<HTMLButtonElement>
/** Keeps its size while busy: the label stays in place unseen and the progress is drawn over it. */
export function BusyButton({busy,text='처리 중…',children,...rest}:Props&{busy:boolean;text?:string;children:ReactNode}){
 return <button {...rest} aria-busy={busy||undefined}>{busy?<><span className="busy-keep">{children}</span><span className="busy-now"><i className="spinner" aria-hidden="true"/>{text}</span></>:children}</button>
}
/** A button for one `run` action. Shows progress only on the record being handled. */
export function ActButton({action,record,...rest}:Props&{action:string;record?:string;children:ReactNode}){
 const doing=useContext(DoingNow)
 return <BusyButton {...rest} busy={doing?.action===action&&(!record||doing.id===record)} text={progress[action]}/>
}

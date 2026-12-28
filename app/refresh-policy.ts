import type {Dashboard,RecordView} from './data'

// Idle signup follows the normal one-minute interval. A submitted review still counts as active.
const liveScreens=new Set(['apply','give','funding','taxi','me'])
const liveStates=new Set(['pending','ready','offered','authorized','overdue','sent','hold'])

export function isPublicSummaryPage(page:string):boolean{
 return page==='home'||page==='funding'
}

export function isAccessPage(page:string){
 return page==='login'||page==='verify'||page==='guide'
}
export type ReadScope=boolean|'access'
export function readScope(page:string):ReadScope{
 return isAccessPage(page)?'access':isPublicSummaryPage(page)
}

export function hasLiveActivity(data:Dashboard){
 const ongoing=(r:RecordView)=>liveStates.has(r.state)||r.parts?.some(p=>liveStates.has(p.state))
 return data.enrollment.state==='pending'||!!data.taxi.current||
  data.mine.some(ongoing)||data.giving.some(ongoing)||
  !!data.disputes?.some(r=>r.state==='open'||r.state==='review')
}

type Context={page:string;operator:boolean;active:boolean;notifications:boolean;hidden:boolean;loading:boolean}
export function refreshDelay({page,operator,active,notifications,hidden,loading}:Context){
 if(operator)return 5000
 if(notifications)return 15000
 if(hidden)return 0
 return active||loading||liveScreens.has(page)?15000:60000
}

// Share concurrent reads. A mutation or an identity change invalidates the old snapshot.
export function refreshGate<T>(){
 let current:{controller:AbortController;promise:Promise<T>;scope:ReadScope}|undefined
 return {
  request(load:(signal:AbortSignal)=>Promise<T>,scope:ReadScope=false){
   if(current){
    if(!current.scope||current.scope===scope)return current.promise
    // Never reuse a display-only read for a donation form or explicit reload.
    current.controller.abort()
   }
   const controller=new AbortController()
   const timer=setTimeout(()=>controller.abort(),15000)
   const promise=load(controller.signal).finally(()=>{
    clearTimeout(timer)
    if(current?.controller===controller)current=undefined
   })
   current={controller,promise,scope}
   return promise
  },
  cancel(){
   current?.controller.abort()
   current=undefined
  }
 }
}

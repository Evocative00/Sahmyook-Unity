// Only a connection + revision are used to route notifications. No bank or session data.
export type PaymentSignal='stop'|'checking'|'verify'
const topic=(id:string,rev:number)=>'ride-payment-'+id+'-'+rev
function channel(name:string){
 try{return new BroadcastChannel(name)}catch{return null}
}

export function onPaymentStop(id:string,rev:number,hide:(signal:PaymentSignal)=>void){
 const name=topic(id,rev),bus=channel(name)
 const message=(data:unknown)=>{
  if(data==='stop'||data==='checking'||data==='verify')hide(data)
 }
 if(bus){
  bus.onmessage=e=>message(e.data)
  return ()=>bus.close()
 }
 if(typeof window==='undefined')return
 const changed=(e:StorageEvent)=>{if(e.key===name)message(e.newValue)}
 window.addEventListener('storage',changed)
 return ()=>window.removeEventListener('storage',changed)
}

export function stopPayment(id:string,rev:number,signal:PaymentSignal='stop'){
 const name=topic(id,rev),bus=channel(name)
 if(bus){
  try{bus.postMessage(signal)}catch{/* Server revision checks still apply. */}
  finally{bus.close()}
  return
 }
 // Older webviews without BroadcastChannel. A pulse is enough, no stored history.
 try{localStorage.setItem(name,signal);localStorage.removeItem(name)}catch{/* Storage may also be disabled. */}
}

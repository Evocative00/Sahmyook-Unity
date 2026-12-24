// Same-origin tabs receive only a stop signal, never account or session data.
// Server-side state and revision checks also apply without BroadcastChannel.
function channel(id:string,rev:number){
 try{return new BroadcastChannel('ride-payment-'+id+'-'+rev)}catch{return null}
}

export function onPaymentStop(id:string,rev:number,hide:()=>void){
 const bus=channel(id,rev)
 if(!bus)return
 bus.onmessage=e=>{if(e.data==='stop')hide()}
 return ()=>bus.close()
}

export function stopPayment(id:string,rev:number){
 const bus=channel(id,rev)
 if(!bus)return
 try{bus.postMessage('stop')}catch{/* The next dashboard refresh reconciles other tabs. */}
 finally{bus.close()}
}

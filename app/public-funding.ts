import type {Dashboard,FundingSummary} from './data'

// Only the anonymous amount/count projection is reusable. Keep request-bound
// promises, Response objects and the rest of the dashboard out of shared state.
type Totals={stats:Dashboard['stats'];fundingBoard:FundingSummary;fundingImpact?:Dashboard['fundingImpact'];verifiedMembers:number;instantWaiting?:number}
export function publicFundingCache(now=Date.now){
 let value:{at:number;data:Totals}|undefined
 let generation=0
 return {
  clear(){generation++;value=undefined},
  async read(load:()=>Promise<Totals>){
   const at=now(),version=generation
   if(value&&at>=value.at&&at-value.at<10_000)return value.data
   const {stats,fundingBoard,fundingImpact,verifiedMembers,instantWaiting}=await load()
   const data={stats,fundingBoard,verifiedMembers,...(fundingImpact?{fundingImpact}:{}),
    ...(instantWaiting===undefined?{}:{instantWaiting})}
   // A slow query finishing after a mutation must not warm the cache.
   if(version===generation&&(!value||value.at<at))value={at,data}
   return data
  }
 }
}

// Per Worker instance. Other instances may show totals up to 10 seconds old.
export const publicFunding=publicFundingCache()

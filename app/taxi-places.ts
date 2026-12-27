const tidy=(s:string)=>s.normalize('NFKC').replace(/\s+/g,' ').trim()

// Phone numbers, e-mail, links and door-level addresses must not become a
// public place name. Street names inside a station (종로3가역) are fine.
export function looksPrivate(text:string){
 const s=tidy(text)
 return /@|https?:/i.test(s)||/\d{2,4}[-.\s]?\d{3,4}[-.\s]?\d{4}/.test(s)||
  /\d+\s*번지|\d+\s*호(?!선)/.test(s)||/(?:로|길)\s*\d+(?!\d|\s*가|\s*번\s*출구|\s*호선)/.test(s)
}

export const timeBands=[['am','오전',0,12],['pm','오후',12,18],['evening','저녁',18,24]] as const
const seoulHour=(at:number)=>new Date(at+9*3600_000).getUTCHours()
// `value` is '', a band id, or the exact departure in milliseconds.
export function inTime(departure:number,value:string){
 if(!value)return true
 const band=timeBands.find(([id])=>id===value),hour=seoulHour(departure)
 return band?hour>=band[2]&&hour<band[3]:departure===Number(value)
}

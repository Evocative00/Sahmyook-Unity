import type {Config,Dashboard} from './data'

// The only place where server data becomes a notice or a final report on screen.
// The types describe what the screens can show. They are not an API contract.
// `npm run preview:screens` swaps this file for sample data, so samples never reach the build.

export type NoticeLevel='info'|'caution'|'urgent'
export type Notice={
 id:string;level:NoticeLevel;body:string
 title?:string;postedAt?:number;editedAt?:number
 /** A page of this site such as `#apply`. Anything else is ignored. */
 link?:{href:string;label:string}
}
/** The settings hold two plain texts: one for the home screen and an urgent one for every page.
 There is no title, time, target page or caution level yet, so none is guessed from the wording. */
export function noticesFor(c:Pick<Config,'notice'|'urgent'|'urgentId'>,page:string):Notice[]{
 const list:Notice[]=[]
 if(c.urgent&&c.urgentId)list.push({id:c.urgentId,level:'urgent',body:c.urgent})
 if(page==='home'&&c.notice.trim())list.push({id:'home:'+c.notice,level:'info',body:c.notice.trim()})
 return list
}

/** Every number is optional: one that is missing is left out, never shown as zero. */
export type FinalReport={
 total?:number;students?:number;supporters?:number;gifts?:number;claims?:number;riders?:number;teams?:number
 /** How the numbers were counted, in the words the operators approved. */
 basis?:string[];countedAt?:number
 /** Public https address of the settlement report. */
 document?:string
}
/** The server does not say yet that settlement is finished and may be published, so there is no report.
 The stage `closed` only means that the event is over. */
export const reportFor=(_:Dashboard):FinalReport|null=>null
/** The example of sharing a taxi fare stays off until the operators decide how a shared fare is claimed. */
export const splitExample=():{fare:number;people:number}|null=>null

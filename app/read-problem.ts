/** Why the event information did not arrive, in words for the reader. Never shows a status code or a server message. */
export type ReadProblem={title:string;help:string}

const later='잠시 후 다시 시도해 주세요.'
const problems={
 offline:{title:'인터넷 연결이 원활하지 않아요.',help:'연결 상태를 확인한 후 다시 시도해 주세요.'},
 network:{title:'정보를 불러오지 못했어요.',help:'네트워크 연결을 확인한 후 다시 시도해 주세요.'},
 limit:{title:'요청이 많아 잠시 이용이 어려워요.',help:later},
 server:{title:'일시적으로 정보를 불러오지 못했어요.',help:later},
} satisfies Record<string,ReadProblem>

/** `status` 0 means no answer came back. `online` only counts then: the browser alone cannot prove a connection works. */
export function readProblem(status:number,online:boolean):ReadProblem{
 if(!status)return online?problems.network:problems.offline
 return status===429?problems.limit:problems.server
}
export const problemText=({title,help}:ReadProblem)=>title+' '+help
const texts=new Set(Object.values(problems).map(problemText))
/** True for a failed read, false for a message about something the reader did. */
export const isReadProblem=(text:string)=>texts.has(text)

export const sessionEnded='로그인 시간이 만료되었어요. 다시 로그인해 주세요.'
/** An action whose answer never arrived. It may have been saved, so it is never sent again automatically. */
export const unknownResult='처리 결과를 확인하지 못했어요. 중복 처리를 방지하기 위해 현재 내역을 먼저 확인해 주세요.'

const pages=new Set(['home','verify','login','apply','give','funding','taxi','guide','me','admin'])
/** Fragments that are not one of our addresses, such as the `#_=_` some apps append, still open the home screen. */
export const missingPage=(page:string)=>/^[a-z]/i.test(page)&&!pages.has(page)

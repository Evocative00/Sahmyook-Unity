// Distinguish failed dashboard reads from application and payment actions.
const later='잠시 후 다시 시도해 주세요.'
const problems={
 offline:{title:'인터넷이 연결되어 있지 않아요',help:'Wi-Fi나 모바일 데이터를 확인해 주세요.'},
 network:{title:'연결이 원활하지 않아요',help:'인터넷 연결을 확인한 뒤 다시 시도해 주세요.'},
 limit:{title:'지금은 요청이 많아요',help:later},
 server:{title:'정보를 불러오지 못했어요',help:later},
}
export type ReadProblem=typeof problems[keyof typeof problems]
export function readProblem(status:number,online:boolean):ReadProblem{
 if(!status)return online?problems.network:problems.offline
 return status===429?problems.limit:problems.server
}

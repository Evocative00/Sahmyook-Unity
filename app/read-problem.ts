// Distinguish failed dashboard reads from application and payment actions.
const later='잠시 후 다시 시도해 주세요.'
const problems={
 offline:{title:'인터넷이 연결되어 있지 않아요',help:'Wi-Fi나 모바일 데이터를 확인해 주세요.'},
 network:{title:'연결이 원활하지 않아요',help:'인터넷 연결을 확인한 뒤 다시 시도해 주세요.'},
 limit:{title:'지금은 요청이 많아요',help:later},
 unavailable:{title:'정보를 불러오지 못했어요',help:'서버가 잠시 응답하지 않아요. 잠시 후 다시 불러와 주세요.'},
 server:{title:'정보를 불러오지 못했어요',help:later},
}
export type ReadProblem=typeof problems[keyof typeof problems]
export function readProblem(status:number,online:boolean):ReadProblem{
 if(!status)return online?problems.network:problems.offline
 return status===429?problems.limit:status===503?problems.unavailable:problems.server
}

// A lost response does not tell us whether a write already committed.
export function actionProblem(action:string){
 if(action==='mailConfirm')return '로그인 결과를 확인하지 못했어요. 잠시 후 기존 계정으로 다시 로그인해 주세요.'
 if(action==='enroll')return '인증 결과를 확인하지 못했어요. 사진을 다시 제출하기 전에 새로고침으로 인증 상태를 확인해 주세요.'
 if(action==='apply'||action==='match')return '접수 결과를 확인하지 못했어요. 다시 신청하거나 후원하기 전에 먼저 내역을 확인해 주세요.'
 return '통신이 원활하지 않습니다. 다시 진행하기 전에 내역을 확인해 주세요.'
}

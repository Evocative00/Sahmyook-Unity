export const siteUrl=import.meta.env.DEV?"http://127.0.0.1:5173/":import.meta.env?.VITE_SITE_URL||"https://samyook-donghaeng.joony1024.chatgpt.site/"
export type Config = {urgent:string;urgentId:string;responseMinutes:number;name:string; place:string; date:string; contact:string; cap:number; accepting:number; funding:number; rev:number; notice:string;requireCode:number;kakao:string;stage:string}
export const defaults:Config = {urgent:'',urgentId:'',responseMinutes:30,name:"삼육대학교 학생총회", date:"",place:"",cap:0,contact:"", accepting:0,funding:0,rev:0,notice:"",requireCode:1,kakao:"",stage:'pre'};
export type TripSlot={region?:string;opensAt?:number|null;closesAt?:number|null;occupancy?:number;fullTeams?:number;confirmedTeams?:number;id:string;destination:string;departure:number;state:'open'|'paused';meeting?:string;sign?:string}
export type TeamInfo={trip:string;team:number;size:number;present:number;leader?:boolean;hasLeader?:boolean;confirmed?:boolean;settlementId?:string|null}
export type MyTrip=TripSlot&Omit<TeamInfo,'trip'>&{stamp:string;arrived:number;meeting:string;sign:string;waitingTeam?:number|null}
export type TaxiState={slots:TripSlot[];verified:boolean;current:MyTrip|null;groups:TeamInfo[];settlement?:{id:string;leader:boolean;destination:string;departure:number;team:number;size:number}|null}
export const states = {pending:"증빙 검토 중", ready:"후원 대기", offered:"학생 동의 대기",authorized:"송금 대기",sent:"수령 확인 중",hold:"확인 필요",done:"수령 완료",rejected:"반려",cancelled:"취소",partial:"일부 수령 마감"} as const;
export type State=keyof typeof states
export type Reconciliation={version:number;checked:boolean;at:number}
export type ReconciliationEvent=Reconciliation&{id:string;amount:number}
export const disputeCategories={missing:'미입금',amount:'금액 차이',duplicate:'중복 송금',account:'계좌 오류',fraud:'부정 수급 의심',other:'기타'} as const
export type Answer=''|'none'|'paid'|'issue'
export type Dispute={
 id:string;ref:string;parent:string;amount:number;role?:'student'|'donor'|'operator'|'legacy';mine?:'student'|'donor'
 category:keyof typeof disputeCategories;state:'open'|'review'|'paid'|'released'|'cancelled'
 opened:number;reviewed:number;closed:number;studentAnswer:Answer;donorAnswer:Answer;studentAt:number;donorAt:number
 version:number;detail?:string;resolution?:string;legacyDirect?:boolean
}
export function validDisputeText(text:string){
 const v=text.normalize('NFKC').trim()
 return v.length>=2&&v.length<=160&&!/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f]|@|(?:https?:|www\.|[a-z0-9-]+\.(?:com|kr|net|org|me|io|app|site|co|ly|gg|link)\b)|\d(?:[\s.()+-]*\d){6}/i.test(v)
}
export type RecordView = {paused?:boolean;risk?:string[];riskCheckedAt?:number;reconciliation?:Reconciliation;expiresAt?:number;id:string; created:number; changed:number; state:State; amount:number; rev:number; inbound?:number; outbound?:number; proof?:number; note?:string; sender?:string;verifiedCode?:boolean;byMail?:boolean;cheer?:string;alumni?:boolean;settlement?:string;warnings?:string[];received?:number;remaining?:number;parts?:RecordView[];parent?:string;fullAmount?:number}
export type MailState={open:boolean;verified:boolean;school?:boolean;apiKey?:string;legacyKey?:boolean;manager?:{connected:boolean;rev:number;total:number;project:string;legacy:boolean;preset?:boolean}}
export type MemberKind='student'|'alumni'
// 'alumni' is an approved graduate. Only 'approved' means a current student.
export type Evidence={id:string;kind:MemberKind;state:'pending'|'approved'|'alumni'|'rejected';updated:number;note:string;hint:string;cleanup?:boolean}
export type EnrollmentState={state:'none'|Evidence['state'];kind?:MemberKind;note?:string;queue?:Evidence[]}
export const phases={pre:'사전 인증',event:'총회 당일',return:'귀가 동행',settle:'후원·정산',closed:'행사 종료'} as const
export type Phase=keyof typeof phases
export type RideNotice={id:string;ref:string;kind:'approved'|'rejected'|'matched'|'accepted'|'sent'|'received'|'reported'|'reviewing'|'answered'|'released'|'resolved'|'expired'|'reminder';role:'student'|'donor';amount:number;at:number;read:boolean}
export type FundingRange={range:'under5'|'5to10'|'10to20'|'over20';count:number;amount:number}
export type FundingSummary={waiting:FundingRange[];progress:FundingRange[];done:FundingRange[]}
export type Dashboard={paymentReady?:boolean;disputes?:Dispute[];reconciliationLog?:ReconciliationEvent[];fundingBoard?:FundingSummary;inbox:RideNotice[];serverNow:number;matchOps?:{expired:number};config:Config; admin:boolean; stats:{waiting:number; total:number; done:number;progress:number}; mine:RecordView[]; giving:RecordView[]; queue:RecordView[]; tickets:string[];taxi:TaxiState;mail:MailState;enrollment:EnrollmentState;alerts?:boolean}
export const empty:Dashboard={inbox:[],serverNow:0,config:defaults,admin:false,stats:{waiting:0,total:0,done:0,progress:0},mine:[],giving:[],queue:[],tickets:[],taxi:{slots:[],verified:false,current:null,groups:[]},mail:{open:false,verified:false},enrollment:{state:'none'}}
// Signed-in alumni may sponsor, but student aid and shared taxis stay closed to them.
export const alumniAccount=(d:Pick<Dashboard,'mail'|'enrollment'>)=>d.mail.verified&&(d.mail.school===false||d.enrollment.state==='alumni')
export const won=(amount:number)=>amount.toLocaleString('ko-KR')+'원'
export const showCode=(str:string)=>str.toUpperCase().match(/.{1,4}/g)?.join('-')
export const privacy="삼육동행 자율 운영진은 신청과 후원 연결에 개인 조회키의 변환값, 현장 코드, 금액, 가린 증빙과 후원자 표시명을 사용합니다. 선택 사항인 응원 글은 연결된 학생과 작성자에게만 보입니다. 동행에는 학생 확인 기록, 회차, 조 번호와 집결지 도착 여부를 사용합니다. 공통 하차 지점과 회차별 배정 예정 인원, 모집 완료·출발 확정 조 수, 금액대별 후원 건수와 합계는 공개됩니다. 조원끼리는 참여·도착 인원, 대표 선정 여부와 확정된 정산 번호를 볼 수 있습니다. 학교 메일 인증 시 Firebase Authentication에서 계정과 이메일을 처리합니다. 삼육동행은 메일 및 학번을 변환한 값, 학적 확인 상태, 영수증 중복 확인용 특징값, 추가 검토 시각과 조별 정산 기록을 사용합니다. 동문 인증 시 개인 또는 학교 이메일과 학번·학위번호를 변환한 값, 졸업 확인 결과를 사용하며, 후원자가 인증된 동문인지를 연결된 학생에게 표시합니다. 신고가 접수되면 신고 유형·내용, 당사자 답변, 처리 시각과 결과를 기록합니다. 신고 상세는 운영자만 볼 수 있고 유형·답변 상태·처리 결과는 두 당사자도 볼 수 있습니다. 제출한 학적·졸업 증빙과 영수증은 운영자만 열람하고 검토 후 삭제합니다. Cloudflare D1에 저장한 자료는 삭제 후에도 복구용 기록에 무료 플랜은 최대 7일, 유료 플랜은 최대 30일간 남을 수 있습니다. 참여자 알림함에는 건별 번호, 금액, 상태 변경 시각과 읽음 여부를 저장합니다. 브라우저 알림은 직접 허용한 탭에서만 사용합니다. 신청 학생이 건별로 동의한 후원자만 수취 계좌를 확인할 수 있습니다. 송금 알림·수령 확인·분쟁 접수 시 계좌 정보를 삭제합니다. 정산을 위해 운영자는 신청·연결 번호와 금액, 상태, 시각 및 대조 이력을 확인하고 엑셀로 보관할 수 있습니다. 계좌, 메일 주소, 증빙, 응원 글은 엑셀에 포함되지 않습니다. 마감 후 이의 처리가 끝나면 운영자가 개인별 정보를 삭제하고 합계만 남깁니다. Firebase 계정 삭제는 별도로 요청해 주세요. 동의를 거부할 수 있으며 필수 정보 없이는 진행할 수 없습니다. 회원은 Firebase로 확인한 계정의 변환값으로 여러 기기에서 내역을 확인합니다. 로그인 정보는 현재 탭에서 최대 12시간 유지되며 로그아웃으로 종료할 수 있습니다. 비회원은 별도 개인 조회키를 이 브라우저에 저장하며 로그인해도 비회원 내역은 계정에 자동으로 합쳐지지 않습니다. 정정·취소·삭제 요청은 운영 문의처로 연락해 주세요."

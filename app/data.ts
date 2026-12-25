import type {ReviewReason} from './suwings-reasons'
import type {FeedbackCount} from './enrollment-feedback'
export type Config = {urgent:string;urgentId:string;responseMinutes:number;name:string; place:string; date:string; contact:string; cap:number; accepting:number; funding:number; rev:number; notice:string;requireCode:number;kakao:string;stage:string}
export const defaults:Config = {urgent:'',urgentId:'',responseMinutes:30,name:"삼육대학교 학생총회", date:"",place:"",cap:0,contact:"", accepting:0,funding:0,rev:0,notice:"",requireCode:1,kakao:"",stage:'pre'};
export type TripSlot={region?:string;opensAt?:number|null;closesAt?:number|null;occupancy?:number;fullTeams?:number;confirmedTeams?:number;id:string;destination:string;departure:number;state:'open'|'paused';meeting?:string;sign?:string}
export type TeamInfo={trip:string;team:number;size:number;present:number;leader?:boolean;hasLeader?:boolean;confirmed?:boolean;settlementId?:string|null}
export type MyTrip=TripSlot&Omit<TeamInfo,'trip'>&{stamp:string;arrived:number;meeting:string;sign:string;waitingTeam?:number|null}
export type TaxiState={slots:TripSlot[];verified:boolean;current:MyTrip|null;groups:TeamInfo[];settlement?:{id:string;leader:boolean;destination:string;departure:number;team:number;size:number}|null}
export const states = {pending:"증빙 검토 중", ready:"후원 대기", offered:"학생 동의 대기",authorized:"송금 대기",sent:"수령 확인 중",hold:"확인 필요",done:"수령 완료",rejected:"반려",cancelled:"취소",partial:"일부 수령 마감",unconfirmed:"미확인 종료"} as const;
export type State=keyof typeof states
export type Reconciliation={version:number;checked:boolean;at:number}
export type ReconciliationEvent=Reconciliation&{id:string;amount:number}
export const disputeCategories={missing:'미입금',amount:'금액 차이',duplicate:'중복 송금',account:'계좌 오류',fraud:'부정 수급 의심',other:'기타'} as const
export type Answer=''|'none'|'paid'|'issue'
export type Dispute={
 id:string;ref:string;parent:string;amount:number;role?:'student'|'donor'|'operator'|'legacy';mine?:'student'|'donor'
 category:keyof typeof disputeCategories;state:'open'|'review'|'paid'|'released'|'cancelled'|'unconfirmed'
 opened:number;reviewed:number;closed:number;studentAnswer:Answer;donorAnswer:Answer;studentAt:number;donorAt:number
 version:number;detail?:string;resolution?:string;legacyDirect?:boolean
}
export function validDisputeText(text:string){
 const v=text.normalize('NFKC').trim()
 return v.length>=2&&v.length<=160&&!/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f]|@|(?:https?:|www\.|[a-z0-9-]+\.(?:com|kr|net|org|me|io|app|site|co|ly|gg|link)\b)|\d(?:[\s.()+-]*\d){6}/i.test(v)
}
export type RecordView = {practiceTrip?:string;taxiOverlap?:boolean;accountOpenedAt?:number|null;paused?:boolean;risk?:string[];riskCheckedAt?:number;reconciliation?:Reconciliation;expiresAt?:number;id:string; created:number; changed:number; state:State; amount:number; rev:number; inbound?:number; outbound?:number; proof?:number; note?:string; sender?:string;verifiedCode?:boolean;byMail?:boolean;cheer?:string;alumni?:boolean;settlement?:string;warnings?:string[];received?:number;remaining?:number;parts?:RecordView[];parent?:string;fullAmount?:number}
export type MailDeliveryState={
 delivered:number;pending:number;failed:number;configured:boolean
 reasons:Array<{label:string;count:number}>
}
export type MailCapacityState={
 used:number;limit:number;until:number;pausedUntil:number;resetAt:number
 manualPaused:boolean;pauseRevision:number;signupUsed:number;signupLimit:number;recent:number;turnstile:boolean
 blocked:{rate:number;bot:number;quota:number;pause:number;burst:number}
 hours:Array<{start:number;sent:number;blocked:number}>
 delivery?:MailDeliveryState|null
}
export type MailState={open:boolean;verified:boolean;school?:boolean;apiKey?:string;pilot?:'code'|'link'|'school';legacyKey?:boolean;manager?:{connected:boolean;rev:number;total:number;project:string;legacy:boolean;preset?:boolean;capacity?:MailCapacityState}}
export type MemberKind='student'|'alumni'
// 'alumni' is an approved graduate. Only 'approved' means a current student.
export type Evidence={id:string;kind:MemberKind;state:'pending'|'approved'|'alumni'|'rejected';updated:number;note:string;hint:string;cleanup?:boolean;reason?:ReviewReason}
// Change this only when the enrollment upload format becomes incompatible.
export const enrollmentFormat='suwings-v1'
// An older Worker must reject a manually selected card, never auto-approve it.
export const selectedFormat='suwings-selected-v1'
export type MemberBreakdown={
 automatic:number;manual:number;unsubmitted:number;studentPending:number;alumniPending:number;rejected:number;legacy:number
}
export type EnrollmentState={
 feedback?:FeedbackCount[]
 state:'none'|Evidence['state'];format?:string;kind?:MemberKind;note?:string
 queue?:Evidence[];approvedStudents?:number;approvedAlumni?:number
 breakdown?:MemberBreakdown;reviewReasons?:Partial<Record<ReviewReason,number>>
}
export const phases={pre:'사전 인증',event:'총회 당일',return:'귀가 동행',settle:'후원·정산',closed:'행사 종료'} as const
export type Phase=keyof typeof phases
export type RideNotice={id:string;ref:string;kind:'approved'|'rejected'|'matched'|'accepted'|'sent'|'received'|'reported'|'reviewing'|'answered'|'released'|'resolved'|'expired'|'reminder'|'unconfirmed'|'reopened';role:'student'|'donor';amount:number;at:number;read:boolean}
export type FundingRange={range:'under5'|'5to10'|'10to20'|'over20';count:number;amount:number}
export type FundingSummary={waiting:FundingRange[];progress:FundingRange[];done:FundingRange[]}
export type ProofStorage={
 r2:boolean;d1Bytes:number;d1Limit:number;d1Count:number
 reviewPending:number;retryPending:number
}
export type Dashboard={proofStorage?:ProofStorage;matchVersion?:number;paymentReady?:boolean;disputes?:Dispute[];reconciliationLog?:ReconciliationEvent[];fundingBoard?:FundingSummary;inbox:RideNotice[];serverNow:number;matchOps?:{expired:number};config:Config; admin:boolean; stats:{waiting:number; total:number; done:number;progress:number}; mine:RecordView[]; giving:RecordView[]; queue:RecordView[]; tickets:string[];taxi:TaxiState;mail:MailState;enrollment:EnrollmentState;alerts?:boolean}
export const empty:Dashboard={inbox:[],serverNow:0,config:defaults,admin:false,stats:{waiting:0,total:0,done:0,progress:0},mine:[],giving:[],queue:[],tickets:[],taxi:{slots:[],verified:false,current:null,groups:[]},mail:{open:false,verified:false},enrollment:{state:'none'}}
// Signed-in alumni may sponsor, but student aid and shared taxis stay closed to them.
export const alumniAccount=(d:Pick<Dashboard,'mail'|'enrollment'>)=>d.mail.verified&&(d.mail.school===false||d.enrollment.state==='alumni')
export const won=(amount:number)=>amount.toLocaleString('ko-KR')+'원'
export const showCode=(str:string)=>str.toUpperCase().match(/.{1,4}/g)?.join('-')
export const resendNotice="학교 메일 인증번호를 요청하면 발송을 위해 이메일 주소와 번호가 담긴 메일 본문을 미국의 Resend로 전송합니다. Resend는 이를 최대 30일간 보관합니다. 비밀번호는 Resend로 보내지 않습니다. 요청이 몰리거나 반복되면 Cloudflare Turnstile이 브라우저와 접속 정보를 확인합니다. 원하지 않으면 Firebase 링크를 선택하세요."
export const photoNotice="검토용 사진은 Cloudflare의 비공개 저장소(R2 또는 D1)에 보관하며 운영자만 열람할 수 있습니다. 검토가 끝나거나 신청이 취소되면 즉시 삭제를 시도합니다. 삭제에 실패한 건은 매시간 나누어 다시 처리합니다. 업로드 오류 등으로 접수 기록에 연결되지 않은 R2 사진은 업로드 24시간 뒤부터 정리합니다."
export const alumniGuide="졸업증명서나 학위증 사진에 학교명과 졸업 또는 학위 수여 사실만 남겨 제출하세요. 이름·생년월일·학번·학위번호 등 개인정보는 미리 가려 주세요. 운영자가 사진을 직접 확인하고 동문으로 승인합니다."
export const alumniNotice="동문 인증에는 학번이나 학위번호가 필요하지 않습니다. 같은 사진으로 중복 인증하는 것을 막기 위해 졸업 증빙 사진의 변환값과 졸업 확인 결과를 행사 마감 정리 때까지 보관합니다. 이전 방식으로 승인된 동문의 학번 또는 학위번호 변환값도 그때까지 남아 있을 수 있습니다."

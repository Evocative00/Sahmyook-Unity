import type {ReviewReason} from './suwings-reasons'
import type {ReceiptReview} from './kakao-claim'
import type {FeedbackCount} from './enrollment-feedback'
export type Config = {ktxMode?:string;urgent:string;urgentId:string;responseMinutes:number;name:string; place:string; date:string; contact:string; cap:number; accepting:number; funding:number; rev:number; notice:string;requireCode:number;kakao:string;stage:string}
export const defaults:Config = {urgent:'',urgentId:'',responseMinutes:30,name:"삼육대학교 학생총회", date:"",place:"",cap:0,contact:"", accepting:0,funding:0,rev:0,notice:"",requireCode:1,kakao:"",stage:'pre'};
export type TaxiDirection='inbound'|'outbound'
export type TaxiSignal='here'|'walking'|'late'|'looking'|'calling'|'cancel'|'ready'
export type TaxiPeer={alias:string;me:boolean;leader:boolean;arrived:boolean;approved:boolean;ready:boolean;signal:TaxiSignal|null;fallback?:boolean}
export type TaxiSettlement={id:string;leader:boolean;direction:TaxiDirection;destination:string;departure:number;team:number;size:number}
export type TaxiAlert={id:string;trip:string;destination:string;direction:TaxiDirection;departure:number;team:number;reason:'unsafe'|'missing'|'other';at:number}
export type TaxiRoom={team:number;size:number}
// destination is the station on either leg. Campus is the other endpoint.
export type TripSlot={reservedStations?:string[];direction:TaxiDirection;selfService:boolean;region?:string;opensAt?:number|null;closesAt?:number|null;occupancy?:number;fullTeams?:number;confirmedTeams?:number;rooms?:TaxiRoom[];id:string;destination:string;departure:number;state:'open'|'paused';meeting?:string;sign?:string}
export type TeamInfo={trip:string;team:number;size:number;present:number;leader?:boolean;hasLeader?:boolean;confirmed?:boolean;settlementId?:string|null}
export type MyTrip=TripSlot&Omit<TeamInfo,'trip'>&{stamp:string;arrived:number;meeting:string;sign:string;waitingTeam?:number|null;roster?:TaxiPeer[];round?:string;pin?:string;pinUntil?:number;removable?:number;removalKey?:string}
export type TaxiState={slots:TripSlot[];verified:boolean;current:MyTrip|null;groups:TeamInfo[];settlement?:TaxiSettlement|null;currents?:MyTrip[];settlements?:TaxiSettlement[];alerts?:TaxiAlert[]}
export const states = {pending:"증빙 검토 중", ready:"후원 대기", offered:"학생 동의 대기",authorized:"송금 대기",sent:"수령 확인 중",overdue:"송금 확인 필요",hold:"확인 필요",done:"수령 완료",rejected:"반려",cancelled:"취소",partial:"일부 수령 마감",unconfirmed:"미확인 종료"} as const;
export type State=keyof typeof states
export type Reconciliation={version:number;checked:boolean;at:number}
export type ReconciliationEvent=Reconciliation&{id:string;amount:number}
export const disputeCategories={missing:'미입금',amount:'금액 차이',duplicate:'중복 송금',account:'계좌 오류',fraud:'부정 수급 의심',other:'기타'} as const
export type Answer=''|'none'|'paid'|'issue'
export type Dispute={
 id:string;ref:string;parent:string;amount:number;role?:'student'|'donor'|'operator'|'legacy'|'auto';automatic?:1|null;mine?:'student'|'donor'
 category:keyof typeof disputeCategories;state:'open'|'review'|'paid'|'released'|'cancelled'|'unconfirmed'|'restored'
 opened:number;reviewed:number;closed:number;studentAnswer:Answer;donorAnswer:Answer;studentAt:number;donorAt:number
 version:number;detail?:string;resolution?:string;legacyDirect?:boolean;canReleaseOnce?:boolean;canRestoreSent?:boolean;canReleaseUnopenedDispute?:boolean
}
export type DisputeParty='student'|'donor'
export type PartyHistory={ids:string[];rematches:{caseId:string;ref:string;at:number}[]}
export type DisputeHistory=Record<DisputeParty,PartyHistory[]>
// Expired or exceptionally released connection. Never carries account data.
export type TransferTimeout={
 id:string;parent:string;amount:number;mine?:'student'|'donor'
 openedAt?:number;deadline:number;expiredAt:number
 studentAnswer:''|'none'|'paid';studentAt:number;donorAnswer:''|'none'|'paid';donorAt:number
 releasedAt:number;releasedBy:''|'donor'|'operator'|'dispute'|'exception';note?:string
 lateAt:number;lateRole:''|'student'|'donor';lateAnswer:''|'none'|'paid'
 lateClosedAt:number;lateResult:''|'received'|'closed';lateNote?:string
 // Newer connections on the same claim. Operator only.
 successors?:number
}
export function validDisputeText(text:string){
 const v=text.normalize('NFKC').trim()
 return v.length>=2&&v.length<=160&&!/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f]|@|(?:https?:|www\.|[a-z0-9-]+\.(?:com|kr|net|org|me|io|app|site|co|ly|gg|link)\b)|\d(?:[\s.()+-]*\d){6}/i.test(v)
}
export type ClaimRestriction={note:string;at:number;appeal?:string;rev:number}
export type RecordView = {
 lateParking?:boolean
 duplicates?:{id:string;reason:string}[];receiptAmounts?:import('./receipt-amounts').ReceiptAmount[]
 safetyDecision?:{at:number;note:string;duplicate:boolean}
 restricted?:boolean;safetyHold?:boolean;reviewToken?:string;safetyReasons?:string[];hasReceiptRef?:boolean[]
 canReviewReceipt?:boolean;needsRematchPayout?:boolean;autoClosed?:boolean;receiptDueAt?:number;receiptMail?:boolean;parking?:boolean;payoutBalance?:boolean;payoutSharesLeft?:number;confirmPayout?:boolean;canRegisterPayout?:boolean;payoutRegistered?:boolean;payoutUntil?:number;legacyTransfer?:boolean;transferExpiresAt?:number;reportedAt?:number;timeout?:TransferTimeout;timeouts?:TransferTimeout[];frozen?:boolean;matchMail?:boolean;ktx?:{at:number|null;hold:string;coach?:boolean};receipts?:ReceiptReview[];practiceTrip?:string;taxiOverlap?:boolean;accountOpenedAt?:number|null;paused?:boolean;risk?:string[];riskCheckedAt?:number;reconciliation?:Reconciliation;expiresAt?:number;id:string; created:number; changed:number; state:State; amount:number; rev:number; inbound?:number; outbound?:number; proof?:number; note?:string; sender?:string;verifiedCode?:boolean;byMail?:boolean;cheer?:string;alumni?:boolean;settlement?:string;warnings?:string[];received?:number;remaining?:number;parts?:RecordView[];parent?:string;fullAmount?:number}
export type MailDeliveryState={
 delivered:number;pending:number;failed:number;configured:boolean
 reasons:Array<{label:string;count:number}>
 last24h:{delivered:number;bounced:number;reasons:Array<{label:string;count:number}>}
}
export type MailCapacityState={
 matchMail?:{receiptUsed?:number;used:number;limit:number;accepted:number;failed:number;skipped:number;paused:boolean}
 queued?:number
 used:number;limit:number;until:number;pausedUntil:number;resetAt:number
 manualPaused:boolean;pauseRevision:number;signupUsed:number;signupLimit:number;recent:number;turnstile:boolean
 blocked:{rate:number;bot:number;quota:number;pause:number;burst:number}
 hours:Array<{start:number;sent:number;blocked:number}>
 delivery?:MailDeliveryState|null
}
export type MailState={matchMail?:boolean;open:boolean;verified:boolean;school?:boolean;apiKey?:string;pilot?:'code'|'link'|'school';legacyKey?:boolean;manager?:{connected:boolean;rev:number;total:number;project:string;legacy:boolean;preset?:boolean;capacity?:MailCapacityState}}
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
export type RideNotice={id:string;ref:string;renewal?:boolean;rematch?:boolean;kind:'receiptNudge'|'receiptFinal'|'receiptClosed'|'photoInvite'|'payoutInvite'|'approved'|'rejected'|'matched'|'accepted'|'sent'|'received'|'reported'|'reviewing'|'answered'|'released'|'resolved'|'expired'|'reminder'|'unconfirmed'|'reopened'|'opened'|'overdue'|'unreceived'|'lapsed'|'late'|'lateClosed';role:'student'|'donor';amount:number;at:number;read:boolean}
export type FundingRange={range:'under5'|'5to10'|'10to20'|'over20';count:number;amount:number}
export type FundingSummary={waiting:FundingRange[];progress:FundingRange[];done:FundingRange[]}
export type FundingImpact={
 approved:number;confirmed:number;reported?:number;autoClosed?:number;reserved:number;needed:number;instantAmount:number;confirmAmount:number
 applicants:number;supported:number;waiting:number
}
export type ProofStorage={
 r2:boolean;d1Bytes:number;d1Limit:number;d1Count:number
 reviewPending:number;retryPending:number
}
export type Dashboard={
 lateParkingUntil?:number
 pendingReceiptExempt?:boolean
 restrictions?:(ClaimRestriction&{id:string})[];restriction?:ClaimRestriction
 ktxCheckinAt?:number;ktxMission?:import('./ktx-checkin').KtxMission;ktxQueue?:import('./ktx-checkin').KtxReview[];health?:import('./health').Health;
 receiptInquiry?:{id:string;message:string;kind?:'donorDelay'|'donorTransfer'|'studentDeposit';ref?:string}
  |{id:string;message:string;kind:'payoutRegistration';ref:string;amount:number}
 disputeHistory?:DisputeHistory
 verifiedMembers?:number
 myImpact?:{confirmed:number;students:number}
 fundingTotals?:{reported:number;confirmed:number;autoClosed:number}
 fundingImpact?:FundingImpact
 instantWaiting?:number;proofStorage?:ProofStorage;lapsed?:TransferTimeout[];matchVersion?:number;paymentReady?:boolean;disputes?:Dispute[];reconciliationLog?:ReconciliationEvent[];fundingBoard?:FundingSummary;inbox:RideNotice[];serverNow:number;matchOps?:{expired:number};config:Config; admin:boolean; stats:{waiting:number; total:number; done:number;progress:number}; mine:RecordView[]; giving:RecordView[]; queue:RecordView[]; tickets:string[];taxi:TaxiState;mail:MailState;enrollment:EnrollmentState;alerts?:boolean
}
export const empty:Dashboard={inbox:[],serverNow:0,config:defaults,admin:false,stats:{waiting:0,total:0,done:0,progress:0},mine:[],giving:[],queue:[],tickets:[],taxi:{slots:[],verified:false,current:null,groups:[]},mail:{open:false,verified:false},enrollment:{state:'none'}}
// Signed-in alumni may sponsor, but student aid and shared taxis stay closed to them.
export const alumniAccount=(d:Pick<Dashboard,'mail'|'enrollment'>)=>d.mail.verified&&(d.mail.school===false||d.enrollment.state==='alumni')
export const won=(amount:number)=>amount.toLocaleString('ko-KR')+'원'
export const showCode=(str:string)=>str.toUpperCase().match(/.{1,4}/g)?.join('-')
export const ktxConsent='삼육동행 자율 운영진은 택시 외 교통비 지원 자격과 사진 중복 여부를 확인하기 위해 계정별 미션과 발급·제출 시각, 현장 사진 한 장, 사진 비교용 변환값, 심사 결과를 처리합니다. 사진은 운영진만 검토하며 승인·반려 직후 삭제를 시도하고 실패하면 재시도합니다. 나머지 기록은 이의 처리 후 행사 마감 정리 때 삭제합니다. 동의를 거부할 수 있으며 현장 인증이 없으면 택시 외 교통수단이 포함된 신청 전체가 보류됩니다. 개인·조별 택시비만 신청하면 현장 인증이 필요하지 않습니다.'
export const resendNotice="학교 메일 인증번호를 요청하면 발송을 위해 이메일 주소와 번호가 담긴 메일 본문을 미국의 Resend로 전송합니다. Resend는 이를 최대 30일간 보관합니다. 비밀번호는 Resend로 보내지 않습니다. 요청이 몰리거나 반복되면 Cloudflare Turnstile이 브라우저와 접속 정보를 확인합니다. 원하지 않으면 Firebase 링크를 선택하세요."
export const photoNotice="검토용 사진은 Cloudflare의 비공개 저장소(R2 또는 D1)에 보관하며 운영자만 열람할 수 있습니다. 검토가 끝나거나 신청이 취소되면 즉시 삭제를 시도합니다. 삭제에 실패한 건은 매시간 나누어 다시 처리합니다. 업로드 오류 등으로 접수 기록에 연결되지 않은 R2 사진은 업로드 24시간 뒤부터 정리합니다."
export const alumniGuide="졸업증명서나 학위증 사진에 학교명과 졸업 또는 학위 수여 사실만 남겨 제출하세요. 이름·생년월일·학번·학위번호 등 개인정보는 미리 가려 주세요. 운영자가 사진을 직접 확인하고 동문으로 승인합니다."
export const alumniNotice="동문 인증에는 학번이나 학위번호가 필요하지 않습니다. 같은 사진으로 중복 인증하는 것을 막기 위해 졸업 증빙 사진의 변환값과 졸업 확인 결과를 행사 마감 정리 때까지 보관합니다. 이전 방식으로 승인된 동문의 학번 또는 학위번호 변환값도 그때까지 남아 있을 수 있습니다."
const taxiPrivacy="택시 동행에는 재학 인증 기록과 계정 식별값의 변환값을 사용해 방향별 중복 참여를 확인합니다. 이동 방향, 역, 회차 시각, 대기 인원과 모집 완료·출발 확정 조 수는 공개됩니다. 재학 인증을 마친 학생은 모집 중인 방을 고를 때 조 번호와 인원을 볼 수 있습니다. 집결 장소는 회차 참여자와 운영자가 확인합니다. 혼자 대기하면 같은 회차의 다른 조에 조 번호와 대기 사실이 보일 수 있습니다. 같은 조에는 임시 별명, 참여·도착 상태, 선택한 메시지, 대표 여부, 탑승 동의 여부와 출발 확정 후 정산 번호를 표시합니다. 탑승 확인번호는 대표 화면에서만 볼 수 있고 유효 시간은 5분입니다. 동행 신고 시 회차, 조 번호, 사유와 접수 시각을 운영자에게 전달합니다. 동행과 신고 기록은 이의 처리 후 행사 마감 정리 때 삭제합니다. 정보 처리에 동의하지 않으면 택시 동행에 참여할 수 없습니다."
export const privacy="삼육동행 자율 운영진은 신청과 후원 연결에 계정 식별값 또는 비회원 개인 조회키의 변환값, 금액, 가린 증빙과 후원자 표시명을 사용합니다. 선택 사항인 응원 글은 연결된 학생과 작성자에게만 보입니다. 금액대별 후원 건수와 합계는 공개됩니다. "+taxiPrivacy+" 회원가입 시 Firebase Authentication에서 계정과 이메일을 처리합니다. "+resendNotice+" 교통비 신청과 택시 동행에는 수윙스 재학 인증이 필요합니다. SU-WINGs 학적정보조회 화면에서 학번과 학적상태 두 칸만 기기에서 잘라 전송하고 서버에서 문자 인식(OCR)으로 확인합니다. 캡처 원본은 전송하지 않습니다. 학번은 중복 확인에 사용하고, 학적상태가 ‘재학’인 경우만 승인합니다. 자동 승인 시 이미지는 저장하지 않습니다. 판독이 어려워 검토를 요청하면 잘라낸 이미지와 판독이 어려웠던 사유를 운영자가 확인합니다. 처리 후에는 판독 사유별 건수만 개인과 연결하지 않고 행사 마감 정리 때까지 보관합니다. 삼육동행은 회원 이메일의 변환값, 재학생의 학번 변환값과 재학 인증 상태, 영수증의 종류와 중복 확인용 특징값, 추가 검토 시각과 조별 정산 기록을 사용합니다. " + alumniNotice + " KTX는 방향, 서울역·용산역·청량리역 도착 또는 출발 일시, 역과 실부담액을 마감 정리 때까지 보관합니다. 교내 주차비는 가린 영수증 또는 카드 결제 상세를 운영진이 직접 확인합니다. 이름, 차량번호, 카드번호와 다른 거래 내역을 가린 뒤 제출하세요. 주차비 신청 여부와 실부담액은 마감 정리 때까지 보관합니다. 시내버스·지하철과 시외·고속버스는 기기에서 가린 증빙을 읽고 이용 날짜·시각, 교통수단, 금액, 학교 인근 여부, 방향별 신청액, 시외·고속버스 출발 일시와 검토 사유를 운영 서버로 보내 마감 정리 때까지 보관합니다. 판독 원문은 전송하지 않습니다. 현장 인증은 별도 동의 후 진행합니다. "+ktxConsent+" 열람·정정·동의 철회 및 처리 중지 요청은 운영진 문의를 이용하세요. 택시비 신청 시 기기에서 카카오 T 이용 상세를 판독하고, 제출한 증빙 사진과 판독한 날짜·운행 시간·학교 위치 구분·금액을 운영 서버로 보냅니다. 판독이 어려우면 운영진이 사진을 직접 검토합니다. 사진 외에 택시 이용 방향과 검토 사유, 중복 확인용 변환값을 보관합니다. 중복 지원 방지를 위해 영수증별 신청·판독 금액, 사진의 특징값, 선택 입력한 결제 승인번호의 변환값과 검토 결과를 행사 마감 정리 때까지 보관합니다. 승인번호 입력값은 변환 후 원문으로 저장하지 않습니다. 운영진이 부정 수급을 확인하면 이번 행사 신규 신청·승인·후원 연결을 제한할 수 있습니다. 마이페이지에서 이의를 신청할 수 있으며 제한·이의·해제 사유와 시각은 마감 정리 때 삭제합니다. 인증된 동문이 로그인하고 후원하면 연결된 학생에게 동문 인증 표시가 보입니다. 송금·수령 문제 신고가 접수되면 신고 유형·내용, 당사자 답변, 처리 시각과 결과를 기록합니다. 신고 상세는 운영자만 볼 수 있고 유형·답변 상태·처리 결과는 두 당사자도 볼 수 있습니다. 검토용 사진에는 수윙스 이미지, 졸업 증빙, 영수증과 총회 현장 사진이 포함됩니다. "+photoNotice+" Cloudflare D1에 저장한 자료는 삭제 후에도 복구용 기록에 무료 플랜은 최대 7일, 유료 플랜은 최대 30일간 남을 수 있습니다. 후원 연결 메일을 선택하면 인증한 학교 주소를 신청별로 암호화해 보관하고, 알림 해제·신청 반려·취소·수령 완료·신청 마감 시 삭제합니다. 후원자가 연결되면 연결 안내를 보내며, 연결 종료 후 남은 금액을 다시 연결하려면 계좌 재등록이 필요하다는 안내를 보낼 수 있습니다. 수령 확인 메일을 추가로 선택한 경우에만 송금 알림 후 2시간·24시간이 지났을 때 미확인 건을 안내합니다. 선택한 알림을 보낼 때 학교 메일 주소와 안내문을 미국 Resend로 보내며 최대 30일간 보관됩니다. 메일을 받지 않아도 신청할 수 있고 마이페이지에서 변경할 수 있습니다. 송금 알림 후 48시간 동안 수령 확인이나 신고가 없는 일반 건은 미확인으로 자동 마감합니다. 자동 마감과 이후 정정 이력은 이의 처리 후 마감 정리 때까지 보관합니다. 참여자 알림함에는 건별 번호, 금액, 상태 변경 시각과 읽음 여부를 저장합니다. 브라우저 알림은 직접 허용한 탭에서만 사용합니다. 비회원의 반복적인 계좌 열람을 제한하기 위해 접속 IP의 일시적인 변환값과 즉시 연결 횟수를 10분 단위로 관리하고 만료 후 정리합니다. 비회원 요청이 몰리면 새 연결이 제한될 수 있습니다. 은행·예금주·본인 계좌번호는 교통비 송금에만 이용합니다. 새 신청마다 수령 계좌를 등록하고 수집·이용과 후원자에게 연결 즉시 제공하는 데 각각 동의해야 합니다. 각 동의를 거부할 수 있으며 거부하면 새 신청을 접수할 수 없습니다. 계좌는 해당 신청에 연결된 후원자에게 각 1회 송금용으로만 제공하며, 분할 후원자나 신원이 확인되지 않은 비회원도 포함됩니다. 신청 또는 별도 등록 시 잔액 전액까지 즉시 제공에 동의하면 등록 후 24시간 안에 신청 금액이 전부 배정될 때까지 연결되는 후원자에게 인원 제한 없이 계좌를 제공합니다. 분할 후원과 재연결을 포함하며 첫 열람도 같은 기한 안에만 가능합니다. 등록 정보는 암호화해 보관하며 전액 배정·반려·취소·마감·철회·등록 후 24시간 경과 시 향후 연결용 정보를 삭제합니다. 마이페이지의 등록 철회는 앞으로의 연결에만 적용됩니다. 기존 1인 또는 최대 3인 동의는 종전 범위와 기한을 유지합니다. 기존 신청 중 ‘학생 확인 후 후원’으로 연결된 경우에는 학생이 해당 연결에 계좌를 입력하고 개별 동의한 뒤에만 후원자에게 제공합니다. 기존 동의 대기용 계좌는 거절·연결 취소·동의 기한 만료 시 삭제합니다. 화면에서는 열 때마다 60초 후 계좌를 숨기고, 처음 열람한 때부터 최대 10분간 확인할 수 있습니다. 후원자는 송금 직후 또는 열람 후 10분 이내 중 더 이른 시점에 정보를 파기하고 다른 목적으로 이용하거나 전달하지 않아야 합니다. 계좌 사전 동의 시각과 사용 내역은 행사 마감 정리 때까지 보관합니다. 중복 송금을 막기 위해 계좌 정보의 최초 제공 시각과 송금 기한, 기한이 지난 뒤 양쪽이 답한 송금 여부, 운영자의 연결 해제·미확인 종료·재검토 사유 및 시각을 마감 정리 때까지 기록합니다. 송금 알림·수령 확인·분쟁 접수·연결 해제 또는 송금 제한시간 종료 시 해당 연결의 계좌 정보를 삭제합니다. 정산을 위해 운영자는 신청·연결 번호와 금액, 상태, 시각 및 대조 이력을 확인하고 엑셀로 보관할 수 있습니다. 계좌, 메일 주소, 증빙, 응원 글은 엑셀에 포함되지 않습니다. 마감 후 이의 처리가 끝나면 운영자가 개인별 정보를 삭제하고 합계만 남깁니다. Firebase 계정 삭제는 별도로 요청해 주세요. 동의를 거부할 수 있으며 필수 정보 없이는 진행할 수 없습니다. 회원은 Firebase로 확인한 계정의 변환값으로 여러 기기에서 내역을 확인합니다. 로그인 정보는 현재 탭에서 최대 12시간 유지되며 로그아웃으로 종료할 수 있습니다. 비회원은 별도 개인 조회키를 이 브라우저에 저장하며 로그인해도 비회원 내역은 계정에 자동으로 합쳐지지 않습니다. 정정·취소·삭제 요청은 운영 문의처로 연락해 주세요."

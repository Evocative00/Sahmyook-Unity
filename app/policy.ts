import {won,type Config} from './data.ts'

// Rules that several screens repeat. Change the wording here once.
// Amounts, dates and open or shut come from the event settings, never from this file.
// Which file holds which rule is listed in docs/frontend-backend-handoff.md.

export const noPromise='교통비는 자발적인 후원으로 지원되며, 후원 상황에 따라 신청 금액의 전부 또는 일부를 지원받지 못할 수 있습니다.'
export const taxiCost='택시비 지원은 후원 상황에 따라 달라질 수 있어요. 후원이 연결되지 않을 경우를 고려해 탑승 전 함께 부담할 비용을 정해 주세요.'
export const noTaxReceipt='기부금영수증은 발급되지 않습니다.'
export const unofficial='삼육동행은 삼육대학교 학생총회를 위해 학생·동문·시민이 자율적으로 운영하는 비공식 프로젝트입니다.'
export const fareModes='버스·지하철·철도·택시'
export const fareExcluded='무료 탑승, 환불이나 타 지원으로 돌려받은 금액'

/** `status` is the current state in words. The server has no opening or closing time to show. */
export const fareCriteria=(c:Pick<Config,'cap'>,status:string):[name:string,value:string][]=>[
 ['접수 상태',status],
 ['신청 대상','학교 이메일과 수윙스로 재학 인증을 마친 학생'],
 ['인정 교통수단',fareModes],
 ['신청 횟수','오는 길과 귀갓길 각각 한 번'],
 ['1인 최대 한도',(c.cap?won(c.cap):'추후 공지')+' (조별 택시비 포함)'],
 ['제출 자료','개인정보를 가린 교통비 영수증'],
 ['제외 금액',fareExcluded],
 ['지원 방식','운영진 검토 후 연결된 후원자가 직접 송금'],
]
/** Who does what in a shared taxi. */
export const taxiRoles:[name:string,duties:string[]][]=[
 ['대표 결제자',['택시비를 결제하고 영수증을 제출해요.','조원이 모두 도착을 표시하면 출발을 확정해요.','도착 후 실제로 부담한 금액을 조별로 한 번만 신청해요.']],
 ['함께 타는 학생',['탑승 전에 함께 부담할 비용을 정해요.','집결지에 도착하면 직접 도착을 표시해요.','같은 택시비는 따로 신청하지 않아요.']],
]
/** What the service is and is not, shown at the end of the guide. */
export const operation:[name:string,text:string][]=[
 ['운영 주체',unofficial+' 삼육대학교 공식 서비스가 아닙니다.'],
 ['지원 방식','운영진이 교통비 영수증을 검토하고, 연결된 후원자가 학생에게 직접 송금합니다. 삼육동행은 후원금을 보관하지 않습니다.'],
 ['지원 범위',noPromise],
 ['기부금영수증',noTaxReceipt],
]

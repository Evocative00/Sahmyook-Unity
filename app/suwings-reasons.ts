// The server derives exactly one category per accepted review request.
// Keep the vocabulary closed. No student text, scores or image data in analytics.
export const reasonLabels={
 labels:'학번·학적상태 항목명 불명확',
 digits:'학번 10자리 구분 어려움',
 status:'재학 글자 판독 불확실',
 position:'학적상태 위치·크기 확인 필요'
} as const
export type ReviewReason=keyof typeof reasonLabels
export const isReviewReason=(value:unknown):value is ReviewReason=>
 typeof value==='string'&&Object.hasOwn(reasonLabels,value)

export const retakeTips:Record<ReviewReason,string>={
 labels:'학적기본 왼쪽 표의 윗줄과 파란색 항목명이 모두 나오게 캡처해 주세요.',
 digits:'숫자가 붙거나 흐리지 않게 학적기본 표를 확대한 뒤 원본 캡처를 선택해 주세요.',
 status:'학적상태의 두 글자가 선명하게 보이도록 화면을 확대하고 원본 캡처를 선택해 주세요.',
 position:'학번부터 학적상태까지 표의 왼쪽과 오른쪽 경계가 잘리지 않게 다시 캡처해 주세요.'
}

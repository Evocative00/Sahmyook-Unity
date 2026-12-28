import type {TaxiDirection} from './data'

// Wording shared by the taxi screens. Change it here instead of in each component.
export const directionText:Record<TaxiDirection,string>={inbound:'학교로 가요',outbound:'집으로 가요'}
export const directionTag:Record<TaxiDirection,string>={inbound:'학교행',outbound:'귀가행'}

export const actionText={
 ready:'참여 확인',readyDone:'확인 완료',
 arrive:'도착했어요',arriveDone:'도착 완료',
 arriveSoon:'도착 표시는 출발 15분 전부터 할 수 있어요.',
}
export const leaveText={
 title:'동행에서 나갈까요?',
 body:'현재 참여 중인 동행에서 나가게 됩니다.',
 leader:'맡고 있던 대표 역할도 함께 해제돼요.',
 last:'마지막 한 명이 나가면 방이 사라져요.',
 open:'모집 중이면 다른 학생이 빈자리에 참여할 수 있어요.',
 stay:'계속 참여하기',confirm:'동행 나가기',busy:'나가는 중…',
 failed:'나가지 못했어요. 출발이 확정됐거나 조가 바뀌었는지 확인하고 다시 시도해 주세요.',
}
export const recruitText={
 open:'동행 모집하기',
 places:'운영진이 모집을 연 역에서만 만들 수 있어요.',
 meeting:'상세 집결 장소는 운영진이 정한 곳이에요. 모집한 뒤 화면에서 확인할 수 있어요.',
 seats:'나를 포함해 최대 4명',
 privacy:'역 출구나 공공시설처럼 누구나 아는 곳을 적어 주세요. 집 주소, 전화번호, 이름은 적지 마세요.',
 failed:'모집하지 못했어요. 같은 방향에 이미 참여했거나 모집 시간이 바뀌었는지 확인해 주세요.',
}
export const noAreaText={
 title:'해당 지역에는 모집 중인 동행이 없어요',
 help:'모집이 열리면 이 지역에서 볼 수 있어요. 지금은 다른 지역을 골라 주세요.',
 close:'확인',
}
export const emptyText={
 title:'선택한 조건에 맞는 동행이 없어요.',
 recruit:'원하는 시간과 장소로 직접 동행을 모집해 보세요.',
 reset:'조건 초기화',
}

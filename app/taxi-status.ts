import type {MyTrip} from './data'

type Meeting=Pick<MyTrip,'size'|'present'|'arrived'|'hasLeader'|'leader'>

// Display only. A team can still assemble and depart after recruitment closes.
export function taxiStatus(t:Meeting,closed:boolean){
 if(t.size<2)return closed
  ?{label:'일행 없음',title:'모집이 끝나 일행이 없어요.',help:'안내소에서 다른 귀가 방법을 확인하세요.'}
  :{label:'일행 기다리는 중',title:'한 명이 더 참여하면 연결돼요.',help:'출발 전까지 이 화면에서 인원을 확인해 주세요.'}
 if(!t.arrived)return {label:'집결 대기',title:'운영진에게 확인 코드와 조 번호만 보여 주세요.',help:'같은 조인지 확인한 뒤 도착을 표시해 주세요.'}
 if(t.present<t.size)return {label:'일행 도착 대기',title:'도착을 표시했어요.',help:'나머지 일행이 도착할 때까지 기다려 주세요.'}
 if(!t.hasLeader)return {label:'대표 선정 필요',title:'모두 도착했어요.',help:'택시비를 결제할 대표 한 명을 정해 주세요.'}
 return t.leader
  ?{label:'출발 확정 필요',title:'모두 도착했어요.',help:'일행 모두의 동의를 확인한 뒤 출발을 확정해 주세요.'}
  :{label:'출발 확정 대기',title:'모두 도착했어요.',help:'대표 결제자나 운영진이 출발을 확정할 때까지 기다려 주세요.'}
}

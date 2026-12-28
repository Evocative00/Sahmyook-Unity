// Day rates for this assembly. The operator checks the actual payment even
// when the driver did not receive the student rate.
// https://www.syu.ac.kr/school-life/parking/
export function parkingAmountNotice(amount:number){
 if(amount>20000)return '일반 주차 하루 최대 요금인 20,000원을 넘어요. 금액을 잘못 입력했거나 정기권 등 다른 결제가 포함됐는지 확인해 주세요.'
 if(amount>10000)return '학생증 제시 시 4시간 이상 주차 요금은 10,000원이에요. 학생 할인이 적용됐는지, 실제 결제액이 맞는지 확인해 주세요.'
 return ''
}

import {won} from './data'

/** Plain arithmetic of an equal split. It is neither a rule to split equally nor the amount that can be claimed. */
export function FareSplit({fare,people}:{fare:number;people:number}){
 return <section className="fare-split"><h3>택시비 분담 예시</h3>
  <dl>{[['총 택시비',won(fare)],['함께 탑승한 인원',people+'명'],['균등 분담 시 1인 부담액',won(Math.ceil(fare/people))]].map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
  <p className="small">실제 신청 가능 금액은 운영 기준에 따라 달라질 수 있습니다.</p>
 </section>
}

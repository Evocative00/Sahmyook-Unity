import {empty,type Config,type Dashboard} from '../../app/data'
import type {FinalReport,Notice} from '../../app/public-feed'

// Everything here is invented. Do not copy these texts or numbers into the settings of the real site.
type Sample={name:string;config?:Partial<Config>;stats?:Dashboard['stats'];notices?:Notice[];report?:FinalReport;split?:{fare:number;people:number};fail?:boolean}

const at=(time:string)=>Date.parse(time+'+09:00')
const info:Notice={id:'info',level:'info',title:'학생총회 교통비 신청 안내',body:'학생총회 당일 원활한 신청을 위해 재학 인증을 미리 완료해 주세요.',postedAt:at('2026-12-28T13:30'),link:{href:'#verify',label:'재학 인증 확인하기'}}
const caution:Notice={id:'caution',level:'caution',body:'현재 교통비 신청이 집중되어 검토가 지연되고 있습니다. 이미 신청한 경우 다시 제출하지 않아도 됩니다.',postedAt:at('2026-12-28T18:10'),editedAt:at('2026-12-28T18:40')}
const urgent:Notice={id:'urgent',level:'urgent',body:'택시 동행 집결 장소가 변경되었습니다. 공지 내용을 확인해 주세요.',postedAt:at('2026-12-28T20:05'),link:{href:'#taxi',label:'택시 동행 확인하기'}}
const long:Notice={id:'long',level:'info',title:'학생총회 오는 길과 귀갓길 교통비 영수증을 준비하는 방법과 신청 순서를 한 번에 정리한 안내입니다',body:'카드 결제 내역은 이용 날짜, 이용 시간대, 교통수단과 실제 결제 금액이 보이도록 캡처해 주세요.\n\n이름, 카드번호와 다른 거래는 가려 주세요. '.repeat(8).trim()}
const stats={waiting:0,progress:0,done:412,total:4820000}
const settled:Partial<Config>={stage:'closed',accepting:0,funding:0}
const report:FinalReport={total:4820000,students:318,supporters:146,gifts:412,claims:365,riders:88,teams:26,
 basis:['전달 완료 금액은 학생의 수령 확인이 완료된 교통비를 기준으로 집계했습니다.','분할 후원이 포함되어 신청 건수와 후원 건수는 다를 수 있습니다.'],countedAt:at('2027-01-08T18:00')}

export const samples:Record<string,Sample>={
 none:{name:'공지 없음'},
 info:{name:'일반 공지',notices:[info]},
 caution:{name:'주의 공지',notices:[caution]},
 urgent:{name:'긴급 공지',notices:[urgent]},
 several:{name:'여러 공지',notices:[urgent,caution,info,long]},
 long:{name:'긴 공지',notices:[long]},
 fail:{name:'조회 실패',fail:true},
 split:{name:'택시비 분담 예시',split:{fare:20000,people:4}},
 giving:{name:'신청 마감, 후원 진행',config:{stage:'settle',accepting:0,funding:1},stats:{waiting:7,progress:12,done:203,total:2410000}},
 settling:{name:'후원 마감, 정산 진행',config:{stage:'settle',accepting:0,funding:0},stats:{waiting:0,progress:9,done:388,total:4610000}},
 closed:{name:'행사 종료, 결과 공개 전',config:settled,stats},
 report:{name:'최종 결과',config:settled,stats,report},
 document:{name:'최종 결과와 보고서',config:settled,stats,report:{...report,document:'https://example.com/report'}},
 partial:{name:'일부 통계만 있음',config:settled,stats,report:{total:4820000,gifts:412,basis:report.basis}},
 zero:{name:'실제 0건',config:settled,report:{total:0,students:0,supporters:0,gifts:0}},
 large:{name:'큰 숫자',config:settled,stats,report:{...report,total:1284500000,students:12840,supporters:10233,gifts:32011,claims:15820,riders:4120,teams:1311,document:'https://example.com/report'}},
}
const key=new URLSearchParams(location.search).get('state')||''
export const sample:Sample|undefined=samples[key]
export const dashboard=():Dashboard=>({...empty,serverNow:at('2026-12-25T12:00'),fundingBoard:{waiting:[],progress:[],done:[]},
 config:{...empty.config,name:'삼육대학교 학생총회',date:'2026-12-28',place:'70주년기념관 대강당',cap:100000,contact:'https://open.kakao.com/o/sPreview',...sample?.config},
 stats:sample?.stats||empty.stats,mail:{open:true,verified:false,apiKey:'preview'}})

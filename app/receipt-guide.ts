/** Receipt guidance shown in the application form and in the FAQ. Edit the wording and the samples here only. */
export const receiptText={
 prepare:'이용 날짜와 시간대, 교통수단, 실제 결제 금액이 보이도록 준비해 주세요.',
 hide:'교통비 확인에 필요한 정보만 남기고 개인정보는 가린 후 제출해 주세요.',
 readable:'개인정보를 가린 뒤에도 이용 날짜와 결제 금액을 확인할 수 있어야 해요.',
 keepTitle:'남겨야 하는 정보',
 hideTitle:'가려야 하는 정보',
 notProof:'안내용 예시이며 실제 증빙으로 사용할 수 없습니다.',
 reviewed:'예시와 같은 종류라도 자동으로 인정되는 것은 아니에요. 제출한 영수증은 운영진이 확인해요.',
}
export const keepInfo=['이용 날짜','이용 시간대','교통수단','실제 결제 금액']
export const hideInfo=['이름·연락처','상세 주소','카드번호·계좌번호','관련 없는 다른 거래 내역','예약번호·좌석·QR 코드 등 확인에 필요 없는 정보']
export const maskSteps=[
 '휴대폰 사진 편집 기능을 이용해 개인정보 위에 불투명한 도형을 덮은 후 저장해 주세요.',
 '형광펜이나 반투명한 펜은 아래 글자가 비칠 수 있어 사용하지 말아 주세요.',
 '저장한 사진을 크게 열어 개인정보가 보이지 않는지 다시 확인한 뒤 첨부해 주세요. 원본 사진에는 개인정보가 그대로 남아 있어요.',
]

export type ReceiptSample={id:string;tab:string;title:string;way:string;amount:string;hidden:string[];code?:string;others?:boolean}
/** Fictional screens. Nothing here is taken from a real receipt or a real service. */
export const receiptSamples:ReceiptSample[]=[
 {id:'taxi',tab:'택시',title:'택시 이용 내역',way:'택시',amount:'18,500원',hidden:['이름','출발지·도착지 상세 주소','카드번호']},
 {id:'rail',tab:'철도',title:'열차 승차권 영수증',way:'철도',amount:'8,400원',hidden:['이름','예약번호','좌석','카드번호'],code:'QR 코드'},
 {id:'coach',tab:'시외·고속버스',title:'버스 승차권 영수증',way:'시외·고속버스',amount:'12,300원',hidden:['이름','예매번호','좌석','카드번호'],code:'QR·바코드'},
 {id:'transit',tab:'버스·지하철',title:'교통카드 이용 내역',way:'버스·지하철',amount:'1,550원',hidden:['이름','카드번호'],others:true},
]
export const sampleDate='20XX. XX. XX.',sampleTime='18:35'

/** The same fictional trip, once readable and once with the usual mistakes. */
export const receiptMistakes:{label:string;value?:string;problem:string}[]=[
 {label:'이용 날짜',problem:'날짜를 확인할 수 없어요'},
 {label:'교통수단',problem:'교통수단을 확인할 수 없어요'},
 {label:'결제 금액',problem:'결제 금액까지 가렸어요'},
 {label:'이름',value:'홍길동(가상)',problem:'개인정보가 그대로 보여요'},
 {label:'다른 거래',value:'편의점 3,200원',problem:'관련 없는 거래가 보여요'},
]

export const maskSteps=[
 '휴대폰 사진 편집 기능을 이용해 개인정보 위에 불투명한 도형을 덮은 후 저장해 주세요.',
 '형광펜이나 반투명한 펜은 아래 글자가 비칠 수 있어 사용하지 말아 주세요.',
 '저장한 사진을 크게 열어 개인정보가 보이지 않는지 다시 확인한 뒤 첨부해 주세요. 원본 사진에는 개인정보가 그대로 남아 있어요.',
]

export type ReceiptSample={id:'rail'|'coach'|'transit';tab:string;title:string;way:string;amount:string;hidden:string[];code?:string;others?:boolean}
/** Fictional examples only. The example direction never changes the claim. */
export const taxiExample={
 date:'2026.05.18',campus:'삼육대학교 정문',
 inbound:{time:'09:05 ~ 09:23',paid:'09:23',amount:'12,300원'},
 outbound:{time:'19:40 ~ 20:05',paid:'20:05',amount:'18,500원'},
}
export const receiptSamples:({id:'taxi';tab:string}|ReceiptSample)[]=[
 {id:'taxi',tab:'택시 (카카오 T만)'},
 {id:'rail',tab:'철도',title:'열차 승차권 영수증',way:'철도',amount:'8,400원',hidden:['이름','예약번호','좌석','카드번호'],code:'QR 코드'},
 {id:'coach',tab:'시외·고속버스',title:'버스 승차권 영수증',way:'시외·고속버스',amount:'12,300원',hidden:['이름','예매번호','좌석','카드번호'],code:'QR·바코드'},
 {id:'transit',tab:'버스·지하철',title:'교통카드 이용 내역',way:'버스·지하철',amount:'1,550원',hidden:['이름','카드번호'],others:true},
]
export const sampleDate='20XX. XX. XX.',sampleTime='18:35'

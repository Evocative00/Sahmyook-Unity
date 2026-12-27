'use client'

import {useRef,useState} from 'react'
import {ArrowUpRight,Check,ChevronRight,CircleHelp,Clock3,EyeOff,X} from 'lucide-react'
import './bus-guide.css'

type Route={name:string;steps:string[];link?:[string,string]}

// The steps refer to the payment service where the ride was recorded.
const transitRoutes:Route[]=[
 {name:'KB국민카드',steps:[
  'KB Pay의 전체 메뉴에서 ‘카드’를 선택하세요.',
  '카드이용 → 카드이용내역 → 이용내역(매출전표)으로 이동하세요.',
  '조회조건을 ‘교통’으로 바꾸고 탑승일의 내역을 확인하세요.',
 ],link:['KB국민카드 안내','https://card.kbcard.com/SVC/DVIEW/HSCMCXPRISVC0156']},
 {name:'하나카드',steps:[
  '하나카드 홈페이지에 로그인하세요.',
  '마이페이지에서 ‘후불교통카드 이용내역 조회’를 여세요.',
  '탑승일에 이용한 버스·지하철 내역을 확인하세요.',
 ],link:['하나카드 안내','https://www.hanacard.co.kr/OSA10000010N.web']},
 {name:'우리카드',steps:[
  '우리카드 홈페이지에 로그인하세요.',
  'MY → 카드이용내역 → 교통/하이패스내역을 여세요.',
  '탑승일에 이용한 버스·지하철 내역을 확인하세요.',
 ],link:['우리카드 홈페이지','https://www.wooricard.com/']},
 {name:'NH농협카드',steps:[
  'NH농협카드 개인 홈페이지에 로그인하세요.',
  '마이 → 이용내역 → 교통카드 이용내역을 여세요.',
  '탑승한 날짜를 찾으세요. 모바일티머니로 탔다면 ‘후불하이패스/모바일티머니 이용내역’을 확인하세요.',
 ],link:['NH농협카드 홈페이지','https://card.nonghyup.com/servlet/IPCC0113.menu']},
 {name:'삼성카드',steps:[
  '삼성카드 홈페이지의 ‘소득공제/서류발급’을 여세요.',
  '‘후불교통·하이패스 이용내역 확인서’를 선택하고 로그인하거나 본인인증을 하세요.',
  '확인서에서 탑승일과 개별 이용 요금이 보이는 부분만 캡처하세요.',
 ],link:['삼성카드 서류 발급','https://www.samsungcard.com/personal/customer-service/smart-issue/UHPPCC1000M0.jsp']},
 {name:'BC카드',steps:[
  'BC카드 홈페이지에서 ‘교통카드이용내역’을 찾으세요.',
  '로그인 후 이용한 카드와 탑승일을 확인하세요.',
  '신청할 버스·지하철 이용 건과 요금이 보이게 캡처하세요.',
 ],link:['BC카드 안내','https://www.bccard.com/html/individual/card/detail/pop_traffic_card.html']},
 {name:'실물 티머니',steps:[
  '티머니 카드&페이 홈페이지에 로그인하세요.',
  '나의 티머니 → 사용 내역을 여세요.',
  '사용한 카드를 선택하고 탑승일의 내역을 확인하세요. 카드가 보이지 않으면 등록 여부를 확인하세요.',
 ],link:['티머니 카드&페이','https://pay.tmoney.co.kr/']},
 {name:'모바일티머니',steps:[
  '모바일티머니 앱에서 탑승할 때 쓴 카드를 여세요.',
  '카드의 이용 내역에서 버스·지하철 이용 건을 찾으세요.',
  '해당 날짜의 승하차 정보와 차감 금액이 보이게 캡처하세요.',
 ]},
 {name:'이즐',steps:[
  '이즐 앱에서 사용한 교통카드를 선택하세요.',
  '이용 내역에서 탑승일의 버스·지하철 내역을 찾으세요.',
  '이용 일시와 차감 금액이 보이게 캡처하세요.',
 ],link:['이즐 앱 안내','https://www.myezl.com/ezl/sub/ezl-app-update.do']},
 {name:'삼성월렛',steps:[
  '삼성월렛에서 ‘교통카드’를 여세요.',
  '티머니 또는 이즐 카드의 사용 내역에서 해당 날짜를 찾으세요.',
  '시각이나 승하차 장소 중 보이는 정보를 남겨 주세요. 금액이 없으면 해당 교통카드 앱에서 확인하세요.',
 ]},
 {name:'다른 카드',steps:[
  '결제한 카드사나 은행 앱을 여세요.',
  '메뉴에서 ‘후불교통’ 또는 ‘교통 이용내역’을 검색하세요.',
  '하루나 한 달 합계만 보이면 개별 탑승 건을 눌러 상세 내역을 확인하세요.',
 ]},
 {name:'지하철 1회권',steps:[
  '코레일 운영 전철역에서 1회용 교통카드를 구입할 때 자동발매기의 ‘현금영수증 자진발행’을 선택하세요.',
  '출력한 영수증에서 날짜와 운임이 보이게 사진을 찍으세요.',
  '돌려받는 카드 보증금은 빼고 실제 운임만 입력하세요.',
 ],link:['코레일 안내','https://info.korail.com/info/selectBbsNttList.do?bbsNo=205&key=817&pageIndex=10&searchCnd=all']},
]

const coachRoutes:Route[]=[
 {name:'버스타고',steps:[
  '버스타고 홈페이지에서 ‘조회/변경/취소’를 여세요.',
  '결제한 승차권의 ‘상세보기(+)’를 누르고 ‘영수증 출력’을 선택하세요.',
  '출발 일시와 구간, 결제 금액이 보이게 캡처하세요.',
 ],link:['버스타고 안내','https://www.bustago.or.kr/newweb/kr/support/faq/faq.do?faqNum=6']},
 {name:'다른 예매처',steps:[
  '예매한 앱이나 홈페이지에서 결제한 승차권을 찾으세요.',
  '상세 내역에서 영수증이나 결제 내역을 여세요.',
  '구간과 출발 일시, 실제 결제 금액을 확인할 수 없으면 예매처에 영수증을 요청하세요.',
 ]},
 {name:'현장 발권',steps:[
  '발권한 종이 승차권이나 매표소 영수증을 준비하세요.',
  '출발·도착 터미널, 출발 일시와 운임이 모두 보이게 찍으세요.',
  '첨부 전에 좌석, 예매번호, 카드 정보, QR 코드와 바코드를 가려 주세요.',
 ]},
]

export function BusGuide({coach}:{coach:boolean}){
 const modal=useRef<HTMLDialogElement>(null)
 const [selected,pick]=useState(0)
 const routes=coach?coachRoutes:transitRoutes
 const route=routes[selected]
 const title=coach?'승차권 영수증 찾기':'교통카드 이용 내역 찾기'
 return <>
  <button type="button" className="bus-help-open" aria-haspopup="dialog" onClick={()=>{
   modal.current?.showModal()
   modal.current?.scrollTo(0,0)
  }}>
   <CircleHelp size={17} aria-hidden="true"/>{coach?'영수증은 어디서 찾나요?':'이용 내역은 어디서 찾나요?'}<ChevronRight size={16} aria-hidden="true"/>
  </button>
  <dialog className="receipt-dialog bus-help" ref={modal} aria-label={title}>
   <div className="row"><strong>{title}</strong><button type="button" aria-label="닫기" onClick={()=>modal.current?.close()}><X size={22} aria-hidden="true"/></button></div>
   <h3>{coach?'어디서 발권했나요?':'어떤 카드나 앱을 사용했나요?'}</h3>
   <div className="bus-services" role="group" aria-label={coach?'발권처':'교통카드 종류'}>
    {routes.map(({name},i)=><button type="button" key={name} aria-pressed={selected===i} onClick={()=>pick(i)}>{name}</button>)}
   </div>
   <section aria-live="polite" aria-atomic="true">
    <h4>{route.name} 이용 방법</h4>
    <ol>{route.steps.map(s=><li key={s}>{s}</li>)}</ol>
    {route.link&&<a href={route.link[1]} target="_blank" rel="noopener noreferrer">{route.link[0]}<ArrowUpRight size={16} aria-label="새 창"/></a>}
   </section>
   <div className="bus-help-hint">
    {!coach&&<p><Clock3 size={17} aria-hidden="true"/>후불교통은 내역이 뜨기까지 며칠 걸릴 수 있어요. 마감 전까지 보이지 않으면 운영진에게 문의해 주세요.</p>}
    <p><EyeOff size={17} aria-hidden="true"/>{coach?'예매번호, 좌석, QR 코드와 바코드는 꼭 가려 주세요.':'신청할 구간만 남기고 이름, 카드번호, 상세 주소와 다른 거래는 가려 주세요.'}</p>
   </div>
  </dialog>
 </>
}

export function BusExample({coach,eventDate,outbound}:{coach:boolean;eventDate:string;outbound:boolean}){
 return <>
  <figure className="rx-card">
   <figcaption><span className="rx-tag">제출 예시</span><b>{coach?'시외버스 승차권 영수증':'교통카드 이용 내역'}</b></figcaption>
   <div className="rx-keep">
    <p><Check aria-hidden="true"/>남겨 주세요</p>
    <dl>
     <div><dt>{coach?'출발일':'이용일'}</dt><dd>{eventDate}</dd></div>
     {coach?<><div><dt>출발 → 도착</dt><dd>{outbound?'동서울 → 춘천':'춘천 → 동서울'}</dd></div>
      <div><dt>출발 시간</dt><dd>{outbound?'19:10':'10:20'}</dd></div>
      <div><dt>실제 결제 금액</dt><dd>12,300원</dd></div></>:
      <><div><dt>13:05 · 지하철</dt><dd>1,750원</dd></div>
       <div><dt>하차역</dt><dd>화랑대역</dd></div>
       <div><dt>13:12 · 버스 환승</dt><dd>0원</dd></div></>}
    </dl>
   </div>
   <div className="rx-hide">
    <p><EyeOff aria-hidden="true"/>가려 주세요</p>
    <dl><div><dt>이름, 카드번호</dt><dd><b className="rx-mask">가림</b></dd></div>
     <div><dt>{coach?'예매번호, 좌석':'상세 주소, 다른 거래'}</dt><dd><b className="rx-mask">가림</b></dd></div>
     {coach&&<div><dt>QR 코드, 바코드</dt><dd><b className="rx-mask">가림</b></dd></div>}</dl>
   </div>
   <p className="rx-stamp">가상의 예시로, 실제 증빙으로 사용할 수 없어요.</p>
  </figure>
  <p className="bus-example-note">{coach?'출발 전에도 결제한 승차권의 영수증을 올릴 수 있어요. 결제 내역이 없는 예약 화면이나 취소·환불한 표는 사용할 수 없어요.':
   '이 예시에서는 무료 환승을 제외한 1,750원만 신청해요. 왕복 내역이 한 장에 있으면 한 번에 신청하세요.'}</p>
 </>
}

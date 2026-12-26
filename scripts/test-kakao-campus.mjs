import assert from 'node:assert/strict'
import test from 'node:test'
import {campusReference,classifyCampus,isCampusLabel} from '../app/kakao-campus.ts'

function check(state,examples){
  for(const input of examples){
    const result=classifyCampus(input)
    assert.equal(result.state,state,input)
    if(state==='campus'){
      assert(isCampusLabel(result.label),input)
      assert.deepEqual(classifyCampus(result.label),result,input)
    }else assert.deepEqual(result,{state},input)
  }
}

test('교명, 교문, 택시 승하차 지점, 교내 주차 표기를 정규화한다',()=>{
  check('campus',[
    '삼육대학교','삼육대','삼 육 대 학 교','삼육대학','Sahmyook University','Sahmyook University Main Gate',
    '출발지 : 삼 육 대 학 교 정 문','도착 삼육대 동문(후문)','삼육대 후문 택시승하차장',
    '삼육대학교 정문 앞 카카오 T 택시 승차지점','삼육대 택시 승강장','삼육대학교 하차 구역',
    '오후 4:12  삼육대학교 정문정산소','삼육대학교 동문 주차정산소 22:01',
    '삼육대 주차장','삼육대학교 제1주차장 입구','삼육대학교 제1실습관 뒤 주차장',
    '삼육대학교 백주년기념관 지하주차장','삼육대 교내 주차장','삼육대학교 에덴관 앞',
  ])
  assert.equal(classifyCampus('삼육대 동문').label,'삼육대학교 후문')
  assert.equal(classifyCampus('삼육대 택시 승강장').label,'삼육대학교')
  assert.equal(classifyCampus('삼육대학생회관').label,'삼육대학교 학생회관')
})

test('공식 지도에 있는 교내 건물과 생활관을 교명과 함께 인식한다',()=>{
  const names=[
    '신학관','스미스관','국제교육관','SAY','사무엘관','에덴관(여학생생활관)','시온관(남학생생활관)',
    '살렘관','브니엘관','로뎀관','기숙사','학생생활관','생활관 브니엘관','생활관식당','교직원식당',
    '음악관','대강당','선교70주년기념관','제1실습관','창업보육센터','디자인관','아트 & 디자인관',
    '중앙도서관','에스라관','제1과학관','제2과학관','제３과학관','평생교육원','뉴스타트센터',
    '다니엘관','요한관','박물관','바울관','학생회관','대운동장','체육관','스포츠센터','솔로몬 광장',
    '100주년기념관','홍명기홀','대학교회','어린이집(아름동)','어린이집(다움동)',
  ]
  check('campus',names.map(name=>'삼육대학교 '+name))
})

test('교통안내와 노원구 자료에 있는 도로명, 지번 및 공개 대표 지점만 인정한다',()=>{
  assert.deepEqual(campusReference,{latitude:37.6433447,longitude:127.1088311})
  check('campus',[
    '서울특별시 노원구 화랑로 815 (공릉동, 삼육대학교)','화랑로 ８１５','서울 노원구 화랑로815',
    '삼육대학교 정문\n서울특별시 노원구 화랑로 815','서울 노원구 공릉동 26-21','공릉동 26번지 21호',
    '공릉2동 26 – 21 삼육대학교 중앙도서관','화랑로 815 (공릉동 26-21)','37.6433447, 127.1088311','37.643345 127.108831',
  ])
  for(const input of [
    '노원구 화랑로 815-1','화랑로 8150','화랑로 815번길 2','화랑로 8/15','화랑로 8 / 15','경주시 화랑로 815',
    '노원구 공릉동 26','공릉동 26-210','공릉동 26-21-1','공릉동 26-19','공릉동 2621',
    '37.643,127.109','37.6433547,127.1088311','127.1088311 37.6433447',
  ]) assert.notEqual(classifyCampus(input).state,'campus',input)
})

test('카카오 T 영문 주소와 삼육대 공식 영문 주소를 같은 학교로 인식한다',()=>{
  const address='815, Hwarang-ro, Nowon-gu, Seoul'
  for(const input of [
    address,address.replaceAll(' ',''),'815HwarangroNowonguSeoul',
    '８１５， HWARANG–RO， NOWON‑GU， SEOUL','815. Hwarang ro; Nowon.gu\nSeoul.',
    '815, Hwa rang-ro, No won-gu, Seo ul','815 Hwarang-ro Nowon-gu Seoul 01795 Rep. of KOREA',
    'Sahmyook University, '+address+', Republic of Korea','Seoul Nowon-gu Hwarang-ro 815 Sahmyook University',
  ]) assert.deepEqual(classifyCampus(input),{state:'campus',label:'삼육대학교'},input)
  assert.equal(classifyCampus('Sahmyook University Main Gate, '+address).label,'삼육대학교 정문')
  assert.equal(classifyCampus(address+' (East Gate)').label,'삼육대학교 후문')
  check('near',['Bus stop near '+address,address+' (opposite side)','Cafe, '+address])
  check('outside',['Sahmyook University Hospital, '+address])
})

test('영문 주소에서 비슷한 번지와 도로명, 다른 지역, 빠진 주소 정보를 구분한다',()=>{
  for(const input of [
    '815-1, Hwarang-ro, Nowon-gu, Seoul','8150HwarangroNowonguSeoul','1815HwarangroNowonguSeoul',
    'Seoul Nowon-gu Hwarang-ro 815-1','Seoul Nowon-gu Hwarang-ro 8150','8.15 Hwarang-ro Nowon-gu Seoul',
    '815 Hwarang-ro 1-gil, Nowon-gu, Seoul','815 Hwarang-ro, Seongbuk-gu, Seoul',
    '815 Hwarang-ro, Nowon-gu, Busan','815 Hwarang-ro','815 Hwarang-ro, Seoul',
    '815 Hwarang-ro, Nowon-gu, Seoul 01796','Sahmyook University 815-1, Hwarang-ro, Nowon-gu, Seoul',
  ]) assert.notEqual(classifyCampus(input).state,'campus',input)
})
test('영문 승차 지점과 후문 별칭을 인식하되 학교 밖 지점이나 OCR로 깨진 주소는 확인한다',()=>{
  const address='815, Hwarang-ro, Nowon-gu, Seoul'
  assert.equal(classifyCampus('Sahmyook Univ. Front Gate Taxi Pick-up Zone').label,'삼육대학교 정문')
  assert.equal(classifyCampus(address+' (Back Gate) Drop-off Point').label,'삼육대학교 후문')
  assert.equal(classifyCampus('삼육대학교 후문 Taxi Stand').label,'삼육대학교 후문')
  assert.equal(classifyCampus('Sahmyook University Central Library').label,'삼육대학교 중앙도서관')
  check('near',['Sahmyook Univ. Main Entrance Bus Stop','Opposite Sahmyook University Rear Gate','8I5 Hwarang-ro, Nowon-gu, Seoul'])
  check('outside',['Sahmyook Univ. Hospital Main Gate'])
  check('unknown',['Front Gate Taxi Pick-up Zone','East Entrance'])
})

test('학교 부근의 정류장, 상가, 불확실한 표기 및 교명 없는 건물은 검토 대상으로 둔다',()=>{
  check('near',[
    '삼육대앞','삼육대학교 입구','삼육대 정문 맞은편','삼육대 정문 건너편 택시승강장',
    '삼육대학교 정문 버스정류장','삼육대후문.논골.포레나아파트','삼육대 사거리','삼육대 동문회관',
    '삼육대 인근','카페 삼육대점','삼육대학교 근처 주차장','삼육대학교 정문에서 300m',
    '삼륙대학교','삼옥대 정문','화랑로 8I5','다니엘관','백주년기념관','브니엘관','바울관 앞',
  ])
})

test('타 대학, 병원, 초중고, 지하철역과 다른 주소를 구분한다',()=>{
  check('outside',[
    '삼육서울병원','삼육대병원','삼육대학교 부속병원','삼육서울병원 장례식장','삼육보건대학교 기숙사',
    '삼육보건대 정문','서울삼육고등학교','화랑로 815 태강삼육초등학교','삼육식품','삼육두유',
    '서울여대 학생회관','서울과학기술대학교 에덴관','고려대학교 백주년기념관','육군사관학교',
    '화랑대역 1번 출구','석계역','별내역 8호선','태릉입구역 7번출구','서울 노원구 화랑로 621',
  ])
})

test('양쪽 경로가 섞인 줄과 무관한 텍스트는 명확한 교내 지명으로 추측하지 않는다',()=>{
  check('unknown',['','...','정문','중앙도서관','주차장','기숙사','택시 승차장','택시 승하차구역','학생회관','결제 완료',
    '화랑대역 → 삼육대학교','출발 삼육대학교\n도착 강남역','삼육대학교'.repeat(100)])
  for(const value of [null,{},12,'삼육대 정문','삼육대학교 정문 ','삼육대학교 임의문구','삼육대학교 정문\n추가정보']){
    assert.equal(isCampusLabel(value),false)
  }
  assert.deepEqual(classifyCampus('삼육대학교 임의문구 010-0000-0000'),{state:'near'})
})

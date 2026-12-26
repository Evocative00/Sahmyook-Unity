// Classify one OCR endpoint on-device. Never return any part of the input as a label.
// Campus facilities: https://www.syu.ac.kr/about-sahmyook/college-guide/campusmap/
// Main gate and east/rear gate: https://www.syu.ac.kr/about-sahmyook/college-guide/directions/
// Address, parcel and representative point: https://www.data.go.kr/data/15124748/fileData.do
export const campusReference=Object.freeze({latitude:37.6433447,longitude:127.1088311})
const university='삼육대학교'
const namedHalls=[
  '백주년기념관','스미스관','사무엘관','에덴관','로뎀관','브니엘관','살렘관','시온관',
  '에스라관','다니엘관','요한관','바울관','뉴스타트센터','솔로몬광장','홍명기홀',
]
const facilities=[
  ...namedHalls,'정문','후문','주차장','생활관','신학관','국제교육관','SAY','다목적관',
  '대학교회','생활관식당','교직원식당','음악관','대강당','제1실습관','창업보육센터',
  '디자인관','실험동물실','목공실습실','온실','아트 & 디자인관','중앙도서관','제1과학관',
  '제2과학관','제3과학관','식품영양학과 실습실','학생상담센터','평생교육원','유치원',
  '박물관','학생회관','대학일자리본부','체육관','스포츠센터','외국인교수사택',
  '대운동장','어린이집','아름동','다움동',
]
const compact=(name:string)=>name.toLowerCase().replace(/[\s&]/g,'')
const places=new Map(facilities.map(name=>[compact(name),name]))
const aliases:Record<string,string[]>={
  정문:['maingate','frontgate','mainentrance'],후문:['동문','동문후문','후문동문','eastgate','reargate','backgate','eastentrance','rearentrance'],
  생활관:['기숙사','생활교육원','학생생활관','남학생생활관','여학생생활관','남자기숙사','여자기숙사','dormitory','residencehall'],
  에덴관:['에덴관여학생생활관'],시온관:['시온관남학생생활관'],
  백주년기념관:['100주년기념관','백주년관'],대강당:['선교70주년기념관','70주년기념관'],
  제1과학관:['1과학관'],제2과학관:['2과학관'],제3과학관:['3과학관'],제1실습관:['1실습관'],
  중앙도서관:['도서관','centrallibrary','library'],체육관:['체육관스포츠센터','gymnasium'],
  학생회관:['studentcenter','studentunionbuilding'],주차장:['parkinglot'],
  대운동장:['운동장'],아름동:['어린이집아름동'],다움동:['어린이집다움동'],
}
for(const [place,names] of Object.entries(aliases))for(const name of names)places.set(name,place)

const publicLabels=new Set([university,...facilities.map(place=>university+' '+place)])
export function isCampusLabel(value:unknown):value is string{
  return typeof value==='string'&&publicLabels.has(value)
}

type Endpoint={state:'campus';label:string}|{state:'near'|'outside'|'unknown';label?:never}
const campus=(place?:string):Endpoint=>({state:'campus',label:place?university+' '+place:university})

// https://www.syu.ac.kr/eng/about-sahmyook/location/
// Match both published street-address orders, including the district and city.
const englishAddress=/(?:815-?hwarang-?ronowon-?guseoul|seoulnowon-?guhwarang-?ro-?815)(?:01795)?(?:(?:rep(?:ublic)?of|south)?korea)?/

// A single reference point is not a campus boundary. Only recognize the published
// coordinates themselves, allowing for decimal rounding in a displayed address.
function atReference(text:string){
  const pair=/^(37\.\d{5,7})\s*[,/ ]\s*(127\.\d{5,7})$/.exec(text)
  return pair&&campusReference.latitude.toFixed(pair[1].length-3)===pair[1]&&
    campusReference.longitude.toFixed(pair[2].length-4)===pair[2]
}

export function classifyCampus(text:string):Endpoint{
  if(typeof text!=='string'||text.length>240)return {state:'unknown'}
  const raw=text.normalize('NFKC').trim()
    .replace(/^(?:(?:오전|오후)\s*)?(?:2[0-3]|[01]?\d):[0-5]\d\s+/,'')
    .replace(/\s+(?:(?:오전|오후)\s*)?(?:2[0-3]|[01]?\d):[0-5]\d$/,'')
  if(atReference(raw))return campus()
  // Avoid inferring the endpoint from both sides of an unsplit route.
  const joined=compact(raw)
  if(/[→←↔⇢]|->|출발.*도착|도착.*출발|\d[.,·/:;|]+\d/.test(joined))return {state:'unknown'}
  const s=joined
    .replace(/[·•:：,.;()【】[\]「」|/]+/g,'')
    .replace(/[–—−‐]/g,'-')
    .replace(/^(?:출발지?|도착지?|승차지?|하차지?|탑승지?)/,'')
  if(!s)return {state:'unknown'}
  // Other institutions can share the 삼육 name, even the same street address.
  if(/병원|의료원|장례식장|삼육보건|초등학교|중학교|고등학교|삼육중고|삼육어학원|삼육재활|삼육식품|삼육두유|hospital|medicalcenter/.test(s))
    return {state:'outside'}
  const school=/삼육대(?:학교|학(?!생))?|sahmyook(?:university|univ)/
  const withoutAddress=s.replace(englishAddress,'')
    .replace(/화랑로815(?![\d.-]|번길|길)|공릉2?동26(?:-21|번지21호)(?![\d.-])/g,'')
  const anchored=school.test(s)||s!==withoutAddress
  // Keep all unmatched text. A nearby shop, bus stop or opposite curb must
  // not become a campus endpoint simply because its name includes the school.
  const tail=withoutAddress.replace(school,'')
    .replace(/서울(?:특별시|시)?|노원구|공릉2?동/g,'')
    .replace(/^(?:교내|캠퍼스|본교)/,'')
    .replace(/(?:카카오t?)?(?:택시)?(?:승하차|승차|하차|탑승|승강)(?:지점|구역|장소|장|지|대|존)?(?:앞)?$/,'')
    .replace(/(?:kakaot)?(?:taxi)?(?:pick-?up|drop-?off)(?:point|zone|area)?$/,'')
    .replace(/(?:택시승강장|taxistand)$/,'')
    .replace(/(?:주차)?정산소$/,'')
  const point=tail.replace(/(?:출입구|입구|앞|옆|뒤)$/,'')
    .replace(/(?:앞|뒤|옆)?(?:지하|지상)?주차장$/,'')
    .replace(/^(?:기숙사|생활관)(?=시온관|에덴관|브니엘관|살렘관)/,'')
  if(anchored){
    if(!tail)return campus()
    if(/^(?:제?\d+|지하|지상|교내)?주차장(?:입구|출입구|앞)?$/.test(tail))return campus('주차장')
    const place=places.get(point)
    if(place)return campus(place)
    if(s==='삼육대학교회')return campus('대학교회')
    return {state:'near'}
  }
  if(/서울여대|서울과기대|육군사관학교|카이스트|(?:입구|[^구])역(?:\d호선)?(?:\d+번?출구|환승센터|광장|입구)?$/.test(s))
    return {state:'outside'}
  // Shared building names alone, abbreviated/misread school names and uncertain
  // numbers can prompt review, never a positive school match.
  if(namedHalls.includes(places.get(point)??'')||
     /삼육(?:정문|후문)|삼유대|삼육태|삼륙대|삼옥대|화랑로8[il]5|공릉2?동26-|8[1il]5-?hwarang-?ro|sahmyook/.test(s))
    return {state:'near'}
  if(/(?:[가-힣]{2,}(?:로|길|동|리)\d+|[가-힣]{2,}대(?:학교|정문|후문|기숙사|학생회관)|아파트|공항|터미널|시청|구청)/.test(s))
    return {state:'outside'}
  return {state:'unknown'}
}

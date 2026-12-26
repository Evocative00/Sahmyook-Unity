import {classifyCampus} from './kakao-campus.ts'

// Only additional, school-prefixed public landmark names. A single street,
// other institution, unqualified building or partial substring never suffices.
export function campusNames(input:unknown):string[]|null{
 if(!Array.isArray(input)||input.length>20)return null
 const names=new Map<string,string>()
 for(const item of input){
  if(typeof item!=='string'||item.length>60)return null
  const label=item.normalize('NFKC').trim().replace(/ +/g,' ')
  const key=label.toLowerCase().replaceAll(' ','')
  if(!/^[가-힣A-Za-z0-9 -]{5,60}$/.test(label)||
   !/^(?:삼육대학교|삼육대|sahmyookuniversity|sahmyookuniv)[가-힣a-z0-9-]{2,}$/.test(key)||
   /\d{4}|맞은편|건너|반대|정류|외부|인근|사거리|삼거리|병원|약국|아파트|편의점|카페|주유소|마트|상가|앞역|입구역|busstop|opposite|across|apartments?|cafe|store|hospital/.test(key)||
   classifyCampus(label).state!=='near')return null
  names.set(key,label)
 }
 return [...names.values()]
}

export function classifyWithNames(text:string,names:readonly string[]){
 const match=classifyCampus(text)
 if(match.state!=='near'||!names.length)return match
 const key=text.normalize('NFKC').toLowerCase().replace(/\s/g,'')
 return names.some(name=>name.toLowerCase().replaceAll(' ','')===key)?classifyCampus('삼육대학교'):match
}

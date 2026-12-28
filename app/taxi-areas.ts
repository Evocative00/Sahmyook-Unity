// Trips store the area name only. The direction is derived from this list.
export const directions=[
 {name:'서울',prefix:/^서울/,areas:['노원·도봉·강북','중랑·동대문·성북','광진·성동','종로·중구·용산','은평·서대문·마포','강서·양천·영등포','구로·금천·관악·동작','서초·강남','송파·강동']},
 {name:'경기·인천',prefix:/^(경기|인천)/,areas:['남양주·구리','의정부·양주','동두천·연천','포천','가평','양평','하남·경기광주','성남','이천·여주','용인','수원·화성·오산','평택·안성','안양·군포·의왕·과천','광명·시흥·안산','부천','인천','김포','고양·파주']},
]
export const otherDirection='기타'
// Seoul, Gyeonggi and Incheon are fully covered above, so only places outside
// the capital area are split further. Trips keep whatever name they already have.
export const otherAreas=['강원 춘천·원주','충남 천안·아산','충북 청주·충주','그 밖의 지역']
export const areaGroups=[...directions.map(({name,areas})=>({name,areas})),{name:otherDirection,areas:otherAreas}]

export function directionOf(area:string){
 if(!area)return ''
 return directions.find(d=>d.areas.includes(area)||d.prefix.test(area))?.name||otherDirection
}
// Area names typed by an operator follow the listed ones, so no trip is hidden.
export function areasIn(direction:string,used:string[]){
 const listed=directions.find(d=>d.name===direction)?.areas||[]
 return [...new Set([...listed,...used.filter(area=>directionOf(area)===direction)])]
}

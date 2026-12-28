import {ktxGestures} from './ktx-checkin.ts'

// The server and reviewer share these labels. Index by label so an illustration
// cannot drift from its mission when the display order changes.
const examples={
 '엄지 올리기 (따봉)':{hand:'thumb',pose:'따봉',instruction:'을 해 주세요'},
 '브이(V) 만들기':{hand:'v',pose:'브이(V)',instruction:'를 해 주세요'},
 '손가락 세 개 펴기':{hand:'three',pose:'손가락 세 개',instruction:'를 펴 주세요'},
 '주먹 쥐기':{hand:'fist',pose:'주먹',instruction:'을 쥐어 주세요'},
 '손바닥 펼치기':{hand:'palm',pose:'손바닥',instruction:'을 펴 주세요'}
} satisfies Record<typeof ktxGestures[number],{hand:string;pose:string;instruction:string}>

export function gestureExample(gesture:number){
 const label=ktxGestures[gesture]
 const example=examples[label]
 if(!example)return null
 return {...example,label,src:'/checkin-'+example.hand+'.svg'}
}

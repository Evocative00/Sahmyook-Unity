import type {Config} from './data'
import {eventDay} from './event-status.ts'
import {publicSiteUrl} from './site.mjs'

// Every word, picture and address that leaves the site when someone shares it.
// Only fixed public addresses are used. The current address, records and keys are never read here.

const picture=(name:string,alt:string)=>({url:publicSiteUrl+'og-'+name+'.png',width:1200,height:630,alt})
// Drawn from design/share-images.html. Platforms keep old pictures, so give a changed one a new file name.
export const shareImages={
 default:picture('default','오는 길부터 집에 닿을 때까지. 삼육대학교 학생총회 교통비 지원 프로젝트 삼육동행'),
 student:picture('student','12월 28일 삼육대학교 학생총회 교통비 신청 안내'),
 support:picture('support','학생들의 발걸음에 함께해 주세요. 삼육대학교 학생총회 교통비 후원'),
}
/** Tags in the first HTML, read by link previews. They cannot follow the event settings, so keep them neutral. */
export const siteMeta={
 name:'삼육동행',
 title:'삼육동행 | 삼육대학교 학생총회 교통비 지원',
 description:'12월 28일 삼육대학교 학생총회에 참여하는 학생을 위한 교통비 신청, 자율 후원 및 귀갓길 택시 동행 안내입니다.',
 url:publicSiteUrl,image:shareImages.default,
}

const links={home:publicSiteUrl,apply:publicSiteUrl+'#apply',give:publicSiteUrl+'#give',guide:publicSiteUrl+'#guide'}
export type Audience='default'|'student'|'support'
export const audiences:{id:Audience;name:string;hint:string}[]=[
 {id:'student',name:'학생에게 공유',hint:'교통비 신청과 택시 동행 안내'},
 {id:'support',name:'후원자에게 공유',hint:'동문과 시민의 후원 참여 안내'},
 {id:'default',name:'삼육동행 소개',hint:'서비스 전체 소개'},
]
type Settings=Pick<Config,'name'|'date'|'stage'|'accepting'|'funding'>
export type ShareMessage={
 title:string;description:string;image:typeof shareImages.default;url:string
 buttons:{title:string;url:string}[]
 /** Plain text for a community post or a group chat. */
 post:string
}

const unofficial='삼육동행은 학생·동문·시민이 자율적으로 운영하는 비공식 프로젝트입니다.'
const noPromise='교통비는 자발적인 후원으로 지원되며, 후원 상황에 따라 신청 금액의 전부 또는 일부를 지원받지 못할 수 있습니다.'
const guide={title:'이용 안내',url:links.guide}
const home={title:'삼육동행 바로가기',url:links.home}
const bullets=(...rows:string[])=>rows.map(row=>'- '+row).join('\n')
const post=(...parts:string[])=>parts.filter(Boolean).join('\n\n')
/** "12월 28일 ", or nothing when the operators have not set a date. */
function dayOf(date:string){
 const day=eventDay(date)
 if(day===null)return ''
 const at=new Date(day*86400000)
 return at.getUTCMonth()+1+'월 '+at.getUTCDate()+'일 '
}

/** Open or shut comes only from the server flags. The stage picks the wording, never whether something is open. */
export function shareMessage(audience:Audience,c:Settings):ShareMessage{
 const event=c.name||'삼육대학교 학생총회',when=dayOf(c.date)+event
 const intro={image:shareImages.default,url:links.home,buttons:[home,guide]}
 if(c.stage==='closed'){
  const thanks='삼육동행에 함께해 주신 모든 분께 감사드립니다.'
  return {...intro,title:siteMeta.title,description:thanks,post:post('[삼육동행]',thanks,'홈페이지\n'+links.home,unofficial)}
 }
 const over=c.stage==='settle'
 // The event is over and this side is shut, so there is nothing left to join.
 if(over&&!(audience==='student'?c.accepting:audience==='support'?c.funding:c.accepting||c.funding)){
  const check='교통비 신청 및 후원 내역을 확인해 주세요.'
  return {...intro,title:'삼육동행 | '+event+' 교통비 내역 안내',description:check,post:post('[삼육동행]',when+'에서 교통비를 신청하거나 후원하셨다면 내역을 확인해 주세요.','내역 확인\n'+links.home,unofficial)}
 }
 if(audience==='student'){
  const line=c.accepting
   ?({pre:'재학 인증을 마치면 교통비를 신청할 수 있어요.',event:'총회에 참여한 재학생의 교통비 신청을 받고 있어요.',return:'총회를 마치고 돌아가는 길의 교통비도 신청할 수 있어요.',settle:'이용한 교통비를 신청할 수 있어요.'} as Record<string,string>)[c.stage]||'재학 인증을 마치면 교통비를 신청할 수 있어요.'
   :({pre:'원활한 신청을 위해 재학 인증을 미리 준비해 주세요.',event:'총회에 참여한 재학생의 교통비 신청 방법을 확인해 주세요.',return:'귀갓길 교통비 신청과 택시 동행 안내를 확인해 주세요.'} as Record<string,string>)[c.stage]||'교통비 신청 방법을 확인해 주세요.'
  return {
   title:event+' 교통비 신청 안내',description:line+' 후원 상황에 따라 전부 또는 일부를 지원받지 못할 수 있어요.',
   image:shareImages.student,url:links.apply,buttons:[{title:c.accepting?'교통비 신청하기':'교통비 신청 안내',url:links.apply},guide],
   post:post(`[${event} 교통비 신청 안내]`,when+'에 참여하는 재학생을 위한 교통비 신청 및 귀갓길 택시 동행을 안내합니다.',bullets('학교 이메일 및 재학 인증','오는 길과 귀갓길 교통비 신청','귀갓길 택시 동행'),line,noPromise,'자세한 내용 및 신청 안내\n'+links.apply,unofficial),
  }
 }
 if(audience==='support'){
  const way='회원가입 없이 참여할 수 있으며, 운영진의 검토를 마친 교통비 신청과 연결된 후 학생에게 직접 송금하는 방식입니다.'
  return {
   title:'삼육대 학생들의 발걸음에 함께해 주세요',
   description:(c.funding?'회원가입 없이 후원하고, 연결된 학생에게 직접 송금해요.':'회원가입 없이 학생에게 직접 송금하는 후원 방법을 확인해 보세요.')+' 학생·동문·시민이 운영하는 비공식 프로젝트입니다.',
   image:shareImages.support,url:links.give,buttons:[{title:c.funding?'교통비 후원하기':'후원 방법 알아보기',url:links.give},{title:'삼육동행 소개',url:links.home}],
   post:post('[삼육동행 | 학생총회 교통비 후원 안내]',c.funding?when+'에 참여하는 학생들의 교통비 부담을 함께 덜어주실 분을 찾습니다.':when+' 교통비 후원 방법을 안내합니다.',way,c.funding?'학생들의 발걸음에 함께해 주세요.':'','후원 방법 안내\n'+links.give,unofficial),
  }
 }
 return {
  ...intro,title:'삼육동행 | '+event+' 교통비 지원',description:'오는 길부터 집에 닿을 때까지. 학생과 동문, 시민이 함께합니다. 교통비 신청 · 자율 후원 · 귀갓길 택시 동행',
  post:post('[삼육동행]','오는 길부터 집에 닿을 때까지.','교통비 부담으로 학생총회 참여를 망설이지 않도록 학생과 동문, 시민이 함께합니다.',bullets('학생총회 교통비 신청','자발적인 교통비 후원','귀갓길 택시 동행'),'자세한 내용\n'+links.home,unofficial),
 }
}

const kakaoLink=(url:string)=>({webUrl:url,mobileWebUrl:url})
/** Feed template of Kakao.Share.sendDefault. It takes two buttons and shows the title and description in four lines. */
export const kakaoFeed=(m:ShareMessage)=>({
 objectType:'feed',
 content:{title:m.title,description:m.description,imageUrl:m.image.url,imageWidth:m.image.width,imageHeight:m.image.height,link:kakaoLink(m.url)},
 buttons:m.buttons.map(b=>({title:b.title,link:kakaoLink(b.url)})),
})

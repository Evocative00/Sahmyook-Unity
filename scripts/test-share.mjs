import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {audiences,kakaoFeed,shareImages,shareMessage,siteMeta} from '../app/share-message.ts'

const base={name:'삼육대학교 학생총회',date:'2026-12-28',stage:'pre',accepting:0,funding:0}
const stages=['pre','event','return','settle','closed']
const every=[]
for(const {id} of audiences)for(const stage of stages)for(const accepting of [0,1])for(const funding of [0,1])
 every.push({id,c:{...base,stage,accepting,funding},m:shareMessage(id,{...base,stage,accepting,funding})})

test('공유 주소는 정해 둔 공개 화면만 쓴다',()=>{
 const allowed=new Set(['','#apply','#give','#guide'].map(path=>'https://sudonghaeng.kr/'+path))
 for(const {m} of every){
  for(const url of [m.url,...m.buttons.map(b=>b.url),...m.post.match(/https?:\S+/g)])assert.ok(allowed.has(url),url)
  assert.match(m.image.url,/^https:\/\/sudonghaeng\.kr\/og-(default|student|support)\.png$/)
 }
})
test('접수 중일 때만 신청과 후원을 바로 권한다',()=>{
 for(const {id,c,m} of every){
  const words=JSON.stringify(m)
  if(!c.accepting||c.stage==='closed')assert.doesNotMatch(words,/신청하기|신청할 수 있어요|신청을 받고/,id+c.stage)
  if(!c.funding||c.stage==='closed')assert.doesNotMatch(words,/후원하기|찾습니다/,id+c.stage)
  if(c.stage==='closed'||c.stage==='settle'&&!c.accepting&&!c.funding)assert.doesNotMatch(words,/함께해 주세요|미리/)
 }
 assert.equal(shareMessage('student',{...base,accepting:1}).buttons[0].title,'교통비 신청하기')
 assert.equal(shareMessage('support',{...base,funding:1}).buttons[0].title,'교통비 후원하기')
})
test('지원을 보장하거나 공식 서비스처럼 말하지 않는다',()=>{
 for(const {id,c,m} of every){
  assert.doesNotMatch(m.title+m.description+m.post,/전액|보장|지급|공식 (?:서비스|모금)|\d원|!/)
  assert.match(m.post,/비공식 프로젝트/)
  if(id==='student'&&c.accepting&&c.stage!=='closed')assert.match(m.description+m.post,/지원받지 못할 수 있/)
 }
})
test('행사 정보를 따르고 날짜가 없으면 날짜를 말하지 않는다',()=>{
 assert.match(shareMessage('student',{...base,date:'2027-01-05'}).post,/1월 5일 삼육대학교 학생총회에/)
 for(const date of ['','미정'])assert.doesNotMatch(shareMessage('student',{...base,date}).post,/\d+월|NaN/)
})
test('카카오 피드 템플릿이 받는 값만 만든다',()=>{
 for(const {m} of every){
  const feed=kakaoFeed(m)
  assert.deepEqual(Object.keys(feed),['objectType','content','buttons'])
  assert.deepEqual(Object.keys(feed.content),['title','description','imageUrl','imageWidth','imageHeight','link'])
  assert.ok(feed.buttons.length<=2)
  // Four lines hold the title and the description together.
  assert.ok(m.title.length<=32&&m.description.length<=75,m.title+m.description)
 }
})
test('공유 이미지는 실제 PNG이고 적어 둔 크기와 같다',()=>{
 for(const image of Object.values(shareImages)){
  const png=readFileSync(new URL('../public/'+image.url.split('/').pop(),import.meta.url))
  assert.equal(png.toString('latin1',1,4),'PNG')
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[image.width,image.height])
  assert.ok(png.length<300_000)
 }
 assert.equal(siteMeta.image,shareImages.default)
})

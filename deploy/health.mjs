import assert from 'node:assert/strict'
import {readdirSync} from 'node:fs'
import {publicUrl,workerUrl} from './guards.mjs'

// Probe the deployed Worker directly, independent of DNS caches for the public site.
const get=path=>fetch(new URL(path,workerUrl),{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10000)})

export function checkPreview(html,{allowPrevious=false}={}){
  const tags=key=>Array.from(html.matchAll(new RegExp('<meta property="og:'+key+'" content="([^"]+)"','g')),m=>m[1])
  const urls=tags('url')
  const base=allowPrevious && urls[0]===workerUrl.href ? workerUrl : publicUrl
  assert.deepEqual(urls,[base.href],'공유 미리보기 주소를 확인하세요.')
  assert.deepEqual(tags('image'),[new URL('suya.png',base).href],'공유 미리보기 이미지 주소를 확인하세요.')
}

export function homeAssets(){
  const files=readdirSync('dist/client/_next/static',{recursive:true})
  return ['chunks/Ride-','css/Ride.'].map(prefix=>{
    const matches=files.map(x=>x.replaceAll('\\','/')).filter(x=>x.startsWith(prefix) && /\.(js|css)$/.test(x))
    assert.equal(matches.length,1,'홈 화면 번들 구성을 확인하세요.')
    return '/_next/static/'+matches[0]
  })
}

// Avoid a plain GET /api, which can settle expired requests.
export async function smoke(expected=[]){
  const page=await get('/')
  assert.equal(page.status,200)
  const html=await page.text()
  assert(html.includes('삼육동행') && html.includes('public-header'),'홈 화면 응답 오류')
  // The version being replaced can still advertise its workers.dev URL.
  checkPreview(html,{allowPrevious:expected.length===0})
  for(const path of expected){
    assert(html.includes(path),'홈 화면이 새 파일을 참조하지 않습니다.')
    const asset=await get(path)
    assert.equal(asset.status,200)
    assert(asset.headers.get('content-type')?.includes(path.endsWith('.js')?'javascript':'css'))
    await asset.body?.cancel()
  }
  const denied=await get('/api?evidence=')
  assert.equal(denied.status,403)
  assert.match(denied.headers.get('cache-control')||'',/no-store/)
  assert.equal((await denied.json()).error,'열람 권한이 없습니다.')
  if(expected.length){
    assert.equal(page.headers.get('x-public-shell'),'1','홈 화면 사전 렌더링 누락')
    assert.match(page.headers.get('cache-control')||'',/no-store/)
    assert(!html.includes('data-owner-'))
    const login=await get('/admin')
    assert.equal(login.status,200,'운영자 로그인 화면을 열 수 없습니다.')
    assert.equal(login.headers.get('x-admin-shell'),'1','운영자 화면 사전 렌더링 누락')
    assert.match(login.headers.get('cache-control')||'',/no-store/)
    const loginHtml=await login.text()
    assert(loginHtml.includes('data-owner-login="true"')&&!loginHtml.includes('data-owner-console="true"'))
    const practice=await get('/api/practice?role=admin')
    assert.equal(practice.status,401,'운영자 전용 연습 접근 제한을 확인하세요.')
    assert.match(practice.headers.get('cache-control')||'',/no-store/)
    await practice.body?.cancel()
  }
}

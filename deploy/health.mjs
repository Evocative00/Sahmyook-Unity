import assert from 'node:assert/strict'
import {readdirSync} from 'node:fs'
import {url} from './guards.mjs'

const get=path=>fetch(new URL(path,url),{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10000)})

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
  assert(html.includes('삼육동행') && html.includes(url.href) && html.includes('public-header'),'홈 화면 응답 오류')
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
}

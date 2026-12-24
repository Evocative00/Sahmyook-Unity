// Draws public/og-default.png, og-student.png and og-support.png from design/share-images.html
// with the Chrome already on this computer. Set CHROME_PATH when it is installed elsewhere.
import {execFileSync} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const chrome=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome'].find(path=>path&&existsSync(path))
if(!chrome)throw Error('Chrome을 찾지 못했습니다. CHROME_PATH에 실행 파일 위치를 지정하세요.')
const source=new URL('../design/share-images.html',import.meta.url).href
const profile=mkdtempSync(join(tmpdir(),'share-images-'))
for(const name of ['default','student','support']){
 const file=fileURLToPath(new URL(`../public/og-${name}.png`,import.meta.url))
 execFileSync(chrome,['--headless=new','--disable-gpu','--hide-scrollbars','--allow-file-access-from-files','--force-device-scale-factor=1','--window-size=1200,630','--virtual-time-budget=4000',`--user-data-dir=${profile}`,`--screenshot=${file}`,source+'#'+name],{stdio:'ignore',timeout:60000})
 const png=readFileSync(file)
 console.log(`og-${name}.png`,png.readUInt32BE(16)+'x'+png.readUInt32BE(20),Math.round(png.length/1024)+'KB')
}

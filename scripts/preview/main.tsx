import {createRoot} from 'react-dom/client'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import '../../app/globals.css'
import Ride from '../../app/Ride'
import {dashboard,sample,samples} from './samples'

// No request leaves this page. Reading returns the sample and every other action is refused.
window.fetch=async(target,init)=>{
 const path=new URL(target instanceof Request?target.url:String(target),location.href).pathname
 if(sample?.fail)throw new TypeError('Failed to fetch')
 const read=path==='/api'&&(init?.method||'GET')==='GET'
 return new Response(JSON.stringify(read?dashboard():{error:'미리보기에서는 저장하지 않아요.'}),{status:read?200:503,headers:{'content-type':'application/json'}})
}
createRoot(document.getElementById('root')!).render(sample?<Ride/>:<main className="wrap"><section className="box stack">
 <h1>화면 미리보기</h1><p>공지와 숫자는 모두 지어낸 예시예요. 실제 서비스와 연결되지 않아요.</p>
 {Object.entries(samples).map(([key,{name}])=><a className="btn soft" key={key} href={'?state='+key+(key==='split'?'#taxi':'')}>{name}</a>)}
</section></main>)

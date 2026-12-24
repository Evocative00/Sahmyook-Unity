import {NotFound} from './NotFound'
export default function MissingPage(){
 return <><header className="public-header"><div className="wrap bar"><a className="brand" href="/"><img src="/syu.png" alt="삼육대학교" width="40" height="40"/>삼육동행</a></div></header>
 <main className="wrap"><div className="inner"><NotFound/></div></main></>
}

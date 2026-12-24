import type { Metadata } from "next";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import {siteUrl} from './site.mjs'
export const metadata: Metadata = {
 title:"삼육동행 | 삼육대 행사 교통비 지원",
 description:"삼육대 학생의 왕복 교통비를 함께 나누는 자율 운영 서비스입니다.",
 openGraph:{type:'website',locale:'ko_KR',title:'삼육동행 | 삼육대 행사 교통비 지원',description:'교통비 신청과 후원, 같은 방향 귀가 택시 동행에 참여하세요.',url:siteUrl,images:[{url:siteUrl+'suya.png',alt:'삼육대학교 수야'}]},
 robots: {index:false,follow:false},
 icons: {icon:"/favicon.svg"}
};
export default function RootLayout({ children }:{children: React.ReactNode}) {
 // The server cannot see the fragment. Without this, #me would flash the home shape until the script runs.
 return <html lang="ko" suppressHydrationWarning><body><script dangerouslySetInnerHTML={{__html:"if(!/^(#|#home)?$/.test(location.hash))document.documentElement.dataset.deep=''"}}/>{children}</body></html>
}

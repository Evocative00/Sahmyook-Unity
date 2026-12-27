import type { Metadata } from "next";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import {siteUrl} from './site.mjs'
export const metadata: Metadata = {
 title:"삼육동행 | 삼육대 행사 교통비 지원",
 description:"삼육대 학생의 왕복 교통비를 함께 나누는 자율 운영 서비스입니다.",
 openGraph:{type:'website',locale:'ko_KR',title:'삼육동행 | 삼육대 행사 교통비 지원',description:'교통비 신청과 후원, 학교행·귀가행 택시 동행 안내를 확인하세요.',url:siteUrl,images:[{url:siteUrl+'suya.png',alt:'삼육대학교 수야'}]},
 robots: {index:false,follow:false},
 icons: {icon:"/favicon.svg"}
};
export default function RootLayout({ children }:{children: React.ReactNode}) {
 return <html lang="ko"><body>{children}</body></html>
}

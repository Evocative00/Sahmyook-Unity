import type { Metadata } from "next";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import {siteMeta} from './share-message'
export const metadata: Metadata = {
 title:siteMeta.title,
 description:siteMeta.description,
 openGraph:{type:'website',locale:'ko_KR',siteName:siteMeta.name,title:siteMeta.title,description:siteMeta.description,url:siteMeta.url,images:[siteMeta.image]},
 twitter:{card:'summary_large_image',title:siteMeta.title,description:siteMeta.description,images:[siteMeta.image]},
 robots: {index:false,follow:false},
 icons: {icon:"/favicon.svg"}
};
export default function RootLayout({ children }:{children: React.ReactNode}) {
 // The server cannot see the fragment. Without this, #me would flash the home shape until the script runs.
 return <html lang="ko" suppressHydrationWarning><body><script dangerouslySetInnerHTML={{__html:"if(!/^(#|#home)?$/.test(location.hash))document.documentElement.dataset.deep=''"}}/>{children}</body></html>
}

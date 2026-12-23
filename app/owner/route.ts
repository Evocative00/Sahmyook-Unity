import {ownerAction} from '../owner-server'
export const dynamic='force-dynamic'
export async function POST(req:Request){
 try{return await ownerAction(req)}
 catch{return Response.json({error:'운영자 인증을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.'},
  {status:503,headers:{'Cache-Control':'private, no-store'}})}
}

import {redirect} from 'next/navigation'
import {requireChatGPTUser,chatGPTSignOutPath} from '../chatgpt-auth'
import {isOwner} from '../operator'
import Ride from '../Ride'

export const dynamic='force-dynamic'

export default async function AdminPage(){
 const u=await requireChatGPTUser('/admin')
 if(!isOwner(u))redirect('/')
 return <Ride consolePage logout={chatGPTSignOutPath('/')}/>
}

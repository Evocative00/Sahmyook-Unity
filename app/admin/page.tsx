import {redirect} from 'next/navigation'
import {headers} from 'next/headers'
import OwnerLogin from './OwnerLogin'
import {standalone,ownerSession} from '../owner-server'
import {requireChatGPTUser,chatGPTSignOutPath} from '../chatgpt-auth'
import {isOwner} from '../operator'
import Ride from '../Ride'
import {env} from 'cloudflare:workers'

export const dynamic='force-dynamic'

export default async function AdminPage(){
 if(standalone()){
  if(!await ownerSession(await headers()))return <div data-owner-login="true"><OwnerLogin/></div>
  return <div data-owner-console="true"><Ride consolePage logout="/owner" practiceAvailable={!!env.PRACTICE_DB}/></div>
 }
 const u=await requireChatGPTUser('/admin')
 if(!isOwner(u))redirect('/')
 return <Ride consolePage logout={chatGPTSignOutPath('/')}/>
}

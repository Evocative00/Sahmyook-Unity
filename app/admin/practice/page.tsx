import {headers} from 'next/headers'
import {redirect} from 'next/navigation'
import {env} from 'cloudflare:workers'
import {ownerSession,standalone} from '../../owner-server'
import OwnerLogin from '../OwnerLogin'
import Practice from '../../Practice'

export const dynamic='force-dynamic'

export default async function PracticePage(){
 if(!standalone()||!env.PRACTICE_DB)redirect('/admin')
 if(!await ownerSession(await headers()))return <div data-owner-login="true"><OwnerLogin practice/></div>
 return <div data-owner-practice="true"><Practice/></div>
}

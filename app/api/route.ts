import {readDashboard,performAction} from './handlers'
import {publicFunding} from '../public-funding'

export const dynamic='force-dynamic'
export function GET(req:Request){return readDashboard(req)}
export async function POST(req:Request){
 const response=await performAction(req)
 if(response.ok)publicFunding.clear()
 return response
}

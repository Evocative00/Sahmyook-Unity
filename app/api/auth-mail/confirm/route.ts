import {handlePilot} from '../../../auth/pilot-server'

export const dynamic='force-dynamic'
export const POST=(request:Request)=>handlePilot(request,true)

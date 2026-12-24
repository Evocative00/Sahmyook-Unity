import {readDashboard,performAction} from './handlers'

export const dynamic='force-dynamic'
export function GET(req:Request){return readDashboard(req)}
export function POST(req:Request){return performAction(req)}

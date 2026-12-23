import { env } from 'cloudflare:workers'
import type { ChatGPTUser } from './chatgpt-auth'

// Local development or a trusted Sites proxy only. Standalone uses owner-server.
export function isOwner(u:ChatGPTUser|null){
 const owner=env.ADMIN_EMAIL?.trim().toLowerCase()
 return Boolean(owner && u && owner===u.email.toLowerCase())
}

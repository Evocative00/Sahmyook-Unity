import { env } from 'cloudflare:workers'
import type { ChatGPTUser } from './chatgpt-auth'

// Only the platform-authenticated identity can confer organizer access.
export function isOwner(u:ChatGPTUser|null){
 const owner=env.ADMIN_EMAIL?.trim().toLowerCase()
 return Boolean(owner && u && owner===u.email.toLowerCase())
}

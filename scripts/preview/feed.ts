import {noticesFor as fromSettings} from '../../app/public-feed.ts'
import {sample} from './samples'

/** Takes the place of app/public-feed.ts in this preview only. */
export const noticesFor:typeof fromSettings=(c,page)=>sample?.notices||fromSettings(c,page)
export const reportFor=()=>sample?.report||null
export const splitExample=()=>sample?.split||null

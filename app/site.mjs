// Shared by the browser, server-rendered metadata and both production builds.
export const publicSiteUrl='https://sudonghaeng.kr/'
export const siteUrl=import.meta.env?.DEV ? 'http://127.0.0.1:5173/' : (import.meta.env?.VITE_SITE_URL || publicSiteUrl)

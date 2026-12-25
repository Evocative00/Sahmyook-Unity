import {fileURLToPath} from 'node:url'
import react from '@vitejs/plugin-react'
import {defineConfig} from 'vite'

// Shows the visitor screens with made-up data. Never part of the site build, and never calls a server.
const here=fileURLToPath(new URL('.',import.meta.url))
export default defineConfig({
 root:here,
 publicDir:fileURLToPath(new URL('../../public',import.meta.url)),
 cacheDir:fileURLToPath(new URL('../../node_modules/.vite-preview',import.meta.url)),
 server:{host:'127.0.0.1',port:5180,strictPort:true},
 plugins:[react(),{name:'sample-feed',enforce:'pre',resolveId:id=>/\/public-feed$/.test(id)?here+'feed.ts':undefined}],
})

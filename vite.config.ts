import { defineConfig } from 'vite'
import vinext from 'vinext'
import { cloudflare } from '@cloudflare/vite-plugin'
import { sites } from './scripts/vite/sites-vite-plugin'
import { suwingsTemplates } from './scripts/suwings-plugin'

export default defineConfig(({ command }) => ({
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    fs: { deny: ['.env', '.env.*', '**/.dev.vars*', '**/.wrangler/**', '**/*.{crt,pem}', '**/.git/**'] },
  },
  plugins: [
    suwingsTemplates(),
    vinext(),
    ...(command === 'serve' ? [sites({ mockAuth: true })] : []),
    cloudflare({
      viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },
      inspectorPort: false,
    }),
  ],
}))

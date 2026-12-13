import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { coveragePlugin } from './coverage/instrument.mjs'

function assessmentOffline() {
  return {
    name: 'easy-osce-offline',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const files = ['/index.html', ...Object.keys(bundle).filter(name => name.startsWith('assets/')).map(name => '/' + name)]
        const template = readFileSync(new URL('./offline-worker.js', import.meta.url), 'utf8')
        const version = createHash('sha256').update(files.join(',')).update(template).digest('hex').slice(0, 16)
        const worker = template
          .replace('__CACHE_NAME__', 'easy-osce-shell-' + version)
          .replace('/* __PRECACHE__ */ []', JSON.stringify(files))
        this.emitFile({ type: 'asset', fileName: 'service-worker.js', source: worker })
      },
    },
  }
}

export default defineConfig(({ mode, command }) => {
  const server = {
    host: '127.0.0.1',
    strictPort: true,
    https: mode === 'authenticated' && command === 'serve' ? {
      key: readFileSync(process.env.OSCE_TLS_KEY || new URL('../.local/localhost.key', import.meta.url)),
      cert: readFileSync(process.env.OSCE_TLS_CERT || new URL('../.local/localhost.crt', import.meta.url)),
    } : undefined,
    proxy: { '/api': process.env.VITE_API_TARGET || 'http://127.0.0.1:8080' },
  }
  return {
    plugins: [process.env.OSCE_COVERAGE_DATA && coveragePlugin(), tailwindcss(), mode === 'authenticated' && assessmentOffline()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server,
    preview: server,
  }
})

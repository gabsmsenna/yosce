import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig(({ mode, command }) => ({
  plugins: [tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    strictPort: true,
    https: mode === 'authenticated' && command === 'serve' ? {
      key: readFileSync(new URL('../.local/localhost.key', import.meta.url)),
      cert: readFileSync(new URL('../.local/localhost.crt', import.meta.url)),
    } : undefined,
    proxy: { '/api': 'http://127.0.0.1:8080' },
  },
}))

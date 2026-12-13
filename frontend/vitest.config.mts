import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'
import { coveragePlugin } from './coverage/instrument.mjs'

const coverage = Boolean(process.env.OSCE_COVERAGE_DATA)

export default defineConfig({
  plugins: coverage ? [coveragePlugin()] : [],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: coverage ? ['./src/test/setup.ts', './coverage/vitest-setup.mjs'] : ['./src/test/setup.ts'],
  },
})

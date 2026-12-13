import { defineConfig } from '@playwright/test'

const origin = process.env.OSCE_WEB_ORIGIN
const certificateFingerprint = process.env.OSCE_TEST_TLS_SPKI
if (!origin || !certificateFingerprint) {
  throw new Error('Execute scripts/test-suite.sh para preparar o ambiente isolado de testes.')
}

export default defineConfig({
  testDir: './e2e',
  outputDir: '../.local/test-results',
  timeout: 60_000,
  use: {
    baseURL: origin,
    browserName: 'chromium',
    actionTimeout: 10_000,
    trace: 'retain-on-failure',
    launchOptions: {
      executablePath: process.env.OSCE_TEST_CHROMIUM,
      args: ['--ignore-certificate-errors-spki-list=' + certificateFingerprint],
    },
  },
})

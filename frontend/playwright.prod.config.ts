import { defineConfig } from '@playwright/test'

const baseURL = process.env.RIFFTRACE_PROD_URL
if (!baseURL) {
  throw new Error('RIFFTRACE_PROD_URL is required for the production-serving smoke.')
}

export default defineConfig({
  testDir: './tests/e2e-prod',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
})

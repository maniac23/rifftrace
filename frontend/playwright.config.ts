import { defineConfig } from '@playwright/test'

const FRONTEND_PORT = 3123
const BACKEND_PORT = 8123

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${FRONTEND_PORT}`,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `pnpm dev --host 127.0.0.1 --port ${FRONTEND_PORT}`,
    url: `http://127.0.0.1:${FRONTEND_PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NUXT_PUBLIC_API_BASE: `http://127.0.0.1:${BACKEND_PORT}`,
    },
  },
})

export { BACKEND_PORT }

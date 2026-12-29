import { defineConfig, devices } from '@playwright/test'
import { config as loadEnv } from 'dotenv'

// Only ever the test database: this run migrates and seeds whatever DATABASE_URL points to.
loadEnv({ path: 'server/.env.test', quiet: true })
const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl?.includes('test')) {
  throw new Error('E2E tests need a DATABASE_URL whose database name contains "test"')
}

const WEB_URL = 'http://localhost:4173'
const API_URL = 'http://localhost:4011'

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { ...devices['Desktop Chrome'], baseURL: WEB_URL, trace: 'on-first-retry' },
  webServer: [
    { command: 'node e2e/tmdb-stub.mjs', url: 'http://localhost:4010/health' },
    {
      command: 'npx prisma migrate deploy && npx prisma db seed && npx tsx src/server.ts',
      cwd: 'server',
      url: `${API_URL}/health`,
      env: {
        DATABASE_URL: databaseUrl,
        TMDB_BASE_URL: 'http://localhost:4010',
        TMDB_API_KEY: 'stub',
        JWT_SECRET: 'e2e-secret-not-used-anywhere-else',
        JWT_EXPIRES_IN: '15m',
        CORS_ORIGIN: WEB_URL,
        PORT: '4011',
        NODE_ENV: 'test',
        LOG_LEVEL: 'error',
        SENTRY_DSN: '',
      },
    },
    {
      command: 'npx vite --port 4173 --strictPort',
      cwd: 'src',
      url: WEB_URL,
      env: { VITE_API_URL: API_URL },
    },
  ],
})

import { defineConfig, devices } from '@playwright/test';

const port = process.env.E2E_PORT ?? '3100';

export default defineConfig({
  testDir: '.',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${port}`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // NODE_ENV=test, AI_MODE=mock and an in-memory MongoDB are set by server/scripts/e2e-server.ts.
  // Requires `npm run build` first: the test server serves client/dist same-origin.
  webServer: {
    command: 'npx tsx server/scripts/e2e-server.ts',
    cwd: '..',
    url: `http://localhost:${port}/api/v1/health`,
    env: { E2E_PORT: port, NODE_ENV: 'test' },
    reuseExistingServer: false,
    timeout: 180_000,
  },
});

import { defineConfig } from '@playwright/test';

const SWIFTSHADER_RENDER_TIMEOUT_MS = 60_000;
const SWIFTSHADER_DEVICE_SCALE_FACTOR = 0.5;

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.mjs',
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['json', { outputFile: 'test-results/e2e-report.json' }]],
  timeout: SWIFTSHADER_RENDER_TIMEOUT_MS,
  use: {
    baseURL: 'http://127.0.0.1:5180',
    viewport: { width: 1400, height: 860 },
    deviceScaleFactor: SWIFTSHADER_DEVICE_SCALE_FACTOR,
    launchOptions: {
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'pnpm dev --host 127.0.0.1 --port 5180 --strictPort',
    env: { VITE_E2E: '1' },
    url: 'http://127.0.0.1:5180',
    reuseExistingServer: false,
  },
});

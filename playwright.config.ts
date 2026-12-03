import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.mjs',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  // CI の SwiftShader では描画を伴う操作に時間がかかる。各 assertion の待機上限は既定のまま。
  timeout: 60_000,
  use: {
    baseURL: 'http://127.0.0.1:5180',
    viewport: { width: 1400, height: 860 },
    // CSS 上の配置は保ち、SwiftShader の描画ピクセル数を減らす。
    deviceScaleFactor: 0.5,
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

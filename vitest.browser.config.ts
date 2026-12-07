import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';
import { mouseDown, mouseMove, mouseUp } from './tests/browser/commands.ts';

export default defineConfig({
  plugins: [react()],
  optimizeDeps: { include: ['three'] },
  test: {
    include: ['tests/browser/**/*.test.ts'],
    attachmentsDir: 'test-results/components',
    fileParallelism: false,
    testTimeout: 10_000,
    browser: {
      enabled: true,
      headless: true,
      provider: playwright({ actionTimeout: 5_000 }),
      instances: [{ browser: 'chromium' }],
      viewport: { width: 1400, height: 860 },
      commands: { mouseDown, mouseMove, mouseUp },
      trace: { mode: 'retain-on-failure', tracesDir: 'test-results/components/traces' },
    },
  },
});

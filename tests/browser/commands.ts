import { defineBrowserCommand } from '@vitest/browser-playwright';

// 実際の押下と解放の間に、ブラウザ側で状態を更新するための操作。
export const mouseDown = defineBrowserCommand(async ({ page }) => {
  await page.mouse.down();
});

export const mouseUp = defineBrowserCommand(async ({ page }) => {
  await page.mouse.up();
});

declare module 'vitest/browser' {
  interface BrowserCommands {
    mouseDown(): Promise<void>;
    mouseUp(): Promise<void>;
  }
}

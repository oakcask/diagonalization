import { defineBrowserCommand } from '@vitest/browser-playwright';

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

import { defineBrowserCommand } from '@vitest/browser-playwright';

export const mouseDown = defineBrowserCommand(async ({ page }) => {
  await page.mouse.down();
});

export const mouseUp = defineBrowserCommand(async ({ page }) => {
  await page.mouse.up();
});

export const mouseMove = defineBrowserCommand(async ({ page }, x: number, y: number) => {
  await page.mouse.move(x, y);
});

declare module 'vitest/browser' {
  interface BrowserCommands {
    mouseDown(): Promise<void>;
    mouseUp(): Promise<void>;
    mouseMove(x: number, y: number): Promise<void>;
  }
}

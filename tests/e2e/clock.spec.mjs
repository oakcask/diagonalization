import { expect, test } from '@playwright/test';

const panel = (page) => page.locator('.tb.state');
const speed = (page, n) => panel(page).locator(`[data-act="speed${n}"]`);
const pause = (page) => panel(page).locator('[data-act="pause"]');

test.beforeEach(async ({ page }) => {
  await page.goto('/?seed=3&autostart=1');
  await expect(pause(page)).toContainText('停止');
});

test('- と + で速さの段階を変える', async ({ page }) => {
  await expect(speed(page, 1)).toHaveClass('on');
  for (const [key, n] of [
    ['+', 2],
    ['=', 4],
    ['+', 4],
    ['-', 2],
    [';', 4],
    ['-', 2],
    ['-', 1],
    ['-', 1],
  ]) {
    await page.keyboard.press(key);
    await expect(speed(page, n)).toHaveClass('on');
  }
  await page.keyboard.press('Control+=');
  await page.keyboard.press('+');
  await expect(speed(page, 2)).toHaveClass('on');
});

test('停止中は、止めたまま段階を変える', async ({ page }) => {
  await page.keyboard.press('Space');
  await page.keyboard.press('+');
  await expect(pause(page)).toContainText('再開');
  await expect(speed(page, 2)).toHaveClass('kept');
  await page.keyboard.press('Space');
  await expect(speed(page, 2)).toHaveClass('on');
});

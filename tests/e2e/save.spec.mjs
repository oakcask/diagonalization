import { expect, test } from '@playwright/test';

const SAVE_KEY = 'diagonalization-save-v2';
const AUTOSAVE_INTERVAL_WITH_MARGIN_MS = 6000;

const savedGame = (page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), SAVE_KEY);

test('タイトル画面に留まっても、背景の空のゲームでセーブを上書きしない', async ({ page }) => {
  await page.goto('/?seed=3&autostart=1&tree=v2-upkeep');
  await page.waitForFunction(() => window.game?.s);
  await page.evaluate(() => {
    window.game.s.gen = 4;
  });
  await page.waitForTimeout(AUTOSAVE_INTERVAL_WITH_MARGIN_MS);
  expect(await savedGame(page)).toMatchObject({ treeId: 'v2-upkeep', gen: 4 });

  await page.goto('/');
  await expect(page.locator('[data-act="continue"]')).toBeVisible();
  await page.waitForTimeout(AUTOSAVE_INTERVAL_WITH_MARGIN_MS);
  expect(await savedGame(page)).toMatchObject({ treeId: 'v2-upkeep', gen: 4 });

  await page.locator('[data-act="continue"]').click();
  expect(await page.evaluate(() => window.game.s.treeId)).toBe('v2-upkeep');
});

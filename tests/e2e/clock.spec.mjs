import { expect, test } from '@playwright/test';

// CSS 上の配置は保ち、UI の連携テストでは SwiftShader の描画ピクセル数を減らす。
test.use({ deviceScaleFactor: 0.5 });

const panel = (page) => page.locator('.tb.state');
const speed = (page, n) => panel(page).locator(`[data-act="speed${n}"]`);
const pause = (page) => panel(page).locator('[data-act="pause"]');

test.beforeEach(async ({ page }) => {
  await page.goto('/?seed=3&autostart=1');
  await expect(pause(page)).toContainText('停止');
});

test('経過時間の下にコントロールが並ぶ', async ({ page }, info) => {
  const clock = await panel(page).locator('.clock').boundingBox();
  const controls = await panel(page).locator('.controls').boundingBox();
  expect(clock.y + clock.height).toBeLessThanOrEqual(controls.y);
  await expect(panel(page).locator('.clock')).toContainText(/経過\s*\d+:\d\d/);
  await page.locator('#topbar').screenshot({ path: info.outputPath('topbar.png') });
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
  // 修飾キーつきはブラウザの拡大・縮小に任せる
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

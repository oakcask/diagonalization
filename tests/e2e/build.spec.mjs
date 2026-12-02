import { expect, test } from '@playwright/test';
import { strip } from './util.mjs';

// CSS 上の配置は保ち、UI の連携テストでは SwiftShader の描画ピクセル数を減らす。
test.use({ deviceScaleFactor: 0.5 });

// ゲーム全体との連携と、周囲のパネルを含む配置を E2E に残す。
// パネル単体の状態更新・押下・スクロールは tests/browser/buildui.test.ts で検証する。
const buttons = (page) => page.locator('#build [data-build="select"]');
const head = (page) => page.locator('#build > button');
const body = (page) => page.locator('#build > div');
const ids = (page) => buttons(page).evaluateAll((els) => els.map((el) => Number(el.dataset.id)));

async function populate(page, count = 4) {
  return page.evaluate((count) => {
    const g = window.game;
    const s = g.s;
    s.unlocked.push('bigx', 'generator', 'merge');
    s.tech = { ...s.tech, 'unlock-bigx': 1, 'unlock-generator': 1 };
    // 大きなキューも、実際の配置 API で作る。
    s.terrain.cells = {};
    for (let q = 0; q <= 70; q++)
      for (let r = -4; r <= 4; r++) s.terrain.cells[`${q},${r}`] = { terrain: 'plain' };
    for (let i = 0; i < count; i++) g.place('bigx', 3 + i * 3, 2);
    const queued = s.buildings.filter((b) => !b.built);
    for (const b of queued) {
      b.cost = 100;
      b.progress = 0;
    }
    return queued.map((b) => b.id);
  }, count);
}

test.beforeEach(async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // ネットワーク由来のフォント取得失敗は対象外。
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('Failed to load resource'))
      errors.push(message.text());
  });
  page.__buildErrors = errors;
});

test.beforeEach(async ({ page }) => {
  await page.goto('/?seed=3&autostart=1');
  await expect(page.locator('[data-act="pause"]')).toContainText('停止');
  await page.keyboard.press('Space');
  await expect(page.locator('[data-act="pause"]')).toContainText('再開');
  await page.evaluate(strip);
});

test('空のキュー、ボタンと B による開閉、フォーカスを残さない', async ({ page }) => {
  await expect(head(page)).toHaveText('▾ 建設');
  await expect(body(page)).toContainText('（空き）');
  await expect(page.locator('#build [data-eta]')).toHaveText('');
  await head(page).click();
  await expect(body(page)).toBeHidden();
  await expect(head(page)).not.toBeFocused();
  await page.keyboard.press('b');
  await expect(body(page)).toBeVisible();
  await page.keyboard.press('b');
  await expect(body(page)).toBeHidden();
});

test('配置順・最優先への移動・選択・停止と撤去のキーボード操作', async ({ page }) => {
  const initial = await populate(page);
  expect(initial).toHaveLength(4);
  await expect.poll(() => ids(page)).toEqual(initial);
  await expect(head(page)).toContainText('0% ほか 3');
  const promote = page.locator('#build [data-build="promote"]');
  await expect(promote.first()).toBeDisabled();
  await promote.nth(2).click();
  await expect.poll(() => ids(page)).toEqual([initial[2], initial[0], initial[1], initial[3]]);
  await expect(promote.first()).toBeDisabled();
  const selected = page.locator(`#build [data-build="select"][data-id="${initial[1]}"]`);
  await selected.click();
  await expect(selected).not.toBeFocused();
  await expect(page.locator('#inspector')).toBeVisible();
  await expect(page.locator('#inspector h2')).toHaveText(await selected.textContent());
  await page.mouse.move(800, 800);
  await expect
    .poll(() => selected.evaluate((el) => getComputedStyle(el).color))
    .toBe('rgb(61, 220, 255)');
  await page.keyboard.press('f');
  await expect
    .poll(() =>
      page.evaluate(
        (id) => window.game.s.buildings.find((b) => b.id === id).manualStop,
        initial[1],
      ),
    )
    .toBe(true);
  await page.keyboard.press('Delete');
  await expect(selected).toHaveCount(0);
  await expect(page.locator('#inspector')).toBeHidden();
});

test('ツールチップと配置', async ({ page }, testInfo) => {
  const [id] = await populate(page, 1);
  const progress = page.locator(`#build [data-prog="${id}"]`);
  await progress.hover();
  const tooltip = page.locator('#tooltip');
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText('建設費');
  await expect(tooltip).toContainText('100');
  const [tip, panel, palette, tech, tools] = await Promise.all([
    tooltip.boundingBox(),
    page.locator('#build').boundingBox(),
    page.locator('#palette').boundingBox(),
    page.locator('#tech').boundingBox(),
    page.locator('#palette > div').first().boundingBox(),
  ]);
  expect(tip.x).toBeGreaterThanOrEqual(palette.x + palette.width);
  expect(panel.x).toBeGreaterThanOrEqual(palette.x);
  expect(panel.x + panel.width).toBeLessThanOrEqual(palette.x + palette.width);
  expect(panel.y + panel.height).toBeLessThanOrEqual(palette.y + palette.height);
  expect(panel.x + panel.width).toBeLessThanOrEqual(tech.x);
  expect(tools.y + tools.height).toBeLessThanOrEqual(panel.y);
  await page.locator('#build').screenshot({ path: testInfo.outputPath('build.png') });
});

test('研究のないツリーでも表示する', async ({ page }) => {
  await page.goto('/?seed=3&autostart=1&tree=legacy');
  await expect(page.locator('#tech')).toBeHidden();
  await expect(head(page)).toBeVisible();
  await expect(body(page)).toContainText('（空き）');
});

test.afterEach(async ({ page }) => {
  expect(page.__buildErrors).toEqual([]);
});

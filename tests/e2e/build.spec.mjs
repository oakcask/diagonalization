import { expect, test } from '@playwright/test';
import { strip } from './util.mjs';

// CSS クラスや描画方式に依存せず、移行前の建設パネルの操作・表示を固定する。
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

test('進捗・ゲージ・残り時間・研究への配分・完成後の空表示', async ({ page }) => {
  const [id] = await populate(page, 1);
  await page.evaluate((id) => {
    window.game.s.buildings.find((b) => b.id === id).progress = 25;
  }, id);
  await expect(page.locator(`#build [data-prog="${id}"]`)).toHaveText('25%');
  await expect(head(page)).toContainText('25%');
  await expect(page.locator(`#build [data-bar="${id}"]`)).toHaveCSS('width', /.+px/);
  expect(
    await page
      .locator(`#build [data-bar="${id}"]`)
      .evaluate(
        (el) => el.getBoundingClientRect().width / el.parentElement.getBoundingClientRect().width,
      ),
  ).toBeCloseTo(0.25, 2);
  const eta = page.locator('#build [data-eta]');
  // この fixture の余剰は 10 /秒。残り 75、研究へ半分なら残り時間は倍になる。
  await expect.poll(() => page.evaluate(() => window.game.d.surplus)).toBe(10);
  await expect(eta).toHaveText('すべて終わるまで約 0:07');
  await page.locator('[data-tech="queue"][data-id="teeth"]').click();
  await page.evaluate(() => {
    window.game.s.researchShare = 0.5;
  });
  await expect(eta).toHaveText('すべて終わるまで約 0:15');
  await page.evaluate(() => {
    window.game.s.researchShare = 1;
  });
  await expect(eta).toHaveText('余剰はすべて研究へ');
  await page.evaluate(() => {
    window.game.s.researchShare = 0;
    window.game.s.refundPool = 1000;
  });
  await expect(eta).toHaveText('すべて終わるまで約 0:00');
  await page.evaluate(() => {
    window.game.s.tech.tower = 1;
  });
  await expect(eta).toHaveText('余剰がない');
  await page.evaluate((id) => {
    window.game.s.buildings.find((b) => b.id === id).built = true;
  }, id);
  await expect(buttons(page)).toHaveCount(0);
  await expect(head(page)).toHaveText('▾ 建設');
  await expect(body(page)).toContainText('（空き）');
  await expect(eta).toHaveText('');
});

test('押下中のキュー更新でもクリックが届く', async ({ page }) => {
  const initial = await populate(page);
  const target = page.locator(`#build [data-build="promote"][data-id="${initial[1]}"]`);
  await target.hover();
  await page.mouse.down();
  try {
    await page.evaluate((id) => {
      window.game.s.buildings.find((b) => b.id === id).cost = 200;
    }, initial[3]);
    // 更新を含む複数フレームを押下状態で通す。
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  } finally {
    await page.mouse.up();
  }
  await expect.poll(() => ids(page)).toEqual([initial[1], initial[0], initial[2], initial[3]]);
});

test('押下中に先頭が完成してもボタンは移動せず、選択が届く', async ({ page }) => {
  const initial = await populate(page);
  const target = page.locator(`#build [data-build="select"][data-id="${initial[1]}"]`);
  await target.hover();
  const before = await target.boundingBox();
  await page.mouse.down();
  try {
    await page.evaluate((id) => {
      window.game.s.buildings.find((b) => b.id === id).built = true;
    }, initial[0]);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    await expect.poll(async () => (await target.boundingBox())?.y).toBe(before.y);
  } finally {
    await page.mouse.up();
  }
  await expect(page.locator('#inspector')).toBeVisible();
  await page.keyboard.press('Delete');
  await expect.poll(() => ids(page)).toEqual([initial[2], initial[3]]);
});

test('スクロール維持と折り畳み中の更新', async ({ page }) => {
  const initial = await populate(page, 20);
  await expect(buttons(page)).toHaveCount(20);
  const list = buttons(page).first().locator('../..');
  const top = await list.evaluate((el) => {
    el.scrollTop = 100;
    return el.scrollTop;
  });
  expect(top).toBeGreaterThan(0);
  await page.evaluate((id) => {
    window.game.s.buildings.find((b) => b.id === id).cost = 200;
  }, initial[0]);
  await expect(page.locator(`#build [data-prog="${initial[0]}"]`)).toHaveAttribute(
    'data-tip',
    /200/,
  );
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(top);
  await head(page).click();
  await expect(body(page)).toBeHidden();
  await page.evaluate((id) => {
    window.game.s.buildings.find((b) => b.id === id).built = true;
  }, initial[0]);
  await expect(head(page)).toContainText('ほか 18');
  await page.keyboard.press('b');
  await expect(buttons(page)).toHaveCount(19);
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(top);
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

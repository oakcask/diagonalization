import { expect, test } from '@playwright/test';
import { finish, strip } from './util.mjs';

const at = (page, q, r) => page.evaluate(([q, r]) => window.game.screen(q, r), [q, r]);
const move = async (page, q, r) => {
  const p = await at(page, q, r);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(200);
};
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

// 1世代分の工場を瓶にしておく
test.beforeEach(async ({ page }) => {
  await page.goto('/?seed=3&autostart=1&tree=legacy');
  await page.waitForFunction(() => window.game?.s);
  await page.keyboard.press('t');
  await page.evaluate(strip);
  await page.evaluate(() => {
    const s = window.game.s;
    s.unlocked = ['iterator', 'bottle', 'smallx'];
    s.bottles.push({
      id: 1,
      size: 1,
      build: 10,
      upkeep: 1,
      power: 4,
      gen: 1,
      sub: false,
      area: 1,
      reached: { n: 0, k: 0, h: 100 },
      law: { kind: 'shift', j: 1, d: 1 },
      graph: { nodes: [], edges: [], order: [], cyclic: [] },
      land: [{ q: 0, r: 0 }],
      mini: [],
      pipes: [],
    });
  });
  await page.waitForTimeout(1000);
});

test('瓶を置くときに、つながるドックを強調する', async ({ page }) => {
  await page.evaluate(() => window.game.place('iterator', 6, 1));
  await page.evaluate(finish);
  await page.locator('#palette [data-tool="bottle:1"]').click();
  const tip = page.locator('#tooltip');
  await move(page, 10, 0);
  await expect(tip).toContainText('光っているマス');
  await shot(page, 'open');
  await move(page, 7, 0);
  await expect(tip).toContainText('ドックにつながる');
  await expect(tip).toContainText('部品になる');
  await shot(page, 'hit');
});

test('リアクターを置くと、つながる瓶と失うものを見せる', async ({ page }) => {
  await page.evaluate(() => {
    window.game.place('bottle', 7, 0, 0, 1);
    // 発電を失う警告を確かめるため、瓶に物質を流しておく。
    window.game.s.wellCount = 5;
    window.game.path(Array.from({ length: 6 }, (_, i) => [i + 1, 0]));
  });
  await page.evaluate(finish);
  await page.waitForFunction(() => window.game.d.breakdown.bottles === 4);
  await page.locator('#palette [data-tool="iterator"]').click();
  const tip = page.locator('#tooltip');
  await move(page, 10, 1);
  await expect(tip).toContainText('ドックに瓶がない');
  await move(page, 6, 1);
  await expect(tip).toContainText('瓶 #1 がドックにつながる');
  await expect(tip).toContainText('発電（');
  await shot(page, 'reactor');
  const p = await at(page, 6, 1);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('Escape');
  await page.evaluate(finish);
  await move(page, 7, 0);
  await expect(tip).toContainText('リアクターの部品');
  await shot(page, 'docked');
});

test('経路上の瓶をドックにつなぐと、口が閉じて流れが切れる', async ({ page }) => {
  await page.evaluate(() => {
    const row = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => [a + i, 0]);
    window.game.place('bottle', 7, 0, 0, 1);
    window.game.path(row(1, 6));
    window.game.path(row(8, 14));
  });
  await page.evaluate(finish);
  await page.waitForFunction(() => window.game.d.linked);
  await page.locator('#palette [data-tool="iterator"]').click();
  const tip = page.locator('#tooltip');
  await move(page, 6, 1);
  await expect(tip).toContainText('この瓶を通る流れが切れる');
  await shot(page, 'cut-preview');
  const p = await at(page, 6, 1);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('Escape');
  await page.evaluate(finish);
  await move(page, 10, 3);
  await page.waitForTimeout(1500);
  await shot(page, 'cut');
  await page.waitForFunction(() => !window.game.d.linked);
  await move(page, 7, 0);
  await expect(tip).toContainText('閉鎖（流れが切れている）');
  await move(page, 4, 0);
  await expect(tip).toContainText('閉じた口で切れている');
});

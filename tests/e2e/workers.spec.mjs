import { expect, test } from '@playwright/test';
import { finish, strip } from './util.mjs';

const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });
const figures = (page) =>
  page.evaluate(() =>
    [...window.game.view.figures.values()].map((f) => ({ state: f.state, born: f.born })),
  );

test('スロットを埋めた Pop がマスの上に人型で出て、異端と飢えで姿が変わる', async ({ page }) => {
  await page.goto('/?seed=3&autostart=1');
  await page.waitForFunction(() => window.game?.s);
  await page.evaluate(strip);
  await page.evaluate(() => {
    const g = window.game;
    g.s.unlocked.push('bigx', 'smallx');
    g.place('bigx', 3, 0);
    g.place('smallx', 6, 0);
  });
  await page.evaluate(finish);
  await page.waitForTimeout(500);
  expect(await figures(page)).toEqual([]);

  // 割り当てられると、降りてくる演出つきで現れる
  await page.evaluate(() => {
    window.game.s.pop.count = 3;
  });
  await expect.poll(async () => (await figures(page)).length).toBe(3);
  expect((await figures(page)).some((f) => f.born < 1)).toBe(true);
  await shot(page, 'arrive');
  await expect.poll(async () => (await figures(page)).every((f) => f.born === 1)).toBe(true);
  expect((await figures(page)).every((f) => f.state === 0)).toBe(true);
  await shot(page, 'work');

  // 反物質が足りないと異端者になり、時間が経つと飢えとして出る（余剰より多くのスロットを用意する）
  await page.evaluate(() => {
    const g = window.game;
    for (let q = 2; q <= 12; q += 3) for (const r of [-3, 3]) g.place('smallx', q, r);
    for (let q = 2; q <= 12; q += 2) for (const r of [-2, 2]) g.place('smallx', q, r);
  });
  await page.evaluate(finish);
  await page.evaluate(() => {
    window.game.s.pop.count = 4000;
  });
  await expect
    .poll(async () => (await figures(page)).filter((f) => f.state > 0).length)
    .toBeGreaterThan(0);
  await shot(page, 'deviant');
  await page.evaluate(() => {
    const p = window.game.s.pop;
    p.hungry = p.hungry.map(() => 25);
  });
  await expect.poll(async () => (await figures(page)).some((f) => f.state === 2)).toBe(true);
  await shot(page, 'starve');
});

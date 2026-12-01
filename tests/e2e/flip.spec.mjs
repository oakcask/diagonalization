import { expect, test } from '@playwright/test';
import { finish, strip } from './util.mjs';

const at = (page, q, r) => page.evaluate(([q, r]) => window.game.screen(q, r), [q, r]);
const building = (page, type) =>
  page.evaluate((type) => {
    const b = window.game.s.buildings.find((x) => x.type === type);
    return b && { q: b.q, r: b.r, rot: b.rot, mirror: b.mirror };
  }, type);
const flip = (page) => page.locator('#inspector [data-act="flip"]');

test.beforeEach(async ({ page }) => {
  await page.goto('/?seed=3&autostart=1&tree=legacy');
  await page.waitForFunction(() => window.game?.s);
  await page.keyboard.press('t'); // 研究パネルを閉じる
  await page.evaluate(strip);
});

test('V flips the building being placed, and the selected one', async ({ page }) => {
  await page.evaluate(() => window.game.s.unlocked.push('bigx', 'splitter'));
  await page.waitForTimeout(1000);
  await page.keyboard.press('1');
  await page.keyboard.press('v');
  const p = await at(page, 6, 0);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(200);
  await page.screenshot({ path: test.info().outputPath('ghost.png') });
  await page.mouse.click(p.x, p.y);
  const type = await page.evaluate(() => window.game.s.buildings.at(-1).type);
  expect(await building(page, type)).toMatchObject({ q: 6, r: 0, rot: 0, mirror: true });

  await page.keyboard.press('Escape');
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('v');
  expect(await building(page, type)).toMatchObject({ rot: 0, mirror: false });
  await flip(page).click();
  expect(await building(page, type)).toMatchObject({ rot: 0, mirror: true });
});

test('a symmetric facility has no flip button', async ({ page }) => {
  await page.evaluate(() => {
    window.game.s.unlocked.push('smallx', 'iterator');
    window.game.place('smallx', 4, 2);
    window.game.place('iterator', 6, 2);
    window.game.place('iterator', 10, 0, 0, null, true);
  });
  await page.evaluate(finish);
  await page.waitForTimeout(1000);
  let p = await at(page, 4, 2);
  await page.mouse.click(p.x, p.y);
  await expect(page.locator('#inspector [data-act="rot"]')).toBeVisible();
  await expect(flip(page)).toHaveCount(0);
  p = await at(page, 10, 0);
  await page.mouse.click(p.x, p.y);
  await expect(flip(page)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('flip.png') });
});

test('操作説明は配置中のゴーストと一緒に出て、取消で消える', async ({ page }) => {
  await page.evaluate(() => {
    window.game.s.unlocked = ['bigx', 'smallx'];
  });
  await page.waitForTimeout(1000);
  const tip = page.locator('#tooltip');
  const p = await at(page, 6, 0);
  await page.mouse.move(p.x, p.y);
  await expect(tip).toBeHidden();

  // 裏返しても変わらない設備には、V を出さない
  await page.keyboard.press('2');
  await expect(tip).toHaveText('左クリック配置R回転右クリック / Esc取消');
  await page.locator('#palette [data-tool="bigx"]').click();
  await expect(tip).not.toContainText('左クリック'); // パレットの上では設備の説明
  await page.mouse.move(p.x, p.y);
  await expect(tip).toHaveText('左クリック配置R回転V反転右クリック / Esc取消');
  await expect(tip).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('place.png') });

  // 配置しても連続して置けるので、出たまま
  await page.mouse.click(p.x, p.y);
  await expect(tip).toContainText('左クリック');
  await page.keyboard.press('Escape');
  await expect(tip).not.toContainText('左クリック');
  await page.keyboard.press('1');
  await expect(tip).toContainText('左クリック');
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await expect(tip).not.toContainText('左クリック');
});

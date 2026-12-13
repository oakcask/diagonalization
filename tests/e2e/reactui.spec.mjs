import { expect, test } from '@playwright/test';

test('タイトルのシード・ガイド設定と研究パネルの操作がゲームに反映される', async ({
  page,
}, testInfo) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('Failed to load resource'))
      errors.push(message.text());
  });
  await page.goto('/?seed=3');
  await expect(page.locator('#modal')).toBeVisible();
  await page.locator('#seed').fill('12345');
  await page.locator('#guide').uncheck();
  await page.locator('[data-act="new"]').click();
  await expect(page.locator('#modal')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.game.s.seed)).toBe(12345);
  await expect(page.locator('#hint')).toBeHidden();
  await page.keyboard.press('h');
  await expect(page.locator('#hint')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.locator('[data-act="pause"]')).toContainText('再開');
  await page.locator('#tech [data-tech="queue"][data-id="unlock-bigx"]').click();
  await expect
    .poll(() => page.evaluate(() => window.game.s.research.map((r) => r.id)))
    .toEqual(['unlock-bigx']);
  await expect(page.locator('#tech .tq')).toHaveCount(1);
  const slider = page.locator('#tech .tech-share input');
  await slider.focus();
  await slider.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => window.game.s.researchShare)).toBe(0.6);
  await expect(page.locator('#tech .tech-share b')).toHaveText('60%');
  await page.locator('#tech [data-tech="cancel"]').click();
  await expect(page.locator('#tech .tq')).toHaveCount(0);
  await page.keyboard.press('t');
  await expect(page.locator('#tech .tech-body')).toBeHidden();
  await page.keyboard.press('t');
  await expect(page.locator('#tech .tech-body')).toBeVisible();
  await page.locator('[data-act="milestones"]').click();
  await page.locator('#milestones [data-term="googolplex"]').first().hover();
  const powerTower = page
    .locator('#tooltip math[data-text="10^グーゴル = 10^10^100"] > msup')
    .last();
  await expect(powerTower.locator('msup')).toBeVisible();
  const bottoms = await Promise.all(
    [':scope > mn', ':scope > msup > mn >> nth=0', ':scope > msup > mn >> nth=1'].map(
      async (selector) => {
        const box = await powerTower.locator(selector).boundingBox();
        return box.y + box.height;
      },
    ),
  );
  expect(bottoms[1]).toBeLessThan(bottoms[0]);
  expect(bottoms[2]).toBeLessThan(bottoms[1]);
  await testInfo.attach('googolplex-tooltip', {
    body: await page.locator('#tooltip').screenshot(),
    contentType: 'image/png',
  });
  expect(errors).toEqual([]);
});

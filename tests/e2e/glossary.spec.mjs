import { expect, test } from '@playwright/test';

const center = async (loc) => {
  const b = await loc.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

test.beforeEach(async ({ page }) => {
  await page.goto('/?seed=3&autostart=1&tree=legacy');
  await page.waitForFunction(() => window.game?.s);
  await page.keyboard.press('t'); // 研究パネルを閉じる
});

test('巨大数の用語は説明が出て、説明の中の用語をたどれる', async ({ page }) => {
  await page.locator('[data-act="milestones"]').click();
  const term = page.locator('#milestones [data-term="googolplex"]').first();
  await expect(term).toBeVisible();
  let p = await center(term);
  await page.mouse.move(p.x, p.y);
  const tip = page.locator('#tooltip');
  await expect(tip).toBeVisible();
  await expect(tip).toContainText('10^10^100');

  // ツールチップに移っても閉じず、中の用語でもう一段開く
  const inner = tip.locator('[data-term="googol"]').first();
  p = await center(inner);
  await page.mouse.move(p.x, p.y, { steps: 4 });
  const sub = page.locator('.tooltip.sub');
  await expect(sub).toBeVisible();
  await expect(sub).toContainText('10¹⁰⁰');
  await expect(tip).toContainText('10^10^100');
  await page.screenshot({ path: test.info().outputPath('nested.png') });

  // 子に移っても親ごと残り、離れると全部閉じる
  p = await center(sub);
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await page.waitForTimeout(600);
  await expect(sub).toBeVisible();
  await expect(tip).toBeVisible();
  await page.mouse.move(700, 500);
  await page.waitForTimeout(600);
  await expect(sub).toHaveCount(0);
});

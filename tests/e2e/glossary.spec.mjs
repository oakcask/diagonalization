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
  // CI の遅い描画と同じく、保持時間より長くかけて親の本文と隙間を渡る
  const parentBox = await tip.boundingBox();
  const childBox = await sub.boundingBox();
  p = await center(inner);
  const dest = await center(sub);
  for (const x of [
    p.x + (parentBox.x + parentBox.width - p.x) / 2,
    (parentBox.x + parentBox.width + childBox.x) / 2,
    dest.x,
  ]) {
    await page.mouse.move(x, dest.y);
    await page.waitForTimeout(600);
    await expect(sub).toBeVisible();
    await expect(tip).toBeVisible();
  }
  await page.waitForTimeout(600);
  await expect(sub).toBeVisible();
  await expect(tip).toBeVisible();
  await page.mouse.move(1300, 300); // どのツールチップにもかからないマップの上
  await page.waitForTimeout(600);
  await expect(sub).toHaveCount(0);
});

test('深い層の説明ほど上に重なる', async ({ page }) => {
  await page.locator('[data-act="milestones"]').click();
  // グラハム数 → ヘキセーション → ペンテーション と 3 段開く
  const chain = [
    page.locator('#milestones [data-term="graham"]').first(),
    page.locator('#tooltip [data-term="hexation"]').first(),
    page.locator('.tooltip.sub [data-term="pentation"]').first(),
  ];
  for (const term of chain) {
    await expect(term).toBeVisible();
    const p = await center(term);
    await page.mouse.move(p.x, p.y, { steps: 2 });
  }
  const subs = page.locator('.tooltip.sub');
  await expect(subs).toHaveCount(2);
  await expect(subs.nth(1)).toContainText('テトレーションのくり返し');
  // 各層の真ん中を指すと、その層かそれより深い層に当たる（浅い層の下に隠れていない）
  const hidden = await page.evaluate(() => {
    const layers = [
      document.getElementById('tooltip'),
      ...document.querySelectorAll('.tooltip.sub'),
    ];
    return layers.flatMap((el, i) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const at = layers.findIndex((l) => l.contains(hit));
      return at >= i ? [] : [`layer ${i} is under layer ${at}`];
    });
  });
  expect(hidden).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('deep.png') });
});

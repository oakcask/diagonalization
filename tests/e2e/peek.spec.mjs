import { expect, test } from '@playwright/test';
import { finish, strip } from './util.mjs';

const at = (page, q, r) => page.evaluate(([q, r]) => window.game.screen(q, r), [q, r]);
// 棚の瓶のツールチップから覗く
const peekFromTip = async (page) => {
  await page.locator('#palette [data-tool="bottle:1"]').hover();
  await page.locator('#tooltip [data-peek="1"]').click();
};
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

test('詰めた瓶の中を、労働者の配置ごと覗ける', async ({ page }) => {
  await page.goto('/?seed=3&autostart=1');
  await page.waitForFunction(() => window.game?.s);
  await page.evaluate(strip);
  await page.evaluate(() => {
    const g = window.game;
    g.s.unlocked.push('bigx', 'smallx');
    g.place('bigx', 3, 0);
    g.place('smallx', 6, 0);
    g.s.pop.count = 3;
    g.s.wellType = (g.s.wellType + 1) % 4; // 詰めたあとの世界と特異点の色を変えておく
  });
  const sealed = await page.evaluate(() => window.game.s.wellType);
  const hole = () => page.evaluate(() => window.game.view.holeType);
  await page.evaluate(finish);
  await page.waitForTimeout(1500); // 雇用が決まるまで回す
  await page.click('[data-act="sub"]');
  await page.click('[data-act="ok"]');
  await page.waitForFunction(() => window.game.s.bottles.length === 1);
  // 研究前の瓶は置けないが、並んでいて覗ける
  await expect(page.locator('#palette [data-tool="bottle:1"]')).toHaveClass(/locked/);
  const bar = page.locator('#peekbar');
  // 瓶詰めの演出が終わるまでは覗けない
  await expect(async () => {
    await peekFromTip(page);
    await expect(bar).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
  // 研究パネルを開いてから覗き直す
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
  if (await page.locator('#tech').isHidden()) await page.keyboard.press('t');
  await expect(page.locator('#tech')).toBeVisible();
  await peekFromTip(page);
  await expect(bar).toBeVisible();
  const time = await page.evaluate(() => window.game.s.time);
  await expect(bar).toContainText('瓶 #1 の中');
  // 特異点は詰めた時点の色で出る
  expect(await page.evaluate(() => window.game.s.wellType)).not.toBe(sealed);
  expect(await hole()).toBe(sealed);
  await expect(bar).toContainText('Pop 3 人');
  await expect(page.locator('#palette')).toBeHidden();
  await expect(page.locator('#tech')).toBeHidden();
  // 中の設備を選ぶと、詰めた時点の労働者が見える
  const p = await at(page, 3, 0);
  await page.mouse.click(p.x, p.y);
  await expect(page.locator('#inspector')).toContainText('労働者');
  await expect(page.locator('#inspector [data-act="remove"]')).toBeHidden();
  // 労働者は、設備のマスの上に光の粒で出る（戻ると消える）
  const workers = () => page.evaluate(() => window.game.view.workersG.children.length);
  expect(await workers()).toBe(3);
  await shot(page, 'peek');
  // 覗いている間は時間が止まる
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.game.s.time)).toBe(time);

  await page.keyboard.press('Escape'); // 選択の解除
  await page.keyboard.press('Escape'); // 戻る
  await expect(bar).toBeHidden();
  await expect(page.locator('#palette')).toBeVisible();
  await expect(page.locator('#tech')).toBeVisible();
  expect(await workers()).toBe(0);
  expect(await hole()).toBe(await page.evaluate(() => window.game.s.wellType));
  await shot(page, 'back');
});

test('クリア後の結果に瓶の絵が並び、押すと中を覗いて結果に戻れる', async ({ page }) => {
  await page.goto('/?seed=3&autostart=1');
  await page.waitForFunction(() => window.game?.s);
  await page.evaluate(strip);
  await page.evaluate(() => {
    const g = window.game;
    g.s.unlocked.push('bigx');
    g.place('bigx', 3, 0);
    g.s.pop.count = 2;
  });
  await page.evaluate(finish);
  await page.waitForTimeout(1000);
  await page.click('[data-act="sub"]');
  await page.click('[data-act="ok"]');
  await page.waitForFunction(() => window.game.s.bottles.length === 1);
  await page.waitForTimeout(7000); // 瓶詰めの演出が終わるまで
  await page.evaluate(() => {
    const g = window.game;
    g.s.status = 'cleared';
    g.events([{ kind: 'clear', text: '', t: g.s.time }]);
  });
  const jar = page.locator('#modal .monument [data-act="peek"][data-id="1"]');
  await expect(jar).toBeVisible({ timeout: 10_000 });
  await expect(jar.locator('img.pic')).toHaveAttribute('src', /^data:image\/png/);
  await shot(page, 'result');

  await jar.click();
  const bar = page.locator('#peekbar');
  await expect(bar).toContainText('瓶 #1 の中');
  await expect(page.locator('#modal')).toBeHidden();
  await page.waitForTimeout(2500); // 空の高みから寄るまで
  await shot(page, 'result-peek');
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
  await expect(jar).toBeVisible();
  // 到達からは、クリアした時点の世界を覗ける
  await page.locator('#modal [data-act="peek"][data-id="final"]').click();
  await expect(bar).toContainText('到達');
  await expect(bar).toContainText('グラハム数を超えた時点');
  await page.keyboard.press('Escape');
  await expect(jar).toBeVisible();
});

test('崩壊後の結果からも覗けて、戻ると崩壊した姿に戻る', async ({ page }) => {
  // 崩壊演出と複数の撮影は、CI の SwiftShader では 60 秒を超えることがある
  test.setTimeout(120_000);
  await page.goto('/?seed=3&autostart=1');
  await page.waitForFunction(() => window.game?.s);
  await page.evaluate(strip);
  await page.evaluate(() => {
    const g = window.game;
    g.s.unlocked.push('bigx');
    g.place('bigx', 3, 0);
    g.s.pop.count = 2;
  });
  await page.evaluate(finish);
  await page.waitForTimeout(1000);
  await page.click('[data-act="sub"]');
  await page.click('[data-act="ok"]');
  await page.waitForFunction(() => window.game.s.bottles.length === 1);
  await page.waitForTimeout(7000); // 瓶詰めの演出が終わるまで
  await page.evaluate(() => {
    const g = window.game;
    g.s.status = 'collapsed';
    g.events([{ kind: 'collapse', text: '', t: g.s.time }]);
  });
  const jar = page.locator('#modal .monument [data-act="peek"][data-id="1"]');
  await expect(jar).toBeVisible({ timeout: 12_000 });
  const light = () =>
    page.evaluate(() => {
      const v = window.game.view;
      return { sun: v.lights.sun.intensity, exposure: v.renderer.toneMappingExposure };
    });
  // 結果は崩壊演出の終了前に出るので、光が落ちきった姿を記録する
  await page.waitForFunction(() => {
    const v = window.game.view;
    return v.collapseAnim && !v.anims.includes(v.collapseAnim);
  });
  const dark = await light();
  expect(dark.exposure).toBeLessThan(0.5);

  await jar.click();
  await expect(page.locator('#peekbar')).toContainText('瓶 #1 の中');
  expect((await light()).exposure).toBe(1);
  await expect.poll(() => page.evaluate(() => window.game.view.workersG.children.length)).toBe(2);
  await page.waitForTimeout(1500);
  await shot(page, 'collapse-peek');
  await page.keyboard.press('Escape');
  await expect(jar).toBeVisible();
  expect(await light()).toEqual(dark);
  expect(await page.evaluate(() => window.game.view.vis.size)).toBe(0);
  await shot(page, 'collapse-back');
  // 墓標からは、燃え尽きた時点の世界を覗ける
  await page.locator('#modal [data-act="peek"][data-id="final"]').click();
  await expect(page.locator('#peekbar')).toContainText('墓標');
  expect((await light()).exposure).toBe(1);
  await page.waitForTimeout(1500);
  await shot(page, 'grave-peek');
  await page.keyboard.press('Escape');
  await expect(jar).toBeVisible();
  expect(await light()).toEqual(dark);
});

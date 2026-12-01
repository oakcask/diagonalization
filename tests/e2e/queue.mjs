// 建設と研究のキュー：表示、最優先への並べ替え、マップでの選択
import { chromium } from 'playwright';
import { strip } from './util.mjs';

const [base = 'http://localhost:5179/', out = '.'] = process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
const errs = [];
page.on('pageerror', (e) => errs.push(`pageerror: ${e.stack}`));
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
const check = (name, ok) => {
  console.log(ok ? 'ok  ' : 'FAIL', name);
  if (!ok) process.exitCode = 1;
};
await page.goto(`${base}?seed=3&autostart=1`);
await page.waitForTimeout(1000);
await page.keyboard.press('Space');
await page.evaluate(strip);
await page.screenshot({ path: `${out}/queue-0-empty.png` });
await page.evaluate(() => {
  const s = window.game.s;
  s.unlocked.push('bigx', 'generator', 'merge');
  s.tech = { ...s.tech, 'unlock-bigx': 1, 'unlock-generator': 1 };
  window.game.place('bigx', 3, 2);
  window.game.place('generator', 6, 2);
  window.game.place('merge', 9, 2);
  window.game.place('bigx', 12, 2);
});
const names = (root) =>
  page
    .locator(root === '#build' ? '#build [data-build="select"]' : `${root} .tq > :first-child`)
    .allInnerTexts();
await page.waitForTimeout(400);
const first = await names('#build');
check('置いた順に並ぶ', first.length === 4);
check('先頭は押せない', await page.locator('[data-build="promote"]').first().isDisabled());
await page.locator('[data-build="promote"]').nth(2).click();
// 描画が遅い環境でも、次のフレームで描き直されるまで待つ
const after = [first[2], first[0], first[1], first[3]];
let got = [];
for (let i = 0; i < 50 && got.join() !== after.join(); i++) {
  await page.waitForTimeout(100);
  got = await names('#build');
}
check('最優先になる', got.join() === after.join());
await page.locator('[data-build="select"]').nth(2).click();
const shown = page.locator('#inspector:not(.hidden)', { hasText: after[2] });
check(
  '選択すると詳細が出る',
  await shown.waitFor({ timeout: 5000 }).then(
    () => true,
    () => false,
  ),
);
for (const id of ['teeth', 'teeth', 'core'])
  await page.click(`[data-tech="queue"][data-id="${id}"]`);
await page.waitForTimeout(200);
check(
  '前が同じ研究だけなら押せない',
  await page.locator('[data-tech="promote"]').nth(1).isDisabled(),
);
await page.locator('[data-tech="promote"]').nth(2).click();
await page.waitForTimeout(200);
check(
  '研究が最優先になる',
  (await page.evaluate(() => window.game.s.research.map((r) => r.id).join())) ===
    'core,teeth,teeth',
);
await page.screenshot({ path: `${out}/queue-1.png` });
const box = async (sel) => page.locator(sel).boundingBox();
const [t, b] = [await box('#tech'), await box('#build')];
const side = await box('#palette');
check(
  '設備のサイドバーに収まる',
  b.x >= side.x && b.x + b.width <= side.x + side.width && b.y + b.height <= side.y + side.height,
);
check('研究パネルと重ならない', b.x + b.width <= t.x);
const tools = await box('#palette .pal-body');
check('設備の一覧と重ならない', tools.y + tools.height <= b.y);
await page.keyboard.press('Space');
await page.keyboard.press('t');
await page.waitForFunction(
  () => window.game.s.buildings.find((x) => x.type === 'merge').progress > 0,
);
check(
  '最優先のものだけ進む',
  await page.evaluate(() => {
    const p = window.game.s.buildings.filter((x) => x.type === 'bigx').map((x) => x.progress);
    const m = window.game.s.buildings.find((x) => x.type === 'merge');
    return m.built || p.every((x) => x === 0);
  }),
);
await page.screenshot({ path: `${out}/queue-2-closed.png` });
await page.keyboard.press('b');
await page.waitForTimeout(200);
check('閉じられる', await page.isHidden('#build > div'));
await page.goto(`${base}?seed=3&autostart=1&tree=legacy`);
await page.waitForTimeout(800);
check('legacy でも建設は出る', (await page.isHidden('#tech')) && (await page.isVisible('#build')));
console.log(errs.length ? errs.join('\n') : 'no errors');
if (errs.length) process.exitCode = 1;
await browser.close();

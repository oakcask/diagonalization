import { chromium } from 'playwright';
import { finish, strip } from './util.mjs';

const [url = 'http://localhost:5179/?seed=3&autostart=1', out = '.'] = process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.stack));
page.on('console', (m) => {
  if (m.type() === 'error') errs.push(m.text());
});
await page.goto(url);
await page.waitForTimeout(1200);
// スクリプトで工場を組む（井戸の東に×炉を並べ門へ）
await page.evaluate(strip);
await page.evaluate(() => {
  const g = window.game;
  const s = g.s;
  s.unlocked.push('bigx', 'smallx');
  g.place('bigx', 1, 0);
  g.place('bigx', 3, 0);
  g.place('smallx', 5, 0);
  g.path(Array.from({ length: 11 }, (_, i) => [5 + i, 0]));
  s.targetReached = true;
});
await page.evaluate(finish);
await page.waitForTimeout(800);
await page.click('[data-act="ascend"]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/6-ascend-dialog.png` });
await page.click('[data-act="ok"]');
await page.waitForTimeout(2600);
await page.screenshot({ path: `${out}/7-ascend-mid.png` });
await page.waitForTimeout(5000);
await page.screenshot({ path: `${out}/8-gen2.png` });
// アセンションだけでは解放されず、研究を待つ
const locked = await page.evaluate(() => window.game.s.unlocked);
if (locked.length) {
  console.log('FAIL 研究なしで建てられる', locked.join());
  process.exitCode = 1;
}
await page.click('[data-tech="queue"][data-id="unlock-bottle"]');
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/8b-research.png` });
// 第2世代：反復器に瓶を入れて置く
await page.evaluate(strip);
await page.evaluate(() => {
  const g = window.game;
  const s = g.s;
  s.unlocked.push('iterator', 'bottle'); // 研究が終わったことにする
  g.place('iterator', 1, 0);
  g.place('bottle', 2, -1, 4, 1);
  g.place('bottle', 3, 0, 0, 1);
  g.path(Array.from({ length: 12 }, (_, i) => [4 + i, 0]));
});
await page.evaluate(finish);
await page.waitForTimeout(2500);
const p = await page.evaluate(() => window.game.screen(1, 0));
await page.mouse.click(p.x, p.y);
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/9-gen2-play.png` });
// 崩壊を起こす
await page.evaluate(() => {
  for (let i = 0; i < 6; i++) window.game.place('accel', 2 + (i % 3) * 3, i < 3 ? -3 : 2);
  for (const b of window.game.s.buildings) {
    b.built = true;
  }
  window.game.s.unlocked.push('accel');
});
await page.evaluate(() => {
  const s = window.game.s;
  s.unlocked.push('accel');
  for (let i = 0; i < 6; i++) window.game.place('accel', 2 + (i % 3) * 3, i < 3 ? -3 : 2);
  for (const b of s.buildings) b.built = true;
  // 物質を燃え尽きる寸前にする
  s.matter = { n: 0, k: 0, h: 1e6 };
  s.ebb = { peak: s.matter, y: 1, net: 0 };
  s.wellCount = 0;
});
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/10-collapse.png` });
await page.waitForTimeout(5000);
await page.screenshot({ path: `${out}/11-result.png` });
console.log(errs.join('\n') || 'no errors');
await browser.close();

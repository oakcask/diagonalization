import { chromium } from 'playwright';

const [url = 'http://localhost:5179/?seed=3&autostart=1&tree=legacy', out = '.'] =
  process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.stack));
await page.goto(url);
await page.waitForFunction(() => window.game && window.game.s);
await page.waitForTimeout(800);
const at = (type) =>
  page.evaluate((t) => {
    const b = window.game.s.buildings.find((b) => b.type === t);
    return [b.q, b.r];
  }, type);
const screen = (h) => page.evaluate(([q, r]) => window.game.screen(q, r), h);
// 具現化装置を、縁の上で移す
const before = await at('gate');
let p = await screen(before);
await page.mouse.click(p.x, p.y);
await page.waitForTimeout(300);
await page.click('[data-act="move"]');
const dest = await page.evaluate(([gq, gr]) => {
  const cells = window.game.s.terrain.cells;
  // 反対側の、いちばん遠い陸
  const x = (q, r) => q + r / 2;
  const all = Object.keys(cells).map((k) => k.split(',').map(Number));
  const score = ([q, r]) => -(x(q, r) * x(gq, gr) + r * gr * 0.75);
  return all.sort((a, b) => score(b) - score(a))[0];
}, before);
// 縁でないところには置けない
p = await screen([1, 0]);
await page.mouse.click(p.x, p.y);
await page.waitForTimeout(200);
if (String(await at('gate')) !== String(before)) errs.push('moved inland');
p = await screen(dest);
await page.mouse.move(p.x, p.y);
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/14-move-ghost.png` });
await page.mouse.click(p.x, p.y);
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}/15-moved.png` });
const after = await at('gate');
if (String(after) !== String(dest)) errs.push('gate did not move');
// 特異点には移動ボタンがない
p = await screen(await at('well'));
await page.mouse.click(p.x, p.y);
await page.waitForTimeout(300);
if (await page.$('#inspector [data-act="move"]')) errs.push('the singularity can be moved');
console.log('before', before, 'after', after, errs.join('\n') || 'no errors');
await browser.close();
process.exitCode = errs.length ? 1 : 0;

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
const w = await page.evaluate(() => {
  const b = window.game.s.buildings.find((b) => b.type === 'well');
  return [b.x, b.y];
});
let p = await page.evaluate(([x, y]) => window.game.screen(x, y), w);
await page.mouse.click(p.x, p.y);
await page.waitForTimeout(300);
await page.click('[data-act="move"]');
p = await page.evaluate(() => window.game.screen(6, 8));
await page.mouse.move(p.x, p.y);
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/14-move-ghost.png` });
await page.mouse.click(p.x, p.y);
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}/15-moved.png` });
const after = await page.evaluate(() => {
  const b = window.game.s.buildings.find((b) => b.type === 'well');
  return [b.x, b.y];
});
console.log('before', w, 'after', after, errs.join('\n') || 'no errors');
await browser.close();

import { chromium } from 'playwright';
import { finish, strip } from './util.mjs';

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
await page.evaluate(strip);
await page.evaluate(() => {
  const g = window.game;
  g.place('bigx', 1, 0);
  g.place('splitter', 3, 0);
  g.path(Array.from({ length: 13 }, (_, i) => [3 + i, 0]));
});
await page.evaluate(finish);
await page.waitForTimeout(2500);
for (const [name, c] of [
  ['bigx', [1, 0]],
  ['pipe', [8, 0]],
  ['gate', [15, 0]],
]) {
  const p = await page.evaluate(([x, y]) => window.game.screen(x, y), c);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(300);
  await page.screenshot({
    path: `${out}/tip-${name}.png`,
    clip: { x: Math.max(0, p.x - 320), y: Math.max(0, p.y - 120), width: 640, height: 320 },
  });
  console.log(
    name,
    await page.evaluate(() => document.getElementById('tooltip').innerText.replace(/\n/g, ' | ')),
  );
}
console.log(errs.join('\n') || 'no errors');
await browser.close();

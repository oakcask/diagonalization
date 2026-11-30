import { chromium } from 'playwright';
import { strip } from './util.mjs';

// 手ぶれのあるドラッグでも、パイプがまっすぐ敷けるかを確かめる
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
await page.waitForTimeout(800);
const screen = (q, r) => page.evaluate(([q, r]) => window.game.screen(q, r), [q, r]);
for (const [name, from, to] of [
  ['east', [4, 2], [11, 2]],
  ['west', [11, -2], [4, -2]],
  ['southeast', [7, -3], [7, 3]],
  ['southwest', [10, -3], [4, 3]],
]) {
  await page.evaluate(() => (window.game.s.pipes = {}));
  await page.keyboard.press('p');
  const a = await screen(...from);
  const b = await screen(...to);
  const cell = Math.hypot((await screen(6, 0)).x - (await screen(5, 0)).x, 0);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const nx = -(b.y - a.y) / len;
  const ny = (b.x - a.x) / len;
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 40; i++) {
    const w = i === 40 ? 0 : Math.sin(i * 0.9) * cell * 0.32;
    const t = i / 40;
    await page.mouse.move(a.x + (b.x - a.x) * t + nx * w, a.y + (b.y - a.y) * t + ny * w);
  }
  await page.mouse.up();
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${out}/drag-${name}.png` });
  const keys = await page.evaluate(() => Object.keys(window.game.s.pipes));
  const n = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
  const want = Array.from(
    { length: n + 1 },
    (_, i) => `${from[0] + ((to[0] - from[0]) * i) / n},${from[1] + ((to[1] - from[1]) * i) / n}`,
  );
  console.log(name, keys.length, 'cells, want', want.length);
  if (String([...keys].sort()) !== String([...want].sort()))
    errs.push(`${name}: ${keys.join(' ')}`);
}
console.log(errs.join('\n') || 'no errors');
await browser.close();
process.exitCode = errs.length ? 1 : 0;

import { chromium } from 'playwright';

const [url = 'http://localhost:5179/'] = process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
await page.goto(url);
await page.waitForTimeout(800);
await page.click('[data-act="new"]');
await page.waitForTimeout(500);
await page.evaluate(() => {
  const s = window.game.s;
  const w = s.buildings.find((b) => b.type === 'well');
  window.game.s.unlocked.push('splitter');
  window.game.place('splitter', w.x + 1, w.y);
});
await page.waitForTimeout(6000);
const before = await page.evaluate(() => window.game.s.buildings.length);
await page.goto(url);
await page.waitForTimeout(800);
await page.click('[data-act="continue"]');
await page.waitForTimeout(500);
const after = await page.evaluate(() => window.game.s.buildings.length);
console.log('before', before, 'after', after);
await browser.close();

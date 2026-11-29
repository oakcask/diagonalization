// 使い方: node tests/e2e/shot.mjs <url> <outdir>
import { chromium } from 'playwright';

const [url = 'http://localhost:5179/', out = '.'] = process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
const errs = [];
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text());
});
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await page.goto(url);
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/1-title.png` });
await page.click('[data-act="new"]');
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/2-start.png` });
console.log(errs.join('\n') || 'no errors');
await browser.close();

// 下の世界の各段階を全景で撮る: node tests/e2e/world.mjs <outdir>
import { chromium } from 'playwright';

const out = process.argv[2] ?? '.';
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1200, height: 760 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.stack));
await page.goto('http://localhost:5179/?seed=3&autostart=1&tree=legacy');
await page.waitForFunction(() => window.game && window.game.s);
await page.waitForTimeout(800);
await page.click('[data-act="pano"]');
await page.waitForTimeout(2000);
const steps = [
  0, 0.2, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4.6, 5.6, 6.6, 7.6, 8.4, 8.8, 9, 9.2, 9.4, 9.5, 9.6, 9.7,
  9.85, 9.95, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.8, 11, 11.2, 11.4, 11.5, 11.6, 11.75, 11.95,
];
for (const p of steps) {
  await page.evaluate((p) => {
    window.game.view.worldOverride = p;
  }, p);
  await page.waitForTimeout(700);
  await page.screenshot({
    path: `${out}/w-${p}.png`,
    clip: { x: 240, y: 80, width: 960, height: 680 },
  });
}
console.log(errs.join('\n') || 'no errors');
await browser.close();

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
for (const p of [0.5, 1.5, 2.5, 3.5, 4.6, 5.6, 6.6, 7.6, 8.4, 9.2, 10.2, 11.4]) {
  await page.evaluate((p) => {
    window.game.view.worldOverride = p;
    window.game.view.world.p = p;
  }, p);
  await page.waitForTimeout(700);
  await page.screenshot({
    path: `${out}/w-${p}.png`,
    clip: { x: 240, y: 80, width: 960, height: 680 },
  });
}
console.log(errs.join('\n') || 'no errors');
await browser.close();

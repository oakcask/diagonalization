// 実ブラウザで設備を置き、流れ・全景・アセンション演出を撮る
import { chromium } from 'playwright';

const [url = 'http://localhost:5179/?seed=3&autostart=1&tree=legacy', out = '.'] =
  process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
const errs = [];
page.on('console', (m) => {
  if (m.type() === 'error') errs.push(m.text());
});
page.on('pageerror', (e) => errs.push('pageerror: ' + e.stack));
await page.goto(url);
await page.waitForTimeout(1500);
const info = await page.evaluate(() => {
  const g = window.game;
  const s = g.s;
  const w = s.buildings.find((b) => b.type === 'well');
  const gt = s.buildings.find((b) => b.type === 'gate');
  return { w: [w.x, w.y], g: [gt.x, gt.y], obs: s.obstacles };
});
console.log(JSON.stringify(info));
// UI 経由で置く：大型×炉を選んで井戸の東にクリック
const [wx, wy] = info.w;
await page.keyboard.press('2');
let p = await page.evaluate(([x, y]) => window.game.screen(x, y), [wx + 1, wy]);
await page.mouse.move(p.x, p.y);
await page.mouse.down();
await page.mouse.up();
// パイプをドラッグ
await page.keyboard.press('p');
p = await page.evaluate(([x, y]) => window.game.screen(x, y), [wx + 3, wy]);
await page.mouse.move(p.x, p.y);
await page.mouse.down();
const [gx, gy] = info.g;
for (let x = wx + 3; x <= gx - 1; x++) {
  const q = await page.evaluate(([x, y]) => window.game.screen(x, y), [x, wy]);
  await page.mouse.move(q.x, q.y, { steps: 3 });
}
if (gy !== wy)
  for (let y = wy; y !== gy; y += Math.sign(gy - wy)) {
    const q = await page.evaluate(([x, y]) => window.game.screen(x, y), [gx - 1, y]);
    await page.mouse.move(q.x, q.y, { steps: 3 });
  }
const q = await page.evaluate(([x, y]) => window.game.screen(x, y), [gx - 1, gy]);
await page.mouse.move(q.x, q.y, { steps: 3 });
await page.mouse.up();
await page.keyboard.press('Escape');
await page.click('[data-act="speed4"]');
await page.waitForTimeout(9000);
await page.screenshot({ path: `${out}/3-built.png` });
const st = await page.evaluate(() => ({
  q: window.game.s.buildings.filter((b) => !b.built).length,
  pipes: Object.values(window.game.s.pipes).filter((p) => !p.built).length,
  gate: window.game.d.gate,
}));
console.log(JSON.stringify(st));
// 選択して詳細
p = await page.evaluate(([x, y]) => window.game.screen(x, y), [wx + 1, wy]);
await page.mouse.click(p.x, p.y);
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/4-inspect.png` });
await page.keyboard.press('Tab');
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/5-pano.png` });
console.log(errs.join('\n') || 'no errors');
await browser.close();

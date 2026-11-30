import { chromium } from 'playwright';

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
await page.evaluate(() => {
  const g = window.game;
  const s = g.s;
  s.obstacles = [];
  const w = s.buildings.find((b) => b.type === 'well');
  w.x = 0;
  w.y = 6;
  const gt = s.buildings.find((b) => b.type === 'gate');
  gt.x = 15;
  gt.y = 6;
  g.place('bigx', 1, 6);
  g.place('bigx', 3, 6);
  g.place('smallx', 5, 6);
  for (let x = 6; x < 15; x++) g.pipe(x, 6);
  for (const b of s.buildings) {
    b.built = true;
    b.progress = b.cost;
  }
  for (const p of Object.values(s.pipes)) p.built = true;
  s.targetReached = true;
});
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
if (locked.includes('iterator') || locked.includes('bottle')) {
  console.log('FAIL 研究なしで解放された', locked.join());
  process.exitCode = 1;
}
await page.keyboard.press('t');
await page.click('[data-tech="queue"][data-id="unlock-iterator"]');
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/8b-research.png` });
// 第2世代：反復器に瓶を入れて置く
await page.evaluate(() => {
  const g = window.game;
  const s = g.s;
  s.unlocked.push('iterator', 'bottle'); // 研究が終わったことにする
  s.obstacles = [];
  const w = s.buildings.find((b) => b.type === 'well');
  w.x = 0;
  w.y = 6;
  const gt = s.buildings.find((b) => b.type === 'gate');
  gt.x = 15;
  gt.y = 6;
  g.place('iterator', 1, 6);
  g.place('bottle', 3, 6, 0, 1);
  for (let x = 5; x < 15; x++) g.pipe(x, 6);
  for (const b of s.buildings) {
    b.built = true;
    b.progress = b.cost;
  }
  for (const p of Object.values(s.pipes)) p.built = true;
});
await page.waitForTimeout(2500);
const p = await page.evaluate(() => window.game.screen(1, 6));
await page.mouse.click(p.x, p.y);
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/9-gen2-play.png` });
// 崩壊を起こす
await page.evaluate(() => {
  window.game.s.graceLeft = 0.05;
  for (let i = 0; i < 6; i++)
    window.game.place('accel', 2 + (i % 3) * 3, 1 + Math.floor(i / 3) * 3);
  for (const b of window.game.s.buildings) {
    b.built = true;
  }
  window.game.s.unlocked.push('accel');
});
await page.evaluate(() => {
  const s = window.game.s;
  s.unlocked.push('accel');
  for (let i = 0; i < 6; i++)
    window.game.place('accel', 2 + (i % 3) * 3, 1 + Math.floor(i / 3) * 3);
  for (const b of s.buildings) b.built = true;
});
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/10-collapse.png` });
await page.waitForTimeout(5000);
await page.screenshot({ path: `${out}/11-result.png` });
console.log(errs.join('\n') || 'no errors');
await browser.close();

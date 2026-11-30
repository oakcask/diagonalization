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
// 特異点から東へ、大型設備を置いて先をパイプでつなぐ（2 は大型の倍積エンジン）
const at = async ([q, r], opt) => {
  const p = await page.evaluate(([q, r]) => window.game.screen(q, r), [q, r]);
  await page.mouse.move(p.x, p.y, opt);
};
const gate = await page.evaluate(() => {
  const s = window.game.s;
  const g = s.buildings.find((b) => b.type === 'gate');
  return [g.q, g.r];
});
await page.keyboard.press('2');
await at([1, 0]);
await page.mouse.down();
await page.mouse.up();
// 設備を避けて具現化装置までの道を探し、そのとおりにドラッグする
const route = await page.evaluate(([gq, gr]) => {
  const s = window.game.s;
  const g = s.buildings.find((b) => b.type === 'gate');
  const dirs = [
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [0, -1],
    [1, -1],
  ];
  const [dq, dr] = dirs[(g.rot + 3) % 6];
  const goal = `${gq + dq},${gr + dr}`;
  const blocked = new Set(['0,0', '1,0', '2,0', '1,1', `${gq},${gr}`]);
  const prev = { '3,0': null };
  const queue = [[3, 0]];
  for (const [q, r] of queue)
    for (const [a, b] of dirs) {
      const k = `${q + a},${r + b}`;
      if (!(k in s.terrain.cells) || k in prev || blocked.has(k)) continue;
      prev[k] = `${q},${r}`;
      queue.push([q + a, r + b]);
    }
  const out = [];
  for (let k = goal; k; k = prev[k]) out.unshift(k.split(',').map(Number));
  return out;
}, gate);
await page.keyboard.press('p');
await at(route[0]);
await page.mouse.down();
for (const h of route) await at(h, { steps: 3 });
await page.mouse.up();
await page.keyboard.press('Escape');
await page.click('[data-act="speed4"]');
await page.waitForTimeout(9000);
await page.screenshot({ path: `${out}/3-built.png` });
const st = await page.evaluate(() => ({
  q: window.game.s.buildings.filter((b) => !b.built).length,
  pipes: Object.values(window.game.s.pipes).filter((p) => !p.built).length,
  gate: window.game.d.gate,
  linked: window.game.d.linked,
}));
console.log(JSON.stringify(st));
if (!st.linked) errs.push('not linked');
// 選択して詳細
await at([1, 0]);
await page.mouse.down();
await page.mouse.up();
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/4-inspect.png` });
await page.keyboard.press('Tab');
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/5-pano.png` });
console.log(errs.join('\n') || 'no errors');
await browser.close();
process.exitCode = errs.length ? 1 : 0;

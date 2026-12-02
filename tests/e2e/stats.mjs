import { chromium } from 'playwright';
import { finish, strip } from './util.mjs';

// 値の内訳（マップ・詳細パネル・上部バー・パレットのツールチップ）を確かめる
const [url = 'http://localhost:5179/?seed=3&autostart=1&tree=legacy', out = '.'] =
  process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
const errs = [];
page.on('pageerror', (e) => errs.push(`pageerror: ${e.stack}`));
await page.goto(url);
await page.waitForFunction(() => window.game?.s);
await page.evaluate(strip);
await page.evaluate(() => {
  const g = window.game;
  const s = g.s;
  s.unlocked.push('bottle', 'iterator', 'accel', 'burner');
  s.breakthroughs.push('iterspeed', 'xgrade');
  s.bottles.push({
    id: 1,
    gen: 1,
    sub: false,
    law: { kind: 'shift', j: 1, d: 0.01 },
    build: 10,
    upkeep: 2,
    size: 1,
    power: 3,
    area: 5,
    reached: { n: 0, k: 0, h: 1 },
    land: [],
    mini: [],
    pipes: [],
    graph: { nodes: [], edges: [], order: [], cyclic: [] },
  });
  g.place('bigx', 1, 0);
  g.place('iterator', 3, 0);
  g.place('bottle', 4, -1, 0, 1); // ドックの向かい
  g.path(Array.from({ length: 12 }, (_, i) => [4 + i, 0]));
  g.place('accel', 6, 2);
  g.place('generator', 9, 2);
});
await page.evaluate(finish);
await page.waitForTimeout(2500);
// 描き直される要素なので、座標で指す
const hover = async (sel) => {
  await page.waitForFunction((q) => document.querySelector(q), sel);
  const p = await page.evaluate((q) => {
    const r = document.querySelector(q).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
  await page.mouse.move(p.x, p.y);
};
const tip = async (name) => {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/stats-${name}.png` });
  console.log(
    name,
    await page.evaluate(() => {
      const t = document.getElementById('tooltip');
      if (t.classList.contains('hidden')) return '(hidden)';
      const r = t.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) throw new Error('tooltip is off screen');
      return t.textContent.replace(/\n+/g, ' | ');
    }),
  );
};
for (const [name, c] of [
  ['well', [0, 0]],
  ['bigx', [1, 0]],
  ['iterator', [3, 0]],
  ['accel', [6, 2]],
  ['generator', [9, 2]],
  ['gate', [15, 0]],
]) {
  const p = await page.evaluate(([q, r]) => window.game.screen(q, r), c);
  await page.mouse.move(p.x, p.y);
  await tip(name);
  if (name === 'gate') await page.mouse.click(p.x, p.y);
}
await hover('#inspector .has-tip:nth-child(3)');
await tip('inspector');
await hover('.tb.power');
await tip('power');
await hover('.tb.matter .badge');
await tip('matter');
await hover('.tb.matter .val');
await tip('matter-val');
// 上流が止まると、下流の具現化装置に理由が出る
await page.evaluate(() => {
  const x = window.game.s.buildings.find((b) => b.type === 'bigx');
  x.manualStop = true;
});
const gate = await page.evaluate(() => window.game.screen(15, 0));
await page.mouse.move(gate.x, gate.y);
await tip('stalled');
await hover('.tb.matter');
await tip('matter-stalled');
// 物質の流れている対消滅炉と、建てる前のパレット
await page.evaluate(() => {
  const g = window.game;
  const at = g.s.buildings.find((b) => b.type === 'generator');
  g.s.buildings = g.s.buildings.filter((b) => b !== at);
  g.place('generator', 1, -1, 5); // 特異点の北東に直結
  g.s.wellCount = 400;
});
await page.evaluate(finish);
const gen = await page.evaluate(() => window.game.screen(1, -1));
await page.mouse.move(gen.x, gen.y);
await tip('generator-fed');
await hover('.tool[data-tool="generator"]');
await tip('palette-generator');
await hover('.tool[data-tool="bigx"]');
await tip('palette');
console.log(errs.join('\n') || 'no errors');
await browser.close();
process.exitCode = errs.length ? 1 : 0;

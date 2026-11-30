import { chromium } from 'playwright';

const [url = 'http://localhost:5179/?seed=5&autostart=1&tree=legacy', out = '.'] =
  process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.stack));
await page.goto(url);
await page.waitForFunction(() => window.game && window.game.s);
await page.waitForTimeout(800);
await page.evaluate(() => {
  const g = window.game;
  const s = g.s;
  s.gen = 7;
  s.unlocked.push('iterator', 'bottle', 'burner', 'accel', 'diag');
  s.bottles.push({
    id: 1,
    gen: 6,
    sub: false,
    law: { kind: 'shift', j: 101, d: 1 },
    build: 100,
    upkeep: 2,
    size: 1,
    power: 5,
    area: 8,
    reached: { n: 1, k: 3, h: 10 },
    mini: [],
    pipes: [],
    graph: { nodes: [], edges: [], order: [], cyclic: [] },
  });
  s.obstacles = [];
  const w = s.buildings.find((b) => b.type === 'well');
  w.x = 0;
  w.y = 6;
  const gt = s.buildings.find((b) => b.type === 'gate');
  gt.x = 15;
  gt.y = 6;
  const it = g.place('iterator', 1, 6);
  it.bottleId = 1;
  it.count = 55;
  for (let x = 3; x < 15; x++) g.pipe(x, 6);
  for (const b of s.buildings) {
    b.built = true;
    b.progress = b.cost;
  }
  for (const p of Object.values(s.pipes)) p.built = true;
});
await page.click('[data-act="speed4"]');
await page.waitForTimeout(3000);
await page.screenshot({ path: `${out}/12-g7.png` });
await page.waitForTimeout(6000);
await page.screenshot({ path: `${out}/13-clear.png` });
console.log(await page.evaluate(() => window.game.s.status), errs.join('\n') || 'no errors');
await browser.close();

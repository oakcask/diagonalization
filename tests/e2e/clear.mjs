import { chromium } from 'playwright';
import { finish, strip } from './util.mjs';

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
await page.evaluate(strip);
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
    land: [],
    mini: [],
    pipes: [],
    graph: { nodes: [], edges: [], order: [], cyclic: [] },
  });
  const it = g.place('iterator', 1, 0);
  g.place('bottle', 2, -1, 0, 1);
  it.count = 55;
  g.path(Array.from({ length: 14 }, (_, i) => [2 + i, 0]));
});
await page.evaluate(finish);
await page.click('[data-act="speed4"]');
await page.waitForTimeout(3000);
await page.screenshot({ path: `${out}/12-g7.png` });
await page.waitForTimeout(6000);
await page.screenshot({ path: `${out}/13-clear.png` });
console.log(await page.evaluate(() => window.game.s.status), errs.join('\n') || 'no errors');
await browser.close();

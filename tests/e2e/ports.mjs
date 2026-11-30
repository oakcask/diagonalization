import { chromium } from 'playwright';

// 詳細パネルの口の行を指すと、マップ上のその口が強調されるかを確かめる
const [url = 'http://localhost:5179/?seed=3&autostart=1&tree=legacy', out = '.'] =
  process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.stack));
await page.goto(url);
await page.waitForFunction(() => window.game && window.game.s);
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
  g.place('splitter', 2, 6);
  g.place('merge', 6, 6, 0);
  for (let x = 3; x < 6; x++) g.pipe(x, 6);
  for (let x = 7; x < 15; x++) g.pipe(x, 6);
  for (const b of s.buildings) {
    b.built = true;
    b.progress = b.cost;
  }
  for (const p of Object.values(s.pipes)) p.built = true;
});
await page.waitForTimeout(1500);
for (const [name, c] of [
  ['splitter', [2, 6]],
  ['merge', [6, 6]],
]) {
  const p = await page.evaluate(([x, y]) => window.game.screen(x, y), c);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(300);
  console.log(
    'tip',
    name,
    await page.evaluate(() => document.getElementById('tooltip').innerText.replace(/\n/g, ' | ')),
  );
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(300);
  const rows = await page.$$eval('#inspector [data-port]', (els) =>
    els.map((e) => e.innerText.replace(/\s+/g, ' ')),
  );
  console.log('insp', name, rows.join(' | '));
  for (let i = 0; i < rows.length; i++) {
    const r = await page.evaluate((i) => {
      const b = document.querySelectorAll('#inspector [data-port]')[i].getBoundingClientRect();
      return { x: b.left + 20, y: b.top + b.height / 2 };
    }, i);
    await page.mouse.move(r.x, r.y);
    await page.waitForTimeout(300);
    const st = await page.evaluate(
      ([x, y, i]) => {
        const s = window.game.s;
        const b = s.buildings.find((q) => q.x === x && q.y === y);
        const v = window.game.view.vis.get(b.id);
        return {
          hotRow: document.querySelector('#inspector .row.port.hot')?.dataset.port,
          scales: v.ports.map((p) => p.mesh.scale.x.toFixed(2)),
        };
      },
      [...c, i],
    );
    console.log(' hover', i, JSON.stringify(st));
    if (st.hotRow !== String(i) || st.scales.some((sc, j) => (j === i) !== Number(sc) > 1.2))
      errs.push(`${name} port ${i} not highlighted`);
    await page.screenshot({ path: `${out}/ports-${name}-${i}.png` });
  }
  await page.mouse.move(700, 800);
  await page.waitForTimeout(200);
}
console.log(errs.join('\n') || 'no errors');
await browser.close();
process.exitCode = errs.length ? 1 : 0;

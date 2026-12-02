import { chromium } from 'playwright';

// HUD のツールチップ（data-tip）の表示を確かめる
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
await page.waitForTimeout(1000);
const tip = () =>
  page.evaluate(() => {
    const t = document.getElementById('tooltip');
    if (t.classList.contains('hidden')) return '(hidden)';
    const r = t.getBoundingClientRect();
    if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight)
      throw new Error(`tooltip is off screen: ${t.textContent}`);
    return t.textContent.replace(/\n+/g, ' | ');
  });
const targets = {
  power: '.tb.power',
  badge: '.tb.matter .badge',
  val: '.tb.matter .val',
  goal: '.goal-head > span',
  pause: '[data-act="pause"]',
  pano: '[data-act="pano"]',
  guide: '.tb.state [data-act="guide"]',
  tool: '.tool[data-tool="bigx"], .tool',
  pipe: '[data-tool="pipe-r"]',
  remove: '[data-tool="remove"]',
  select: '[data-tool="select"]',
  sub: '[data-act="sub"]',
  compass: '#compass',
};
for (const [name, sel] of Object.entries(targets)) {
  const b = await page.evaluate((q) => {
    const r = document.querySelector(q).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
  await page.mouse.move(b.x, b.y);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/uitip-${name}.png` });
  console.log(name, await tip());
}
const titles = await page.evaluate(() => document.querySelectorAll('body [title]').length);
if (titles) errs.push(`title attributes left: ${titles}`);
// H でガイドを切ると、ガイド欄が消える
const hintShown = () =>
  page.evaluate(() => !document.getElementById('hint').classList.contains('hidden'));
if (!(await hintShown())) errs.push('guide is not shown at start');
await page.keyboard.press('h');
await page.waitForTimeout(200);
if (await hintShown()) errs.push('guide is still shown after turning it off');
await page.keyboard.press('h');
console.log(errs.join('\n') || 'no errors');
await browser.close();
process.exitCode = errs.length ? 1 : 0;

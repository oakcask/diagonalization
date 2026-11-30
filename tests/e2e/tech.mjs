// 研究パネル：タイトルでのツリー選択、列、取得、維持費の切り替え、保存と再開
import { chromium } from 'playwright';

const [base = 'http://localhost:5179/', out = '.'] = process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
const errs = [];
page.on('pageerror', (e) => errs.push(`pageerror: ${e.stack}`));
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
const check = (name, ok) => {
  console.log(ok ? 'ok  ' : 'FAIL', name);
  if (!ok) process.exitCode = 1;
};
await page.goto(`${base}?seed=3`);
await page.waitForTimeout(1200);
check('既定は v2-warmup', (await page.inputValue('#tree')) === 'v2-warmup');
await page.screenshot({ path: `${out}/tech-0-title.png` });
await page.click('[data-act="new"]');
check('ツリー', (await page.evaluate(() => window.game.s.treeId)) === 'v2-warmup');
await page.keyboard.press('t');
await page.click('[data-tech="queue"][data-id="teeth"]');
await page.click('[data-tech="queue"][data-id="teeth"]');
await page.click('[data-tech="queue"][data-id="core"]');
check('3つ並ぶ', (await page.evaluate(() => window.game.s.research.length)) === 3);
await page.click('[data-tech="cancel"][data-id="2"]');
check('外せる', (await page.evaluate(() => window.game.s.research.length)) === 2);
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/tech-1-queue.png` });
await page.click('[data-act="speed4"]');
await page.waitForTimeout(6000);
check('増歯が取れる', (await page.evaluate(() => window.game.s.tech.teeth)) >= 1);
// 第3世代の供給と取得済みの塔を作って、起動と切り替えを見る
await page.evaluate(() => {
  const s = window.game.s;
  s.gen = 3;
  s.tech = {
    ...s.tech,
    'unlock-iterator': 1,
    'unlock-burner': 1,
    tower: 1,
    digits: 2,
    overdrive: 1,
  };
  s.unlocked.push('iterator', 'bottle', 'burner');
  s.milestones = ['hyaku', 'man', 'oku', 'cho', 'kei', 'goku', 'muryo', 'universe', 'googol'];
  for (let i = 0; i < 60; i++) s.milestones.push(`x${i}`);
});
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/tech-2-warm.png` });
check('起動が進む', (await page.evaluate(() => window.game.s.techCharge.tower)) > 0);
await page.click('[data-tech="stop"][data-id="tower"]');
check('止まる', (await page.evaluate(() => window.game.s.techStop)).includes('tower'));
await page.click('[data-tech="start"][data-id="tower"]');
check('動く', !(await page.evaluate(() => window.game.s.techStop)).includes('tower'));
await page.evaluate(() => {
  window.game.s.techCharge.tower = 179;
});
await page.waitForTimeout(1500);
check('起動完了の表示', (await page.textContent('#toasts')).includes('起動完了：塔の読み取り'));
await page.evaluate(() => window.game.place('burner', 8, 12));
await page.waitForTimeout(5500);
await page.screenshot({ path: `${out}/tech-3-on.png` });
await page.reload();
await page.waitForTimeout(1000);
await page.click('[data-act="continue"]');
check('再開しても残る', (await page.evaluate(() => window.game.s.tech.tower)) === 1);
// 研究のないツリーではパネルを出さない
await page.goto(`${base}?seed=3&autostart=1&tree=legacy`);
await page.waitForTimeout(800);
check('legacy では隠れる', await page.isHidden('#tech'));
console.log(errs.length ? errs.join('\n') : 'no errors');
if (errs.length) process.exitCode = 1;
await browser.close();

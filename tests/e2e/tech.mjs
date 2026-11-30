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
check('最初は何も建てられない', (await page.evaluate(() => window.game.s.unlocked.length)) === 0);
await page.waitForTimeout(500);
check('研究パネルが開いている', await page.isVisible('[data-id="unlock-bigx"]'));
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/tech-0b-start.png` });
await page.click('[data-tech="queue"][data-id="unlock-bigx"]');
await page.click('[data-tech="queue"][data-id="unlock-generator"]');
await page.click('[data-act="speed4"]');
await page.waitForFunction(() => window.game.s.unlocked.includes('generator'));
await page.click('[data-act="speed1"]');
await page.waitForTimeout(500);
// 同じ場所を連打しても、ボタンが動かず全部並ぶ
const teeth = page.locator('[data-tech="queue"][data-id="teeth"]');
const at = await teeth.boundingBox();
for (let i = 0; i < 6; i++) {
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await page.waitForTimeout(60);
}
const now = await teeth.boundingBox();
check('連打で6つ並ぶ', (await page.evaluate(() => window.game.s.research.length)) === 6);
check('ボタンが動かない', now.y === at.y);
// 値段の内訳。ボタンを隠さない
await page.waitForTimeout(400);
const tip = await page.locator('#tooltip').innerText();
check('値段の内訳', /先に列にある 6段/.test(tip) && /次の段/.test(tip));
const tipBox = await page.locator('#tooltip').boundingBox();
check(
  'ツールチップがボタンに重ならない',
  tipBox.x + tipBox.width <= now.x || tipBox.x >= now.x + now.width,
);
await page.screenshot({ path: `${out}/tech-0c-rapid.png` });
// ポインタの下のカードは、上にカードが増えても動かない
await page.evaluate(() => {
  const s = window.game.s;
  s.research.length = 2;
  s.gen = 2; // 封印宇宙などが上に増える
});
await page.waitForTimeout(500);
const shifted = await teeth.boundingBox();
check('カードが増えても動かない', Math.abs(shifted.y - at.y) < 1.5);
check(
  'カードが増えている',
  await page.evaluate(() => !!document.querySelector('[data-card="unlock-bottle"]')),
);
await page.evaluate(() => {
  window.game.s.gen = 1;
  window.game.s.research = [];
});
await page.waitForTimeout(500);
await teeth.click();
await teeth.click();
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
await page.evaluate(() => window.game.place('burner', 2, 2));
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

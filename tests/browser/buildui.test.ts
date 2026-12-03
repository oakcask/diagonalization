import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { commands, page } from 'vitest/browser';
import { BuildPanel } from '../../src/buildui';
import { buildQueue, derive, newGame, place, promoteBuild } from '../../src/core/sim';
import type {} from './commands';
import '../../src/style.css';

// main.ts や WebGL を起動せず、本番の BuildPanel と CSS を使う。
let panel: BuildPanel;
let host: HTMLDivElement;
let state: ReturnType<typeof newGame>;
let derived: ReturnType<typeof derive>;
let selected: number | null;
const select = vi.fn((id: number) => {
  selected = id;
});
const promote = vi.fn((id: number) => {
  promoteBuild(state, id);
});
function query(selector: string) {
  const el = host.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`Missing panel element: ${selector}`);
  return el;
}
const element = (selector: string) => page.elementLocator(query(selector));
const head = () => element(':scope > button');
const body = () => element(':scope > div');
const button = (action: string, id: number) => element(`[data-build="${action}"][data-id="${id}"]`);
const ids = () =>
  Array.from(host.querySelectorAll<HTMLElement>('[data-build="select"]'), (el) =>
    Number(el.dataset.id),
  );

async function update() {
  await act(async () => panel.update(state, derived, selected));
}

async function populate(count = 4) {
  state.unlocked.push('bigx');
  state.terrain.cells = {};
  for (let q = 0; q <= 70; q++) {
    for (let r = -4; r <= 4; r++) state.terrain.cells[`${q},${r}`] = { terrain: 'plain' };
  }
  for (let i = 0; i < count; i++) {
    const building = place(state, 'bigx', { q: 3 + i * 3, r: 2 }, { rot: 0, mirror: false });
    if (!building) throw new Error(`Could not place fixture building ${i}`);
    Object.assign(building, { cost: 100, progress: 0 });
  }
  await update();
  return buildQueue(state);
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  state = newGame(3);
  for (const building of state.buildings) {
    Object.assign(building, { q: building.type === 'well' ? 0 : 70, r: 0 });
  }
  derived = derive(state);
  derived.surplus = 10;
  selected = null;
  host = document.createElement('div');
  host.id = 'build';
  host.style.width = '400px';
  document.body.append(host);
  panel = new BuildPanel({ select, promote });
  await update();
});

afterEach(async () => {
  await act(async () => panel.dispose());
  host.remove();
  vi.unstubAllGlobals();
});

test('空のキュー、ボタンと外部操作による開閉、フォーカスを残さない', async () => {
  await expect.element(head()).toHaveTextContent('▾ 建設');
  await expect.element(body()).toMatchTextContent(/（空き）/);
  await expect.element(element('[data-eta]')).toHaveTextContent('');
  await head().click();
  await update();
  await expect.element(body()).not.toBeVisible();
  await expect.element(head()).not.toHaveFocus();
  panel.toggle();
  await update();
  await expect.element(body()).toBeVisible();
});

test('配置順・最優先への移動・選択通知と選択表示', async () => {
  const rows = await populate();
  const initial = rows.map((b) => b.id);
  expect(ids()).toEqual(initial);
  await expect.element(head()).toMatchTextContent(/0% ほか 3/);
  await expect.element(button('promote', initial[0])).toBeDisabled();
  await button('promote', initial[2]).click();
  expect(promote).toHaveBeenCalledExactlyOnceWith(initial[2]);
  await update();
  expect(ids()).toEqual([initial[2], initial[0], initial[1], initial[3]]);
  await expect.element(button('promote', initial[2])).toBeDisabled();
  await button('select', initial[1]).click();
  expect(select).toHaveBeenCalledExactlyOnceWith(initial[1]);
  await update();
  await expect.element(button('select', initial[1])).not.toHaveFocus();
  await expect.element(button('select', initial[1])).toHaveAttribute('aria-pressed', 'true');
  await expect.element(button('select', initial[0])).toHaveAttribute('aria-pressed', 'false');
});

test('進捗・ゲージ・残り時間・研究への配分・完成後の空表示', async () => {
  const [building] = await populate(1);
  building.progress = 25;
  await update();
  await expect.element(element(`[data-prog="${building.id}"]`)).toHaveTextContent('25%');
  await expect.element(head()).toMatchTextContent(/25%/);
  const bar = query(`[data-bar="${building.id}"]`);
  const gauge = query(`div:has(> [data-bar="${building.id}"])`);
  expect(bar.getBoundingClientRect().width / gauge.getBoundingClientRect().width).toBeCloseTo(
    0.25,
    2,
  );
  const eta = () => element('[data-eta]');
  await expect.element(eta()).toHaveTextContent('すべて終わるまで 約 8 秒');
  state.research = [{ id: 'teeth', cost: 100, progress: 0 }];
  state.researchShare = 0.5;
  await update();
  await expect.element(eta()).toHaveTextContent('すべて終わるまで 約 15 秒');
  state.researchShare = 1;
  await update();
  await expect.element(eta()).toHaveTextContent('余剰はすべて研究へ');
  state.researchShare = 0;
  state.refundPool = 1000;
  await update();
  await expect.element(eta()).toHaveTextContent('すべて終わるまで 約 1 秒');
  derived.surplus = 0;
  await update();
  await expect.element(eta()).toHaveTextContent('余剰がない');
  building.built = true;
  await update();
  expect(ids()).toEqual([]);
  await expect.element(head()).toHaveTextContent('▾ 建設');
  await expect.element(body()).toMatchTextContent(/（空き）/);
  await expect.element(eta()).toHaveTextContent('');
});

test('押下中のキュー更新でもクリックが届く', async () => {
  const rows = await populate();
  const target = button('promote', rows[1].id);
  await target.hover();
  await commands.mouseDown();
  try {
    rows[3].cost = 200;
    await update();
  } finally {
    await commands.mouseUp();
  }
  expect(promote).toHaveBeenCalledExactlyOnceWith(rows[1].id);
  await update();
  expect(ids()).toEqual([rows[1].id, rows[0].id, rows[2].id, rows[3].id]);
});

test('押下中に先頭が完成してもボタンは移動せず、選択が届く', async () => {
  const rows = await populate();
  const target = button('select', rows[1].id);
  await target.hover();
  const y = target.element().getBoundingClientRect().y;
  await commands.mouseDown();
  try {
    rows[0].built = true;
    rows[1].progress = 25;
    await update();
    expect(target.element().getBoundingClientRect().y).toBe(y);
    await expect.element(element(`[data-prog="${rows[1].id}"]`)).toHaveTextContent('25%');
  } finally {
    await commands.mouseUp();
  }
  expect(select).toHaveBeenCalledExactlyOnceWith(rows[1].id);
  await update();
  expect(ids()).toEqual(rows.slice(1).map((b) => b.id));
});

test('スクロール維持と折り畳み中の更新', async () => {
  const rows = await populate(20);
  const list = query(':scope > div > div');
  list.scrollTop = 100;
  const top = list.scrollTop;
  expect(top).toBeGreaterThan(0);
  rows[0].cost = 200;
  await update();
  await expect
    .element(element(`[data-prog="${rows[0].id}"]`))
    .toHaveAttribute('data-tip', expect.stringContaining('200'));
  expect(list.scrollTop).toBe(top);
  await head().click();
  await update();
  await expect.element(body()).not.toBeVisible();
  rows[0].built = true;
  await update();
  await expect.element(head()).toMatchTextContent(/ほか 18/);
  panel.toggle();
  await update();
  expect(ids()).toHaveLength(19);
  expect(list.scrollTop).toBe(top);
});

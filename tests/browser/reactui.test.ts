import { act, createElement } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { commands, page } from 'vitest/browser';
import { BREAKTHROUGHS, pose } from '../../src/core/defs';
import { derive, makeBottle, newGame, place } from '../../src/core/sim';
import { setGuide } from '../../src/guide';
import { tipContent } from '../../src/html';
import { LogPanel } from '../../src/log';
import { requireValue } from '../../src/required';
import { TipStack } from '../../src/tips';
import {
  ascendContent,
  choiceContent,
  resultContent,
  titleContent,
  UI,
  type UIHandlers,
} from '../../src/ui';
import type {} from './commands';
import '../../src/style.css';

let fixture: HTMLDivElement;
let ui: UI;
let s: ReturnType<typeof newGame>;
let handlers: UIHandlers;
const query = (selector: string) => requireValue(fixture.querySelector<HTMLElement>(selector));
const element = (selector: string) => page.elementLocator(query(selector));
const update = () => act(() => ui.update(s, derive(s), { kind: 'select' }, null, false, 1));

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  s = newGame(3);
  setGuide(true);
  handlers = {
    setTool: vi.fn(),
    togglePause: vi.fn(),
    setSpeed: vi.fn(),
    rotateSelected: vi.fn(),
    flipSelected: vi.fn(),
    toggleStop: vi.fn(),
    startMove: vi.fn(),
    removeSelected: vi.fn(),
    setRatio: vi.fn(),
    askAscend: vi.fn(),
    askSubBottle: vi.fn(),
    toggleGuide: vi.fn(),
    togglePanorama: vi.fn(),
    peek: vi.fn(),
    unpeek: vi.fn(),
  };
  fixture = document.createElement('div');
  fixture.id = 'app';
  for (const id of [
    'topbar',
    'palette',
    'inspector',
    'actions',
    'hint',
    'peekbar',
    'toasts',
    'banner',
    'modal',
    'tooltip',
    'log',
  ]) {
    const host = document.createElement('div');
    host.id = id;
    fixture.append(host);
  }
  const palette = document.createElement('div');
  palette.className = 'pal-body';
  query('#palette').append(palette);
  query('#modal').classList.add('hidden');
  query('#tooltip').className = 'tooltip hidden';
  document.body.append(fixture);
  ui = new UI(handlers);
  await update();
});

afterEach(async () => {
  await act(() => ui.dispose());
  fixture.remove();
  setGuide(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('毎フレームの HUD 更新で押下中の操作と DOM を維持する', async () => {
  const pause = query('[data-act="pause"]');
  await element('[data-act="pause"]').hover();
  await commands.mouseDown();
  try {
    s.time = 90;
    await update();
    expect(query('[data-act="pause"]')).toBe(pause);
    await expect.element(element('.clock .val')).toHaveTextContent('1:30');
  } finally {
    await commands.mouseUp();
  }
  expect(handlers.togglePause).toHaveBeenCalledOnce();
  const goalTip = query('.goal-head > span');
  expect(goalTip.dataset.tip).not.toContain('[object Object]');
  expect(tipContent(goalTip)).toBeTruthy();
});

test('パレットと設備詳細が操作でき、分配比の入力中も要素を維持する', async () => {
  s.unlocked.push('splitter');
  s.terrain.cells['3,0'] = { terrain: 'plain' };
  const b = requireValue(place(s, 'splitter', { q: 3, r: 0 }, pose()));
  await update();
  await element('[data-tool="splitter"]').click();
  expect(handlers.setTool).toHaveBeenCalledWith({
    kind: 'build',
    type: 'splitter',
    bottleId: null,
  });
  await act(() => ui.inspector(s, derive(s), b));
  const range = query('#ratio') as HTMLInputElement;
  range.focus();
  range.value = '70';
  range.dispatchEvent(new Event('input', { bubbles: true }));
  expect(handlers.setRatio).toHaveBeenCalledWith(0.7);
  b.ratio = 0.7;
  await act(() => ui.inspector(s, derive(s), b));
  expect(query('#ratio')).toBe(range);
  expect(range.value).toBe('70');
  expect(document.activeElement).toBe(range);
  await expect.element(element('#ratiov')).toHaveTextContent('70% / 30%');
  expect(query('#inspector').textContent).not.toContain('[object Object]');
  await element('[data-act="stop"]').click();
  expect(handlers.toggleStop).toHaveBeenCalledOnce();
});

test('タイトルの入力とダイアログの置き換え・閉じる操作を維持する', async () => {
  const action = vi.fn();
  await act(() => ui.modal(titleContent('<save>', 3), action));
  await element('#seed').fill('12345');
  await update();
  expect((query('#seed') as HTMLInputElement).value).toBe('12345');
  await element('[data-act="new"]').click();
  expect(action.mock.calls[0][0]).toBe('new');
  expect(query('#modal').querySelector('save')).toBeNull();
  await act(() => ui.modal(ascendContent(s, makeBottle(s, false), false), action));
  expect(query('#modal tbody')).toBeTruthy();
  expect(fixture.querySelector('#seed')).toBeNull();
  await element('[data-act="cancel"]').click();
  expect(action.mock.lastCall?.[0]).toBe('cancel');
  s.pendingChoice = [BREAKTHROUGHS[0].id];
  await act(() => ui.modal(choiceContent(s), action));
  await expect.element(element('#modal h2')).toHaveTextContent('ブレークスルー');
  await element('[data-act="pick"]').click();
  expect(action.mock.lastCall?.[1].dataset.id).toBe(BREAKTHROUGHS[0].id);
  s.status = 'collapsed';
  await act(() => ui.modal(resultContent(s, new Map(), true, true), action));
  await element('[data-act="peek"][data-id="final"]').click();
  expect(action.mock.lastCall?.[0]).toBe('peek');
  await act(() => ui.closeModal());
  expect(query('#modal').childElementCount).toBe(0);
  expect(ui.modalOpen).toBe(false);
});

test('通知は個別に消え、バナーは再表示でアニメーションを再開する', async () => {
  vi.useFakeTimers();
  await act(() => ui.toast('<notice>'));
  const first = query('.toast');
  expect(first.textContent).toBe('<notice>');
  await act(() => {
    vi.advanceTimersByTime(1000);
  });
  await act(() => ui.toast('warning', true));
  expect(query('.toast')).toBe(first);
  await act(() => {
    vi.advanceTimersByTime(3000);
  });
  expect(fixture.querySelectorAll('.toast')).toHaveLength(1);
  await expect.element(element('.toast.warn')).toHaveTextContent('warning');
  await act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(fixture.querySelectorAll('.toast')).toHaveLength(0);
  await act(() => ui.banner('milestone'));
  const banner = query('#banner .b');
  await act(() => ui.banner('milestone'));
  expect(query('#banner .b')).not.toBe(banner);
});

test('ログは追記時に既存行を保持し、保存データの切り替えで差し替える', async () => {
  const log = new LogPanel(query('#log'));
  try {
    await act(() => log.attach(s));
    await act(() => log.push('info', '<event>'));
    const first = query('.log-row');
    await act(() => log.push('warn', 'second'));
    expect(query('.log-row')).toBe(first);
    expect(first.textContent).toContain('<event>');
    await act(() => {
      for (let i = 0; i < 65; i++) log.push('info', `event ${i}`);
    });
    expect(fixture.querySelectorAll('.log-row')).toHaveLength(60);
    await act(() => log.attach(newGame(4)));
    expect(fixture.querySelectorAll('.log-row')).toHaveLength(0);
  } finally {
    await act(() => log.dispose());
  }
});

test('ログ・通知・バナーは用語を装飾せず本文を表示する', async () => {
  const log = new LogPanel(query('#log'));
  const text = 'グラハム数を超えた';
  try {
    await act(() => {
      log.attach(s);
      log.push('info', text);
      ui.toast(text);
      ui.banner(text, '指数の塔');
    });
    for (const selector of ['#log', '#toasts', '#banner']) {
      const host = query(selector);
      expect(host.textContent).toContain(text);
      expect(host.querySelector('.term, [data-term]')).toBeNull();
    }
    expect(query('#banner .s').textContent).toBe('指数の塔');
  } finally {
    await act(() => log.dispose());
  }
});

test('マップのツールチップは入れ子の用語を装飾しない', async () => {
  await act(() =>
    ui.tooltip({ content: createElement('div', null, '指数の塔'), place: false }, 100, 100),
  );
  expect(query('#tooltip').textContent).toBe('指数の塔');
  expect(query('#tooltip').querySelector('.term, [data-term]')).toBeNull();
});

test('ツールチップの React 要素を計測でき、閉じた後も再表示できる', async () => {
  const base = query('#tooltip');
  const stack = new TipStack(base);
  const source = {
    key: 'test',
    content: createElement('div', null, 'グーゴルプレックス'),
    anchor: new DOMRect(10, 10, 20, 20),
    allowsNestedTerms: true,
    positionForSize: (w: number, h: number): [number, number] => [
      window.innerWidth - w,
      window.innerHeight - h,
    ],
  };
  try {
    await act(() => stack.update(0, source, 10, 10, 0));
    const rect = base.getBoundingClientRect();
    expect(rect.width).toBeGreaterThan(0);
    expect(rect.right).toBeLessThanOrEqual(window.innerWidth - 8);
    const term = query('#tooltip [data-term="googolplex"]');
    const nested = requireValue(stack.termSource(0, term, rect.x));
    await act(() => stack.update(1, nested, rect.x, rect.y, 0));
    expect(fixture.querySelectorAll('.tooltip.sub')).toHaveLength(1);
    await act(() => stack.close(0));
    expect(base.childElementCount).toBe(0);
    expect(fixture.querySelectorAll('.tooltip.sub')).toHaveLength(0);
    await act(() => stack.update(0, source, 10, 10, 500));
    expect(query('#tooltip [data-term="googolplex"]')).toBeTruthy();
  } finally {
    await act(() => stack.close(0));
  }
});

test('経過時間の下にコントロールが並ぶ', async () => {
  const clock = query('.tb.state .clock').getBoundingClientRect();
  const controls = query('.tb.state .controls').getBoundingClientRect();
  expect(clock.bottom).toBeLessThanOrEqual(controls.top);
  await expect.element(element('.tb.state .clock')).toMatchTextContent(/経過\s*\d+:\d\d/);
});

async function hoverTerm(selector: string) {
  await element(selector).hover();
  await act(() => ui.tooltip(null, 0, 0));
}

async function moveTooltip(x: number, y: number, now: number) {
  await commands.mouseMove(x, y);
  const clock = vi.spyOn(performance, 'now').mockReturnValue(now);
  try {
    await act(() => ui.tooltip(null, x, y));
  } finally {
    clock.mockRestore();
  }
}

test('巨大数の用語をたどれ、説明への移動中と滞在中は閉じない', async () => {
  await element('[data-act="milestones"]').click();
  await update();
  await hoverTerm('#milestones [data-term="googolplex"]');
  const rendered = (selector: string) => expect.poll(() => fixture.querySelector(selector));
  const tower = '#tooltip math[data-text="10^グーゴル = 10^10^100"]';
  await rendered(`${tower} msup msup`).not.toBeNull();
  await hoverTerm('#tooltip [data-term="googol"]');
  await rendered('.tooltip.sub math[data-text="10¹⁰⁰"] msup').not.toBeNull();
  await rendered(tower).not.toBeNull();

  const parent = query('#tooltip').getBoundingClientRect();
  const child = query('.tooltip.sub').getBoundingClientRect();
  const term = query('#tooltip [data-term="googol"]').getBoundingClientRect();
  const x = term.x + term.width / 2;
  const y = child.y + child.height / 2;
  let now = performance.now();
  for (const nextX of [
    x + (parent.right - x) / 2,
    (parent.right + child.x) / 2,
    child.x + child.width / 2,
    child.x + child.width / 2,
  ]) {
    now += 600;
    await moveTooltip(nextX, y, now);
    await expect.element(element('.tooltip.sub')).toBeVisible();
    await expect.element(element('#tooltip')).toBeVisible();
  }
  await moveTooltip(1300, 300, now + 600);
  expect(fixture.querySelectorAll('.tooltip.sub')).toHaveLength(0);
});

test('深い層の用語説明ほど上に重なる', async () => {
  await element('[data-act="milestones"]').click();
  await update();
  for (const selector of [
    '#milestones [data-term="graham"]',
    '#tooltip [data-term="hexation"]',
    '.tooltip.sub [data-term="pentation"]',
  ]) {
    await hoverTerm(selector);
  }
  const layers = Array.from(fixture.querySelectorAll<HTMLElement>('.tooltip'));
  expect(layers).toHaveLength(3);
  expect(layers[2].textContent).toContain('テトレーションのくり返し');
  for (const [i, layer] of layers.entries()) {
    const rect = layer.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    expect(layers.findIndex((el) => el.contains(hit))).toBeGreaterThanOrEqual(i);
  }
});
